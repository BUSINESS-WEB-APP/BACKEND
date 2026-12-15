const mongoose = require('mongoose');

const categorySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, unique: true },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    description: { type: String, default: '' },
    image: { type: String, default: '' },
    parentCategory: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', default: null },
    sections: {
      type: [{ type: String, enum: ['men', 'women', 'unisex'] }],
      default: ['men', 'women', 'unisex'],
    },
    status: {
      type: String,
      enum: ['available', 'coming_soon', 'hidden'],
      default: 'available',
    },
    displayOrder: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
    showInNavbar: { type: Boolean, default: true },
    showOnHome: { type: Boolean, default: true },
    seoTitle: { type: String, default: '' },
    seoDescription: { type: String, default: '' },
  },
  { timestamps: true }
);

categorySchema.index({ isActive: 1, status: 1, displayOrder: 1, name: 1 });
categorySchema.index({ parentCategory: 1 });

module.exports = mongoose.model('Category', categorySchema);
