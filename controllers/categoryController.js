const Category = require('../models/Category');
const Product = require('../models/Product');
const { slugify } = require('../utils/helpers');
const cache = require('../utils/cache');
const googleSheets = require('../services/googleSheetsService');

const VALID_SECTIONS = ['men', 'women', 'unisex'];
const DEFAULT_ACTIVE_SECTIONS = ['men', 'women'];

const normalizeSections = (raw, fallback = DEFAULT_ACTIVE_SECTIONS) => {
  if (!Array.isArray(raw)) return fallback;
  const cleaned = [...new Set(raw.map((s) => String(s || '').trim().toLowerCase()).filter((s) => VALID_SECTIONS.includes(s)))];
  return cleaned.length > 0 ? cleaned : fallback;
};

const normalizeStatusFlags = (body, existing = null) => {
  let status = body.status;
  let isActive = body.isActive;

  if (status && ['available', 'coming_soon', 'hidden'].includes(status)) {
    isActive = status !== 'hidden';
  } else if (isActive !== undefined) {
    status = isActive ? (existing?.status === 'coming_soon' ? 'coming_soon' : 'available') : 'hidden';
  } else if (!existing) {
    status = 'available';
    isActive = true;
  }

  return { status, isActive };
};

const invalidateCategoryCaches = () => {
  cache.del('categories:public');
  cache.del('storefront:bootstrap');
  cache.invalidatePrefix('products:');
  cache.invalidatePrefix('product:');
};

exports.getCategories = async (req, res, next) => {
  try {
    const isAll = req.query.all === 'true';
    const sectionParam = String(req.query.section || '').trim().toLowerCase();
    const validSection = VALID_SECTIONS.includes(sectionParam) ? sectionParam : '';

    if (!isAll && !validSection) {
      const cached = cache.get('categories:public');
      if (cached) {
        res.set('Cache-Control', 'no-cache');
        return res.json({ categories: cached });
      }
    }

    const filter = isAll ? {} : { isActive: true, status: { $ne: 'hidden' } };

    const [categories, productCounts] = await Promise.all([
      Category.find(filter)
        .populate('parentCategory', 'name slug')
        .sort({ displayOrder: 1, name: 1 })
        .lean(),
      Product.aggregate([{ $group: { _id: '$category', count: { $sum: 1 } } }]),
    ]);

    const countMap = {};
    productCounts.forEach((row) => {
      if (row._id) countMap[String(row._id)] = row.count;
    });

    let enriched = categories.map((c) => ({
      ...c,
      sections: normalizeSections(c.sections),
      status: c.status || (c.isActive ? 'available' : 'hidden'),
      productCount: countMap[String(c._id)] || 0,
    }));

    if (validSection) {
      enriched = enriched.filter((c) => c.sections.includes(validSection));
    }

    if (!isAll && !validSection) {
      cache.set('categories:public', enriched, 60000);
    }

    res.set('Cache-Control', 'no-store, no-cache');
    res.json({ categories: enriched });
  } catch (err) {
    next(err);
  }
};

exports.getCategoryBySlug = async (req, res, next) => {
  try {
    const category = await Category.findOne({ slug: req.params.slug.toLowerCase() })
      .populate('parentCategory', 'name slug')
      .lean();
    if (!category) return res.status(404).json({ message: 'Category not found' });
    category.sections = normalizeSections(category.sections);
    res.set('Cache-Control', 'no-cache');
    res.json({ category });
  } catch (err) {
    next(err);
  }
};

