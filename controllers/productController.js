const mongoose = require('mongoose');
const Product = require('../models/Product');
const Category = require('../models/Category');
const Review = require('../models/Review');
const { slugify } = require('../utils/helpers');
const cache = require('../utils/cache');

const {
  tokenizeSearchQuery,
  buildTokenRegex,
  buildSkuRegex,
  scoreProductMatch,
} = require('../utils/searchHelpers');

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

    const hasSearch = Boolean(search && search.trim());
    const isPublicQuery = includeInactive !== 'true';
    const cacheKey = isPublicQuery ? `products:list:${req.originalUrl}` : '';
    if (isPublicQuery) {
      const cached = cache.get(cacheKey);
      if (cached) {
        res.set(
          'Cache-Control',
          hasSearch ? 'no-cache' : 'public, max-age=30, stale-while-revalidate=120'
        );
        return res.json(cached);
      }
    }

    const allCats = await Category.find(
      {},
      '_id name slug description parentCategory isActive status'
    ).lean();
    const catById = new Map(allCats.map((c) => [String(c._id), c]));
    const hiddenCatIds = allCats
      .filter((c) => !c.isActive || c.status === 'hidden')
      .map((c) => c._id);

    const baseFilter = {};
    if (isPublicQuery) {
      baseFilter.isActive = true;
    }

    if (category && category !== 'all') {
      let targetCatDoc = null;
      if (mongoose.Types.ObjectId.isValid(category)) {
        targetCatDoc = catById.get(String(category)) || null;
      } else {
        const lowerSlug = category.toLowerCase();
        targetCatDoc = allCats.find((c) => c.slug === lowerSlug) || null;
      }

      if (
        !targetCatDoc ||
        (isPublicQuery && (!targetCatDoc.isActive || targetCatDoc.status === 'hidden'))
      ) {
        return res.json({ products: [], total: 0, page: 1, pages: 0 });
      }

      const childCats = allCats.filter(
        (c) =>
          String(c.parentCategory || '') === String(targetCatDoc._id) &&
          (!isPublicQuery || (c.isActive && c.status !== 'hidden'))
      );
      baseFilter.category =
        childCats.length > 0
          ? { $in: [targetCatDoc._id, ...childCats.map((c) => c._id)] }
          : targetCatDoc._id;
    } else if (isPublicQuery && hiddenCatIds.length > 0) {
      baseFilter.category = { $nin: hiddenCatIds };
    }

    if (size) {
      const sizes = size.split(',').map((s) => s.trim());
      baseFilter['variants'] = {
        $elemMatch: {
          size: { $in: sizes },
          ...(inStock === 'true' ? { stock: { $gt: 0 } } : {}),
        },
      };
    }

    if (color) {
      const colors = color.split(',').map((c) => new RegExp(`^${c.trim()}$`, 'i'));
      baseFilter['colors.name'] = { $in: colors };
    }

    if (minPrice || maxPrice) {
      const min = minPrice ? Number(minPrice) : 0;
      const max = maxPrice ? Number(maxPrice) : 9999999;
      baseFilter.$and = baseFilter.$and || [];
      baseFilter.$and.push({
        $or: [
          { discountPrice: { $ne: null, $gte: min, $lte: max } },
          { discountPrice: null, price: { $gte: min, $lte: max } },
        ],
      });
    }

    if (inStock === 'true') {
      baseFilter.totalStock = { $gt: 0 };
    }
    if (isNewArrival === 'true') baseFilter.isNewArrival = true;
    if (isBestSeller === 'true') baseFilter.isBestSeller = true;
    if (isFeatured === 'true') baseFilter.isFeatured = true;

    const filter = { ...baseFilter };
    if (baseFilter.$and) {
      filter.$and = [...baseFilter.$and];
    }

    const searchTokens = hasSearch ? tokenizeSearchQuery(search) : [];
    const searchableCats = isPublicQuery
      ? allCats.filter((c) => c.isActive && c.status !== 'hidden')
      : allCats;

    if (searchTokens.length > 0) {
      filter.$and = filter.$and || [];
      for (const tok of searchTokens) {
        const tokenRegex = buildTokenRegex(tok);
        const skuRegex = buildSkuRegex(tok);
        if (!tokenRegex && !skuRegex) continue;

        // Match category name/slug and cascade parent matches (e.g. "bottom wear") to child categories
        const directMatchCats = searchableCats.filter(
          (c) =>
            (tokenRegex &&
              (tokenRegex.test(c.name || '') || tokenRegex.test(c.slug || ''))) ||
            (skuRegex && skuRegex.test(c.slug || ''))
        );
        const directIds = new Set(directMatchCats.map((c) => String(c._id)));
        const childMatchIds = searchableCats
          .filter((c) => c.parentCategory && directIds.has(String(c.parentCategory)))
          .map((c) => c._id);
        const matchingCatIds = [...directMatchCats.map((c) => c._id), ...childMatchIds];

        const orClauses = [];
        if (tokenRegex) {
          orClauses.push(
            { name: tokenRegex },
            { shortDescription: tokenRegex },
            { tags: tokenRegex },
            { fitType: tokenRegex },
            { 'colors.name': tokenRegex },
            { 'variants.color': tokenRegex }
          );
        }
        if (skuRegex) {
          orClauses.push({ sku: skuRegex }, { 'variants.sku': skuRegex }, { slug: skuRegex });
        }
        if (matchingCatIds.length > 0) {
          orClauses.push({ category: { $in: matchingCatIds } });
        }
        if (orClauses.length > 0) {
          filter.$and.push({ $or: orClauses });
        }
      }
    }

    let sortObj = { createdAt: -1 };
    if (sort === 'price_asc') sortObj = { price: 1 };
    else if (sort === 'price_desc') sortObj = { price: -1 };
    else if (sort === 'bestselling') sortObj = { soldCount: -1, createdAt: -1 };
    else if (sort === 'rating') sortObj = { ratingAvg: -1, ratingCount: -1 };

    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(500, Math.max(1, Number(limit) || 16));
    const skip = (pageNum - 1) * limitNum;
    const rankByRelevance = searchTokens.length > 0 && (sort === 'relevance' || sort === 'newest');

    let products = [];
    let total = 0;

    if (rankByRelevance) {
      let candidates = await Product.find(filter)
        .populate('category', 'name slug status parentCategory')
        .sort(sortObj)
        .limit(200)
        .lean();

      if (candidates.length === 0) {
        // Fuzzy fallback for minor spelling variations or concatenated terms
        const fallbackPool = await Product.find(baseFilter)
          .populate('category', 'name slug status parentCategory')
          .sort(sortObj)
          .limit(300)
          .lean();

        const requiredTokens =
          searchTokens.length <= 2 ? searchTokens.length : Math.ceil(searchTokens.length * 0.65);

        candidates = fallbackPool
          .map((prod) => ({
            prod,
            meta: scoreProductMatch(prod, searchTokens, catById),
          }))
          .filter((entry) => entry.meta.matchedTokens >= requiredTokens && entry.meta.score >= 12)
          .sort((a, b) => {
            if (b.meta.matchedTokens !== a.meta.matchedTokens) {
              return b.meta.matchedTokens - a.meta.matchedTokens;
            }
            if (b.meta.score !== a.meta.score) return b.meta.score - a.meta.score;
            return new Date(b.prod.createdAt) - new Date(a.prod.createdAt);
          })
          .map((entry) => entry.prod);
      } else {
        candidates = candidates
          .map((prod) => ({ prod, meta: scoreProductMatch(prod, searchTokens, catById) }))
          .sort((a, b) => {
            if (b.meta.matchedTokens !== a.meta.matchedTokens) {
              return b.meta.matchedTokens - a.meta.matchedTokens;
            }
            if (b.meta.score !== a.meta.score) return b.meta.score - a.meta.score;
            return new Date(b.prod.createdAt) - new Date(a.prod.createdAt);
          })
          .map((entry) => entry.prod);
      }

      total = candidates.length;
      products = candidates.slice(skip, skip + limitNum);
    } else {
      let prodQuery = Product.find(filter)
        .populate('category', 'name slug status parentCategory')
        .sort(sortObj)
        .skip(skip)
        .limit(limitNum);

      if (isPublicQuery) {
        prodQuery = prodQuery.select('-description -seoDescription -seoTitle');
      }

      [products, total] = await Promise.all([
        prodQuery.lean(),
        Product.countDocuments(filter),
      ]);

      // Fuzzy fallback when explicit non-default sort is used and exact tokens had 0 matches
      if (total === 0 && searchTokens.length > 0) {
        const fallbackPool = await Product.find(baseFilter)
          .populate('category', 'name slug status parentCategory')
          .sort(sortObj)
          .limit(300)
          .lean();

        const requiredTokens =
          searchTokens.length <= 2 ? searchTokens.length : Math.ceil(searchTokens.length * 0.65);

        const matched = fallbackPool.filter((prod) => {
          const { score, matchedTokens } = scoreProductMatch(prod, searchTokens, catById);
          return matchedTokens >= requiredTokens && score >= 12;
        });

        total = matched.length;
        products = matched.slice(skip, skip + limitNum);
      }
    }

    if (isPublicQuery) {
      products = products.map(({ description, seoDescription, seoTitle, ...rest }) => rest);
    }

    const payload = {
      products,
      total,
      page: pageNum,
      pages: Math.ceil(total / limitNum),
    };

    if (isPublicQuery) {
      cache.set(cacheKey, payload, hasSearch ? 15000 : 30000);
      res.set(
        'Cache-Control',
        hasSearch ? 'no-cache' : 'public, max-age=30, stale-while-revalidate=120'
      );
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
