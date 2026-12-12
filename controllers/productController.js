const mongoose = require('mongoose');
const Product = require('../models/Product');
const Category = require('../models/Category');
const Review = require('../models/Review');
const { slugify } = require('../utils/helpers');
const cache = require('../utils/cache');

const invalidateProductCaches = () => {
  cache.invalidatePrefix('products:');
  cache.invalidatePrefix('product:');
  cache.del('categories:public');
  cache.del('storefront:bootstrap');
};

exports.getProducts = async (req, res, next) => {
  try {
    const {
      search,
      category,
      size,
      color,
      minPrice,
      maxPrice,
      inStock,
      isNewArrival,
      isBestSeller,
      isFeatured,
      includeInactive,
      sort = 'newest',
      page = 1,
      limit = 16,
    } = req.query;

    const isPublicQuery = includeInactive !== 'true';
    const cacheKey = isPublicQuery ? `products:list:${req.originalUrl}` : '';
    if (isPublicQuery) {
      const cached = cache.get(cacheKey);
      if (cached) {
        res.set('Cache-Control', 'public, max-age=30, stale-while-revalidate=120');
        return res.json(cached);
      }
    }

    const filter = {};
    if (isPublicQuery) {
      filter.isActive = true;
    }

    if (search && search.trim()) {
      const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      filter.$or = [{ name: regex }, { shortDescription: regex }, { tags: regex }, { sku: regex }];
    }

    if (category && category !== 'all') {
      let targetCatId = null;
      if (mongoose.Types.ObjectId.isValid(category)) {
        targetCatId = category;
      } else {
        const catDoc = await Category.findOne({ slug: category.toLowerCase() }, '_id').lean();
        if (catDoc) {
          targetCatId = catDoc._id;
        } else {
          return res.json({ products: [], total: 0, page: 1, pages: 0 });
        }
      }
      const childCats = await Category.find(
        { parentCategory: targetCatId, isActive: true, status: { $ne: 'hidden' } },
        '_id'
      ).lean();
      filter.category =
        childCats.length > 0 ? { $in: [targetCatId, ...childCats.map((c) => c._id)] } : targetCatId;
    }

    if (size) {
      const sizes = size.split(',').map((s) => s.trim());
      filter['variants'] = {
        $elemMatch: {
          size: { $in: sizes },
          ...(inStock === 'true' ? { stock: { $gt: 0 } } : {}),
        },
      };
    }

    if (color) {
      const colors = color.split(',').map((c) => new RegExp(`^${c.trim()}$`, 'i'));
      filter['colors.name'] = { $in: colors };
    }

    if (minPrice || maxPrice) {
      const min = minPrice ? Number(minPrice) : 0;
      const max = maxPrice ? Number(maxPrice) : 9999999;
      filter.$and = filter.$and || [];
      filter.$and.push({
        $or: [
          { discountPrice: { $ne: null, $gte: min, $lte: max } },
          { discountPrice: null, price: { $gte: min, $lte: max } },
        ],
      });
    }

    if (inStock === 'true') {
      filter.totalStock = { $gt: 0 };
    }
    if (isNewArrival === 'true') filter.isNewArrival = true;
    if (isBestSeller === 'true') filter.isBestSeller = true;
    if (isFeatured === 'true') filter.isFeatured = true;

    let sortObj = { createdAt: -1 };
    if (sort === 'price_asc') sortObj = { price: 1 };
    else if (sort === 'price_desc') sortObj = { price: -1 };
    else if (sort === 'bestselling') sortObj = { soldCount: -1, createdAt: -1 };
    else if (sort === 'rating') sortObj = { ratingAvg: -1, ratingCount: -1 };

    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(100, Math.max(1, Number(limit) || 16));
    const skip = (pageNum - 1) * limitNum;

    let prodQuery = Product.find(filter)
      .populate('category', 'name slug status parentCategory')
      .sort(sortObj)
      .skip(skip)
      .limit(limitNum);

    if (isPublicQuery) {
      prodQuery = prodQuery.select('-description -seoDescription -seoTitle');
    }

    const [products, total] = await Promise.all([
      prodQuery.lean(),
      Product.countDocuments(filter),
    ]);

    const payload = {
      products,
      total,
      page: pageNum,
      pages: Math.ceil(total / limitNum),
    };

    if (isPublicQuery) {
      cache.set(cacheKey, payload, 30000);
      res.set('Cache-Control', 'public, max-age=30, stale-while-revalidate=120');
    }

    res.json(payload);
  } catch (err) {
    next(err);
  }
};

