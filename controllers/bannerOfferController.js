const Banner = require('../models/Banner');
const Offer = require('../models/Offer');
const cache = require('../utils/cache');
const googleSheets = require('../services/googleSheetsService');

const invalidateBannerOfferCaches = () => {
  cache.invalidatePrefix('banners:');
  cache.invalidatePrefix('offers:');
  cache.del('storefront:bootstrap');
};

// BANNERS
exports.getBanners = async (req, res, next) => {
  try {
    const isAll = req.query.all === 'true';
    const placement = req.query.placement || '';
    if (!isAll) {
      const cacheKey = `banners:${placement || 'active'}`;
      const cached = cache.get(cacheKey);
      if (cached) {
        res.set('Cache-Control', 'no-cache');
        return res.json({ banners: cached });
      }
    }

    const filter = isAll ? {} : { isActive: true };
    if (placement) filter.placement = placement;
    const banners = await Banner.find(filter).sort({ displayOrder: 1, createdAt: -1 }).lean();

    if (!isAll) {
      cache.set(`banners:${placement || 'active'}`, banners, 60000);
      res.set('Cache-Control', 'no-cache');
    }
    res.json({ banners });
  } catch (err) {
    next(err);
  }
};

exports.createBanner = async (req, res, next) => {
  try {
    const banner = await Banner.create(req.body);
    invalidateBannerOfferCaches();
    googleSheets.queueSync(['banners']);
    res.status(201).json({ banner });
  } catch (err) {
    next(err);
  }
};

exports.updateBanner = async (req, res, next) => {
  try {
    const banner = await Banner.findByIdAndUpdate(req.params.id, req.body, {
      returnDocument: 'after',
      runValidators: true,
    });
    if (!banner) return res.status(404).json({ message: 'Banner not found' });
    invalidateBannerOfferCaches();
    googleSheets.queueSync(['banners']);
    res.json({ banner });
  } catch (err) {
    next(err);
  }
};

exports.deleteBanner = async (req, res, next) => {
  try {
    const banner = await Banner.findByIdAndDelete(req.params.id);
    if (!banner) return res.status(404).json({ message: 'Banner not found' });
    invalidateBannerOfferCaches();
    googleSheets.queueSync(['banners']);
    res.json({ message: 'Banner deleted' });
  } catch (err) {
    next(err);
  }
};

// OFFERS
exports.getOffers = async (req, res, next) => {
  try {
    const isAll = req.query.all === 'true';
    if (!isAll) {
      const cached = cache.get('offers:active');
      if (cached) {
        res.set('Cache-Control', 'no-cache');
        return res.json({ offers: cached });
      }
    }

    const filter = isAll ? {} : { isActive: true };
    const offers = await Offer.find(filter)
      .populate('applicableCategories', 'name slug')
      .sort({ createdAt: -1 })
      .lean();

    if (!isAll) {
      cache.set('offers:active', offers, 60000);
      res.set('Cache-Control', 'no-cache');
    }
    res.json({ offers });
  } catch (err) {
    next(err);
  }
};

exports.createOffer = async (req, res, next) => {
  try {
    const offer = await Offer.create(req.body);
    await offer.populate('applicableCategories', 'name slug');
    invalidateBannerOfferCaches();
    googleSheets.queueSync(['offers']);
    res.status(201).json({ offer });
  } catch (err) {
    next(err);
  }
};

exports.updateOffer = async (req, res, next) => {
  try {
    const offer = await Offer.findByIdAndUpdate(req.params.id, req.body, {
      returnDocument: 'after',
      runValidators: true,
    }).populate('applicableCategories', 'name slug');
    if (!offer) return res.status(404).json({ message: 'Offer not found' });
    invalidateBannerOfferCaches();
    googleSheets.queueSync(['offers']);
    res.json({ offer });
  } catch (err) {
    next(err);
  }
};

exports.deleteOffer = async (req, res, next) => {
  try {
    const offer = await Offer.findByIdAndDelete(req.params.id);
    if (!offer) return res.status(404).json({ message: 'Offer not found' });
    invalidateBannerOfferCaches();
    googleSheets.queueSync(['offers']);
    res.json({ message: 'Offer deleted' });
  } catch (err) {
    next(err);
  }
};
