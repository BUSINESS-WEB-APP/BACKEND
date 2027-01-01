const mongoose = require('mongoose');

const invoiceItemSchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', default: null },
    name: { type: String, required: true },
    sku: { type: String, default: '' },
    size: { type: String, default: '' },
    color: { type: String, default: '' },
    price: { type: Number, required: true },
    quantity: { type: Number, required: true, min: 1 },
    lineTotal: { type: Number, required: true },
  },
  { _id: false }
);

const invoiceHistorySchema = new mongoose.Schema(
  {
    status: { type: String, required: true },
    note: { type: String, default: '' },
    changedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const invoiceSchema = new mongoose.Schema(
  {
    invoiceNumber: { type: String, required: true, unique: true, trim: true }, // RV-YYYY-0001
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, unique: true },
    orderNumber: { type: String, required: true, trim: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    status: {
      type: String,
      enum: ['issued', 'cancelled', 'refunded'],
      default: 'issued',
    },
    issuedAt: { type: Date, default: Date.now },
    isNonGst: { type: Boolean, default: true },
    storeDetails: {
      name: { type: String, default: 'REDVEIN' },
      address: { type: String, default: 'Pudukkottai, Tamil Nadu, India' },
      email: { type: String, default: 'redvein.co@gmail.com' },
      whatsapp: { type: String, default: '+91 9677493165' },
    },
    customer: {
      name: { type: String, required: true },
      email: { type: String, required: true },
      phone: { type: String, default: '' },
      shippingAddress: {
        fullName: { type: String, default: '' },
        phone: { type: String, default: '' },
        line1: { type: String, default: '' },
        line2: { type: String, default: '' },
        city: { type: String, default: '' },
        state: { type: String, default: '' },
        pincode: { type: String, default: '' },
        country: { type: String, default: 'India' },
      },
    },
    items: [invoiceItemSchema],
    pricing: {
      subtotal: { type: Number, required: true },
      discountAmount: { type: Number, default: 0 },
      couponCode: { type: String, default: '' },
      shippingFee: { type: Number, default: 0 },
      taxAmount: { type: Number, default: 0 },
      totalAmount: { type: Number, required: true },
    },
    payment: {
      method: { type: String, default: 'razorpay' },
      status: { type: String, default: 'paid' },
      razorpayOrderId: { type: String, default: '' },
      razorpayPaymentId: { type: String, default: '' },
    },
    exchangePolicyNote: {
      type: String,
      default:
        'Need a different size? Request an exchange within 7 days of delivery from My Account → Orders.',
    },
    statusHistory: [invoiceHistorySchema],
  },
  { timestamps: true }
);

invoiceSchema.index({ user: 1, issuedAt: -1 });
invoiceSchema.index({ orderNumber: 1 });
invoiceSchema.index({ status: 1, issuedAt: -1 });

module.exports = mongoose.model('Invoice', invoiceSchema);
