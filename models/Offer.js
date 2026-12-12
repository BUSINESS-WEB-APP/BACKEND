const mongoose = require('mongoose');

const offerSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    subtitle: { type: String, default: '' },
    badge: { type: String, default: 'LIMITED DROP' },
    discountLabel: { type: String, default: '' },
    bannerImage: { type: String, default: '' },
    couponCode: { type: String, default: '', uppercase: true },
    linkUrl: { type: String, default: '/shop' },
    applicableCategories: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Category' }],
    startDate: { type: Date, default: Date.now },
    endDate: { type: Date, default: null },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

offerSchema.index({ isActive: 1, createdAt: -1 });

module.exports = mongoose.model('Offer', offerSchema);