exports.createCategory = async (req, res, next) => {
  try {
    const {
      name,
      slug,
      description,
      image,
      parentCategory,
      sections,
      displayOrder,
      showInNavbar,
      showOnHome,
      seoTitle,
      seoDescription,
    } = req.body;
    if (!name || !name.trim()) return res.status(400).json({ message: 'Category name is required' });

    const finalSlug = slug && slug.trim() ? slugify(slug) : slugify(name);
    const { status, isActive } = normalizeStatusFlags(req.body);
    const cleanSections = normalizeSections(sections);

    const category = await Category.create({
      name: name.trim(),
      slug: finalSlug,
      description: description || '',
      image: image || '',
      parentCategory: parentCategory && String(parentCategory).trim() ? parentCategory : null,
      sections: cleanSections,
      status,
      displayOrder: Number(displayOrder) || 0,
      isActive,
      showInNavbar: showInNavbar !== undefined ? showInNavbar : true,
      showOnHome: showOnHome !== undefined ? showOnHome : true,
      seoTitle: seoTitle || '',
      seoDescription: seoDescription || '',
    });
    await category.populate('parentCategory', 'name slug');
    invalidateCategoryCaches();
    googleSheets.queueSync(['categories']);
    res.status(201).json({ category });
  } catch (err) {
    next(err);
  }
};

exports.updateCategory = async (req, res, next) => {
  try {
    const existing = await Category.findById(req.params.id);
    if (!existing) return res.status(404).json({ message: 'Category not found' });

    const updates = {};
    const stringFields = ['name', 'description', 'image', 'seoTitle', 'seoDescription'];
    for (const f of stringFields) {
      if (req.body[f] !== undefined) {
        updates[f] = f === 'name' ? String(req.body[f]).trim() : req.body[f];
      }
    }
    if (req.body.slug !== undefined && String(req.body.slug).trim()) {
      updates.slug = slugify(req.body.slug);
    } else if (updates.name && !req.body.slug) {
      // Keep existing slug unless explicitly changed
    }
    if (req.body.displayOrder !== undefined) {
      updates.displayOrder = Number(req.body.displayOrder) || 0;
    }
    if (req.body.showInNavbar !== undefined) {
      updates.showInNavbar = Boolean(req.body.showInNavbar);
    }
    if (req.body.showOnHome !== undefined) {
      updates.showOnHome = Boolean(req.body.showOnHome);
    }
    if (req.body.sections !== undefined) {
      updates.sections = normalizeSections(req.body.sections, normalizeSections(existing.sections));
    }

    if ('parentCategory' in req.body) {
      if (!req.body.parentCategory || !String(req.body.parentCategory).trim()) {
        updates.parentCategory = null;
      } else if (String(req.body.parentCategory) === String(req.params.id)) {
        return res.status(400).json({ message: 'A category cannot be its own parent.' });
      } else {
        updates.parentCategory = req.body.parentCategory;
      }
    }

    const { status, isActive } = normalizeStatusFlags(req.body, existing);
    if (status !== undefined) updates.status = status;
    if (isActive !== undefined) updates.isActive = isActive;

    const category = await Category.findByIdAndUpdate(req.params.id, updates, {
      returnDocument: 'after',
      runValidators: true,
    })
      .populate('parentCategory', 'name slug')
      .lean();

    category.sections = normalizeSections(category.sections);
    invalidateCategoryCaches();
    googleSheets.queueSync(['categories', 'products']);
    res.json({ category });
  } catch (err) {
    next(err);
  }
};

exports.deleteCategory = async (req, res, next) => {
  try {
    const [linkedProducts, linkedChildren] = await Promise.all([
      Product.countDocuments({ category: req.params.id }),
      Category.countDocuments({ parentCategory: req.params.id }),
    ]);

    if (linkedProducts > 0) {
      return res
        .status(400)
        .json({ message: `Cannot delete: ${linkedProducts} product(s) are assigned to this category.` });
    }
    if (linkedChildren > 0) {
      return res
        .status(400)
        .json({ message: `Cannot delete: ${linkedChildren} sub-category(ies) belong to this category.` });
    }

    const category = await Category.findByIdAndDelete(req.params.id);
    if (!category) return res.status(404).json({ message: 'Category not found' });
    invalidateCategoryCaches();
    googleSheets.queueSync(['categories']);
    res.json({ message: 'Category deleted successfully' });
  } catch (err) {
    next(err);
  }
};
