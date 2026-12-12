const mongoose = require('mongoose');

const bannerSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    subtitle: { type: String, default: '' },
    badgeText: { type: String, default: '' },
    ctaText: { type: String, default: 'SHOP NOW' },
    ctaLink: { type: String, default: '/shop' },
    imageDesktop: { type: String, required: true },
    imageMobile: { type: String, default: '' },
    placement: {
      type: String,
      enum: ['hero', 'mid_banner', 'editorial', 'collection_feature'],
      default: 'hero',
    },
    displayOrder: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

bannerSchema.index({ isActive: 1, placement: 1, displayOrder: 1 });

module.exports = mongoose.model('Banner', bannerSchema);
