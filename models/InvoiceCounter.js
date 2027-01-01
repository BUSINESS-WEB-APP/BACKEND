const mongoose = require('mongoose');

const invoiceCounterSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true }, // e.g. 'RV-2027'
    seq: { type: Number, default: 0 },
  },
  { versionKey: false }
);

module.exports = mongoose.model('InvoiceCounter', invoiceCounterSchema);