exports.getProductByIdOrSlug = async (req, res, next) => {
  try {
    const param = req.params.idOrSlug;
    const cacheKey = `product:detail:${param.toLowerCase()}`;
    const cached = cache.get(cacheKey);
    if (cached) {
      res.set('Cache-Control', 'public, max-age=30, stale-while-revalidate=120');
      return res.json(cached);
    }

    const query = mongoose.Types.ObjectId.isValid(param) ? { _id: param } : { slug: param.toLowerCase() };

    const product = await Product.findOne(query)
      .populate('category', 'name slug status parentCategory')
      .lean();
    if (!product) {
      return res.status(404).json({ message: 'Product not found' });
    }

    const [related, reviews] = await Promise.all([
      Product.find({
        _id: { $ne: product._id },
        category: product.category?._id,
        isActive: true,
      })
        .select('-description -seoDescription -seoTitle')
        .populate('category', 'name slug status')
        .limit(4)
        .lean(),
      Review.find({ product: product._id, isApproved: true })
        .sort({ createdAt: -1 })
        .limit(30)
        .lean(),
    ]);

    const payload = { product, related, reviews };
    cache.set(cacheKey, payload, 30000);
    res.set('Cache-Control', 'public, max-age=30, stale-while-revalidate=120');
    res.json(payload);
  } catch (err) {
    next(err);
  }
};

exports.createProduct = async (req, res, next) => {
  try {
    const payload = { ...req.body };
    if (!payload.name || !payload.category || payload.price === undefined) {
      return res.status(400).json({ message: 'Name, category, and price are required' });
    }

    payload.slug = payload.slug ? slugify(payload.slug) : slugify(payload.name);
    const existingSlug = await Product.exists({ slug: payload.slug });
    if (existingSlug) {
      payload.slug = `${payload.slug}-${Date.now().toString().slice(-4)}`;
    }

    if (!payload.sku) {
      payload.sku = `RF-${Date.now().toString().slice(-6)}`;
    }

    const product = await Product.create(payload);
    await product.populate('category', 'name slug');
    invalidateProductCaches();
    res.status(201).json({ product });
  } catch (err) {
    next(err);
  }
};

exports.updateProduct = async (req, res, next) => {
  try {
    const product = await Product.findById(req.params.id);
    if (!product) {
      return res.status(404).json({ message: 'Product not found' });
    }

    const updates = { ...req.body };
    if (updates.name && !updates.slug) {
      // keep existing slug unless explicitly changed
    } else if (updates.slug) {
      updates.slug = slugify(updates.slug);
    }

    Object.assign(product, updates);
    await product.save();
    await product.populate('category', 'name slug');
    invalidateProductCaches();
    res.json({ product });
  } catch (err) {
    next(err);
  }
};

exports.deleteProduct = async (req, res, next) => {
  try {
    const product = await Product.findByIdAndDelete(req.params.id);
    if (!product) {
      return res.status(404).json({ message: 'Product not found' });
    }
    invalidateProductCaches();
    res.json({ message: 'Product deleted successfully' });
  } catch (err) {
    next(err);
  }
};

exports.toggleProductFlags = async (req, res, next) => {
  try {
    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ message: 'Product not found' });

    const { field } = req.body;
    if (['isActive', 'isNewArrival', 'isBestSeller', 'isFeatured'].includes(field)) {
      product[field] = !product[field];
      await product.save();
      invalidateProductCaches();
    }
    res.json({ product });
  } catch (err) {
    next(err);
  }
};

exports.bulkUpdateInventory = async (req, res, next) => {
  try {
    const { updates } = req.body; // [{ productId, variantId, stock }]
    if (!Array.isArray(updates) || updates.length === 0) {
      return res.status(400).json({ message: 'No inventory updates provided' });
    }

    const productIds = [...new Set(updates.map((u) => u.productId))];
    const products = await Product.find({ _id: { $in: productIds } });

    for (const prod of products) {
      const prodUpdates = updates.filter((u) => String(u.productId) === String(prod._id));
      for (const u of prodUpdates) {
        const variant = prod.variants.id(u.variantId);
        if (variant) {
          variant.stock = Math.max(0, Number(u.stock) || 0);
        }
      }
      await prod.save();
    }

    invalidateProductCaches();
    res.json({ message: 'Inventory updated successfully' });
  } catch (err) {
    next(err);
  }
};
