const mongoose = require('mongoose');

const uploadedMediaSchema = new mongoose.Schema(
  {
    url: { type: String, required: true, unique: true, trim: true, index: true },
    folder: { type: String, required: true, trim: true },
    filename: { type: String, required: true, trim: true },
    contentType: { type: String, required: true, default: 'application/octet-stream' },
    size: { type: Number, required: true, default: 0 },
    data: { type: Buffer, required: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('UploadedMedia', uploadedMediaSchema);
