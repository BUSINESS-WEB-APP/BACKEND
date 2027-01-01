const mongoose = require('mongoose');
const Product = require('../models/Product');
const Category = require('../models/Category');
const Review = require('../models/Review');
const { slugify } = require('../utils/helpers');
const cache = require('../utils/cache');
const googleSheets = require('../services/googleSheetsService');

const {
  getColorFamiliesFromHex,
  getCanonicalColorFamily,
  productMatchesColorTerm,
  parseSearchIntents,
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

const SIZE_SORT_ORDER = ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'ONE SIZE', '28', '30', '32', '34', '36'];
const COLOR_FAMILY_DISPLAY = [
  { key: 'black', label: 'Black', hex: '#141414' },
  { key: 'white', label: 'White', hex: '#F7F7F4' },
  { key: 'beige', label: 'Beige', hex: '#E5DEC9' },
  { key: 'grey', label: 'Grey', hex: '#52565B' },
  { key: 'green', label: 'Green', hex: '#4F5D4E' },
  { key: 'blue', label: 'Blue', hex: '#283C5A' },
  { key: 'brown', label: 'Brown', hex: '#5B4031' },
  { key: 'red', label: 'Red', hex: '#7A2323' },
];

exports.getProductFilters = async (req, res, next) => {
  try {
    const reqGender = String(req.query.gender || '').trim().toLowerCase();
    const validGender = ['men', 'women', 'unisex'].includes(reqGender) ? reqGender : '';
    const reqCategory = String(req.query.category || '').trim();
    const reqInStock = req.query.inStock === 'true';
    const reqNewArrival = req.query.isNewArrival === 'true';
    const reqBestSeller = req.query.isBestSeller === 'true';

    const cacheKey = `products:filters:${req.originalUrl}`;
    const cached = cache.get(cacheKey);
    if (cached) {
      res.set('Cache-Control', 'no-cache');
      return res.json(cached);
    }

    const allCats = await Category.find(
      {},
      '_id slug parentCategory sections isActive status'
    ).lean();
    const hiddenIds = allCats
      .filter((c) => !c.isActive || c.status === 'hidden')
      .map((c) => c._id);

    const baseFacetFilter = { isActive: true };
    if (validGender) {
      baseFacetFilter.gender = validGender === 'men' ? { $in: ['men', null] } : validGender;
    }
    if (hiddenIds.length > 0) baseFacetFilter.category = { $nin: hiddenIds };
    if (reqInStock) baseFacetFilter.totalStock = { $gt: 0 };
    if (reqNewArrival) baseFacetFilter.isNewArrival = true;
    if (reqBestSeller) baseFacetFilter.isBestSeller = true;

    const allScopeProds = await Product.find(baseFacetFilter)
      .select('category colors variants.size variants.color price discountPrice')
      .lean();

    // Compute per-category counts scoped to current gender/flags (before category lock)
    const directCounts = new Map();
    for (const p of allScopeProds) {
      if (p.category) {
        const cid = String(p.category);
        directCounts.set(cid, (directCounts.get(cid) || 0) + 1);
      }
    }
    const categoryCounts = {};
    for (const c of allCats) {
      if (!c.isActive || c.status === 'hidden') continue;
      const cid = String(c._id);
      let count = directCounts.get(cid) || 0;
      const children = allCats.filter(
        (ch) => String(ch.parentCategory || '') === cid && ch.isActive && ch.status !== 'hidden'
      );
      for (const ch of children) {
        count += directCounts.get(String(ch._id)) || 0;
      }
      categoryCounts[cid] = count;
      if (c.slug) categoryCounts[c.slug] = count;
    }

    // Filter products down to selected category (plus children) for dynamic size/color/price facets
    let prods = allScopeProds;
    if (reqCategory && reqCategory !== 'all') {
      const targetCat = mongoose.Types.ObjectId.isValid(reqCategory)
        ? allCats.find((c) => String(c._id) === String(reqCategory))
        : allCats.find((c) => c.slug === reqCategory.toLowerCase());
      if (targetCat && targetCat.isActive && targetCat.status !== 'hidden') {
        const allowedIds = new Set([String(targetCat._id)]);
        allCats
          .filter((ch) => String(ch.parentCategory || '') === String(targetCat._id))
          .forEach((ch) => allowedIds.add(String(ch._id)));
        prods = allScopeProds.filter((p) => allowedIds.has(String(p.category || '')));
      } else {
        prods = [];
      }
    }

    const sizeSet = new Set();
    const swatchMap = new Map();
    const activeFamilies = new Set();
    let minPrice = Infinity;
    let maxPrice = 0;

    for (const p of prods) {
      const effectivePrice = Number(p.discountPrice ?? p.price) || 0;
      if (effectivePrice > 0) {
        if (effectivePrice < minPrice) minPrice = effectivePrice;
        if (effectivePrice > maxPrice) maxPrice = effectivePrice;
      }

      for (const v of p.variants || []) {
        if (v?.size) sizeSet.add(String(v.size).trim().toUpperCase());
      }

      for (const c of p.colors || []) {
        const name = String(c?.name || '').trim();
        const hex = String(c?.hex || '#171717').trim();
        if (name) {
          const lower = name.toLowerCase();
          if (!swatchMap.has(lower)) {
            swatchMap.set(lower, { name, hex });
          }
          for (const fam of COLOR_FAMILY_DISPLAY) {
            const directMatch = productMatchesColorTerm({ colors: [c], variants: [], tags: [], name: '' }, fam.label);
            if (directMatch) activeFamilies.add(fam.key);
          }
        }
        for (const hFam of getColorFamiliesFromHex(hex)) {
          activeFamilies.add(hFam);
        }
      }
    }

    const sizes = [...sizeSet].sort((a, b) => {
      const ia = SIZE_SORT_ORDER.indexOf(a);
      const ib = SIZE_SORT_ORDER.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b);
    });

    const colorFamilies = COLOR_FAMILY_DISPLAY.filter((f) => activeFamilies.has(f.key)).map(
      ({ label, hex }) => ({ name: label, hex })
    );

    const swatches = [...swatchMap.values()].sort((a, b) => a.name.localeCompare(b.name));

    const payload = {
      sizes,
      colorFamilies,
      swatches,
      categoryCounts,
      totalInSection: allScopeProds.length,
      priceRange: {
        min: Number.isFinite(minPrice) ? minPrice : 0,
        max: maxPrice || 5000,
      },
    };

    cache.set(cacheKey, payload, 30000);
    res.set('Cache-Control', 'no-cache');
    res.json(payload);
  } catch (err) {
    next(err);
  }
};

