const Review = require('../models/Review');
const Product = require('../models/Product');
const Order = require('../models/Order');
const Enquiry = require('../models/Enquiry');
const cache = require('../utils/cache');
const googleSheets = require('../services/googleSheetsService');

async function recalculateProductRating(productId) {
  const stats = await Review.aggregate([
    { $match: { product: productId, isApproved: true } },
    { $group: { _id: '$product', avg: { $avg: '$rating' }, count: { $sum: 1 } } },
  ]);
  const ratingAvg = stats[0] ? Math.round(stats[0].avg * 10) / 10 : 0;
  const ratingCount = stats[0] ? stats[0].count : 0;
  await Product.findByIdAndUpdate(productId, { ratingAvg, ratingCount });
  cache.invalidatePrefix('products:');
  cache.invalidatePrefix('product:');
}

exports.getProductReviews = async (req, res, next) => {
  try {
    const reviews = await Review.find({ product: req.params.productId, isApproved: true })
      .sort({ createdAt: -1 })
      .lean();
    res.json({ reviews });
  } catch (err) {
    next(err);
  }
};

exports.createReview = async (req, res, next) => {
  try {
    const { productId, rating, title, comment, images } = req.body;
    if (!productId || !rating || !comment) {
      return res.status(400).json({ message: 'Product, rating, and comment are required' });
    }

    const product = await Product.findById(productId);
    if (!product) return res.status(404).json({ message: 'Product not found' });

    const safeImages = Array.isArray(images)
      ? images
          .map((u) => (typeof u === 'string' ? u.trim() : ''))
          .filter((u) => /^\/uploads\/reviews\/[a-zA-Z0-9._-]+$/.test(u))
          .slice(0, 4)
      : [];

    const hasPurchased = await Order.exists({
      user: req.user._id,
      'items.product': product._id,
      orderStatus: { $ne: 'cancelled' },
    });

    const review = await Review.create({
      product: product._id,
      user: req.user._id,
      userName: req.user.name,
      rating: Number(rating),
      title: title || '',
      comment,
      images: safeImages,
      isVerifiedBuyer: Boolean(hasPurchased),
      isApproved: true,
    });

    await recalculateProductRating(product._id);
    googleSheets.queueSync(['reviews']);
    res.status(201).json({ review });
  } catch (err) {
    next(err);
  }
};

exports.getAllReviewsAdmin = async (req, res, next) => {
  try {
    const reviews = await Review.find()
      .populate('product', 'name slug')
      .sort({ createdAt: -1 })
      .lean();
    res.json({ reviews });
  } catch (err) {
    next(err);
  }
};

exports.updateReviewAdmin = async (req, res, next) => {
  try {
    const review = await Review.findByIdAndUpdate(req.params.id, req.body, { new: true }).populate(
      'product',
      'name slug'
    );
    if (!review) return res.status(404).json({ message: 'Review not found' });
    await recalculateProductRating(review.product._id);
    googleSheets.queueSync(['reviews']);
    res.json({ review });
  } catch (err) {
    next(err);
  }
};

exports.deleteReviewAdmin = async (req, res, next) => {
  try {
    const review = await Review.findByIdAndDelete(req.params.id);
    if (!review) return res.status(404).json({ message: 'Review not found' });
    await recalculateProductRating(review.product);
    googleSheets.queueSync(['reviews']);
    res.json({ message: 'Review deleted' });
  } catch (err) {
    next(err);
  }
};

// CONTACT ENQUIRIES
exports.createEnquiry = async (req, res, next) => {
  try {
    const { name, email, phone, subject, message } = req.body;
    if (!name || !email || !subject || !message) {
      return res.status(400).json({ message: 'Name, email, subject, and message are required' });
    }
    const enquiry = await Enquiry.create({ name, email, phone, subject, message });
    googleSheets.queueSync(['enquiries']);
    res.status(201).json({ enquiry, message: 'Thank you! Your enquiry has been received.' });
  } catch (err) {
    next(err);
  }
};

exports.getAllEnquiriesAdmin = async (req, res, next) => {
  try {
    const enquiries = await Enquiry.find().sort({ createdAt: -1 }).lean();
    res.json({ enquiries });
  } catch (err) {
    next(err);
  }
};

exports.updateEnquiryAdmin = async (req, res, next) => {
  try {
    const enquiry = await Enquiry.findByIdAndUpdate(req.params.id, req.body, { new: true });
    if (!enquiry) return res.status(404).json({ message: 'Enquiry not found' });
    googleSheets.queueSync(['enquiries', 'escalations']);
    res.json({ enquiry });
  } catch (err) {
    next(err);
  }
};

exports.deleteEnquiryAdmin = async (req, res, next) => {
  try {
    const enquiry = await Enquiry.findByIdAndDelete(req.params.id);
    if (!enquiry) return res.status(404).json({ message: 'Enquiry not found' });
    googleSheets.queueSync(['enquiries', 'escalations']);
    res.json({ message: 'Enquiry deleted' });
  } catch (err) {
    next(err);
  }
};
