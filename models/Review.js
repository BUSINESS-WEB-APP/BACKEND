const mongoose = require('mongoose');

const reviewSchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    userName: { type: String, required: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
    title: { type: String, default: '' },
    comment: { type: String, required: true },
    images: { type: [String], default: [] },
    isVerifiedBuyer: { type: Boolean, default: false },
    isApproved: { type: Boolean, default: true },
    adminReply: { type: String, default: '' },
  },
  { timestamps: true }
);

reviewSchema.index({ product: 1, isApproved: 1, createdAt: -1 });

module.exports = mongoose.model('Review', reviewSchema);