exports.getProducts = async (req, res, next) => {
  try {
    const {
      search,
      category,
      gender,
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
        res.set('Cache-Control', 'no-cache');
        return res.json(cached);
      }
    }

    const parsedIntent = hasSearch
      ? parseSearchIntents(search)
      : {
          cleanQuery: '',
          inferredGender: null,
          inferredSize: null,
          inferredMinPrice: null,
          inferredMaxPrice: null,
          inferredInStock: false,
          inferredNewArrival: false,
          inferredBestSeller: false,
        };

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

    const reqGender = String(gender || '').trim().toLowerCase();
    if (
      ['men', 'women', 'unisex'].includes(reqGender) &&
      parsedIntent.inferredGender &&
      reqGender !== parsedIntent.inferredGender
    ) {
      return res.json({ products: [], total: 0, page: 1, pages: 0 });
    }
    const effectiveGender = ['men', 'women', 'unisex'].includes(reqGender)
      ? reqGender
      : parsedIntent.inferredGender;
    if (effectiveGender === 'men') {
      baseFilter.gender = { $in: ['men', null] };
    } else if (effectiveGender === 'women' || effectiveGender === 'unisex') {
      baseFilter.gender = effectiveGender;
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

    const effectiveInStock = inStock === 'true' || parsedIntent.inferredInStock;

    // Combine explicit size filter (OR across selected sizes) with search-parsed size intent (AND)
    const explicitSizes = size
      ? size
          .split(',')
          .map((s) => s.trim().toUpperCase())
          .filter(Boolean)
      : [];
    const buildSizeMatch = (sizesArr) => ({
      variants: {
        $elemMatch: {
          size: { $in: sizesArr.map((s) => new RegExp(`^${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i')) },
          ...(effectiveInStock ? { stock: { $gt: 0 } } : {}),
        },
      },
    });
    if (explicitSizes.length > 0 && parsedIntent.inferredSize) {
      baseFilter.$and = baseFilter.$and || [];
      baseFilter.$and.push(buildSizeMatch(explicitSizes), buildSizeMatch([parsedIntent.inferredSize]));
    } else if (explicitSizes.length > 0) {
      Object.assign(baseFilter, buildSizeMatch(explicitSizes));
    } else if (parsedIntent.inferredSize) {
      Object.assign(baseFilter, buildSizeMatch([parsedIntent.inferredSize]));
    }

    // Combine explicit min/max price with search-parsed price range (stricter intersection)
    const minCandidates = [];
    if (minPrice !== undefined && minPrice !== '') minCandidates.push(Number(minPrice));
    if (parsedIntent.inferredMinPrice !== null) minCandidates.push(parsedIntent.inferredMinPrice);

    const maxCandidates = [];
    if (maxPrice !== undefined && maxPrice !== '') maxCandidates.push(Number(maxPrice));
    if (parsedIntent.inferredMaxPrice !== null) maxCandidates.push(parsedIntent.inferredMaxPrice);

    if (minCandidates.length > 0 || maxCandidates.length > 0) {
      const min = minCandidates.length > 0 ? Math.max(...minCandidates) : 0;
      const max = maxCandidates.length > 0 ? Math.min(...maxCandidates) : 9999999;
      baseFilter.$and = baseFilter.$and || [];
      baseFilter.$and.push({
        $or: [
          { discountPrice: { $ne: null, $gt: 0, $gte: min, $lte: max } },
          {
            $and: [
              { $or: [{ discountPrice: null }, { discountPrice: { $lte: 0 } }] },
              { price: { $gte: min, $lte: max } },
            ],
          },
        ],
      });
    }

    if (effectiveInStock) {
      baseFilter.totalStock = { $gt: 0 };
    }
    if (isNewArrival === 'true' || parsedIntent.inferredNewArrival) baseFilter.isNewArrival = true;
    if (isBestSeller === 'true' || parsedIntent.inferredBestSeller) baseFilter.isBestSeller = true;
    if (isFeatured === 'true') baseFilter.isFeatured = true;

    const explicitColorTerms = color
      ? color
          .split(',')
          .map((c) => c.trim())
          .filter(Boolean)
      : [];

    const allSearchTokens = parsedIntent.cleanQuery
      ? tokenizeSearchQuery(parsedIntent.cleanQuery)
      : [];
    const colorTokens = allSearchTokens.filter((t) => Boolean(getCanonicalColorFamily(t)));
    const textTokens = allSearchTokens.filter((t) => !getCanonicalColorFamily(t));

    const filter = { ...baseFilter };
    if (baseFilter.$and) {
      filter.$and = [...baseFilter.$and];
    }

    const searchableCats = isPublicQuery
      ? allCats.filter((c) => c.isActive && c.status !== 'hidden')
      : allCats;

    if (textTokens.length > 0) {
      filter.$and = filter.$and || [];
      for (const tok of textTokens) {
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

    const hasColorEvaluation = colorTokens.length > 0 || explicitColorTerms.length > 0;
    const isPriceSort = sort === 'price_asc' || sort === 'price_desc';
    const rankByRelevance = allSearchTokens.length > 0 && (sort === 'relevance' || sort === 'newest');
    const needsJsEvaluation = hasColorEvaluation || rankByRelevance || isPriceSort;

    const getEffectivePrice = (p) =>
      p.discountPrice != null && Number(p.discountPrice) > 0
        ? Number(p.discountPrice)
        : Number(p.price) || 0;

    const passesColorConstraints = (prod) => {
      if (colorTokens.some((ct) => !productMatchesColorTerm(prod, ct))) {
        return false;
      }
      if (
        explicitColorTerms.length > 0 &&
        !explicitColorTerms.some((term) => productMatchesColorTerm(prod, term))
      ) {
        return false;
      }
      return true;
    };

    let products = [];
    let total = 0;

    if (needsJsEvaluation) {
      let candidates = await Product.find(filter)
        .populate('category', 'name slug status parentCategory')
        .sort(sortObj)
        .limit(300)
        .lean();

      candidates = candidates.filter(passesColorConstraints);

      if (candidates.length === 0 && textTokens.length > 0) {
        // Fuzzy fallback for minor spelling variations while still respecting color & base filters
        const fallbackPool = await Product.find(baseFilter)
          .populate('category', 'name slug status parentCategory')
          .sort(sortObj)
          .limit(300)
          .lean();

        const requiredTextTokens =
          textTokens.length <= 2 ? textTokens.length : Math.ceil(textTokens.length * 0.65);

        candidates = fallbackPool
          .filter(passesColorConstraints)
          .map((prod) => ({
            prod,
            meta: scoreProductMatch(prod, textTokens, catById),
          }))
          .filter((entry) => entry.meta.matchedTokens >= requiredTextTokens && entry.meta.score >= 12)
          .sort((a, b) => {
            if (b.meta.matchedTokens !== a.meta.matchedTokens) {
              return b.meta.matchedTokens - a.meta.matchedTokens;
            }
            if (b.meta.score !== a.meta.score) return b.meta.score - a.meta.score;
            return new Date(b.prod.createdAt) - new Date(a.prod.createdAt);
          })
          .map((entry) => entry.prod);
      } else if (rankByRelevance && allSearchTokens.length > 0) {
        candidates = candidates
          .map((prod) => ({ prod, meta: scoreProductMatch(prod, allSearchTokens, catById) }))
          .sort((a, b) => {
            if (b.meta.matchedTokens !== a.meta.matchedTokens) {
              return b.meta.matchedTokens - a.meta.matchedTokens;
            }
            if (b.meta.score !== a.meta.score) return b.meta.score - a.meta.score;
            return new Date(b.prod.createdAt) - new Date(a.prod.createdAt);
          })
          .map((entry) => entry.prod);
      }

      if (isPriceSort) {
        candidates = [...candidates].sort((a, b) =>
          sort === 'price_asc'
            ? getEffectivePrice(a) - getEffectivePrice(b)
            : getEffectivePrice(b) - getEffectivePrice(a)
        );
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
      res.set('Cache-Control', 'no-cache');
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
      res.set('Cache-Control', 'no-cache');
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
        ...(product.gender ? { gender: product.gender } : {}),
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
    res.set('Cache-Control', 'no-cache');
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

    const cleanGender = String(payload.gender || '').trim().toLowerCase();
    payload.gender = ['men', 'women', 'unisex'].includes(cleanGender) ? cleanGender : 'men';

    const product = await Product.create(payload);
    await product.populate('category', 'name slug');
    invalidateProductCaches();
    googleSheets.queueSync(['products', 'inventory']);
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
    if (updates.gender !== undefined) {
      const cleanGender = String(updates.gender || '').trim().toLowerCase();
      updates.gender = ['men', 'women', 'unisex'].includes(cleanGender) ? cleanGender : 'men';
    }
    if (updates.name && !updates.slug) {
      // keep existing slug unless explicitly changed
    } else if (updates.slug) {
      updates.slug = slugify(updates.slug);
    }

    Object.assign(product, updates);
    await product.save();
    await product.populate('category', 'name slug');
    invalidateProductCaches();
    googleSheets.queueSync(['products', 'inventory']);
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
    googleSheets.queueSync(['products', 'inventory']);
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
      googleSheets.queueSync(['products']);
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
    googleSheets.queueSync(['products', 'inventory']);
    res.json({ message: 'Inventory updated successfully' });
  } catch (err) {
    next(err);
  }
};
