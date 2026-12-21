const mongoose = require('mongoose');

const variantSchema = new mongoose.Schema(
  {
    size: { type: String, required: true, trim: true },
    color: { type: String, required: true, trim: true },
    sku: { type: String, required: true, trim: true },
    stock: { type: Number, required: true, min: 0, default: 0 },
    priceOverride: { type: Number, min: 0 },
  },
  { _id: true }
);

const productSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    sku: { type: String, required: true, unique: true, trim: true },
    shortDescription: { type: String, default: '' },
    description: { type: String, required: true },
    category: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', required: true },
    gender: { type: String, enum: ['men', 'women', 'unisex'], default: 'men', index: true },
    price: { type: Number, required: true, min: 0 },
    discountPrice: { type: Number, min: 0, default: null },
    images: [
      {
        url: { type: String, required: true },
        alt: { type: String, default: '' },
      },
    ],
    colors: [
      {
        name: { type: String, required: true },
        hex: { type: String, default: '#0A0A0A' },
      },
    ],
    variants: [variantSchema],
    totalStock: { type: Number, default: 0 },
    isNewArrival: { type: Boolean, default: false },
    isBestSeller: { type: Boolean, default: false },
    isFeatured: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    tags: [{ type: String, trim: true }],
    fabricAndCare: { type: String, default: '100% Heavyweight Combed Cotton (240 GSM). Cold machine wash inside out.' },
    fitType: { type: String, default: 'Boxy / Streetwear Fit' },
    sizeGuideType: { type: String, enum: ['tops', 'bottoms', 'hoodies', 'accessories'], default: 'tops' },
    ratingAvg: { type: Number, default: 0 },
    ratingCount: { type: Number, default: 0 },
    soldCount: { type: Number, default: 0 },
    seoTitle: { type: String, default: '' },
    seoDescription: { type: String, default: '' },
  },
  { timestamps: true }
);

productSchema.pre('save', function () {
  if (Array.isArray(this.variants)) {
    this.totalStock = this.variants.reduce((sum, v) => sum + (Number(v.stock) || 0), 0);
  }
});

productSchema.index({ name: 'text', description: 'text', tags: 'text', sku: 'text' });
productSchema.index({ isActive: 1, createdAt: -1 });
productSchema.index({ isActive: 1, isNewArrival: 1, createdAt: -1 });
productSchema.index({ isActive: 1, isBestSeller: 1, soldCount: -1 });
productSchema.index({ isActive: 1, category: 1, createdAt: -1 });
productSchema.index({ isActive: 1, gender: 1, createdAt: -1 });
productSchema.index({ isActive: 1, gender: 1, category: 1, createdAt: -1 });
productSchema.index({ totalStock: 1 });

module.exports = mongoose.model('Product', productSchema);
