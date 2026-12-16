const express = require('express');
const fs = require('fs');
const path = require('path');
const router = express.Router();
const upload = require('../middleware/upload');
const UploadedMedia = require('../models/UploadedMedia');
const { protect, adminOnly } = require('../middleware/auth');

const MIME_BY_EXT = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
};

function sanitizeFolder(raw) {
  const cleaned = String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '');
  return cleaned || 'general';
}

function buildUniqueFilename(originalName) {
  const ext = path.extname(originalName || '').toLowerCase();
  const base =
    path
      .basename(originalName || 'img', ext)
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 32) || 'img';
  return { filename: `${base}-${Date.now()}-${Math.round(Math.random() * 1e6)}${ext}`, ext };
}

router.post('/', protect, adminOnly, upload.array('images', 10), async (req, res, next) => {
  try {
    const folder = sanitizeFolder(req.query.folder);
    const destDir = path.join(upload.uploadDir, folder);
    try {
      fs.mkdirSync(destDir, { recursive: true });
    } catch {
      // Ephemeral/read-only filesystem fallback still persists in MongoDB.
    }

    const files = [];
    for (const f of req.files || []) {
      const { filename, ext } = buildUniqueFilename(f.originalname);
      const url = `/uploads/${folder}/${filename}`;
      const contentType = MIME_BY_EXT[ext] || f.mimetype || 'application/octet-stream';

      await UploadedMedia.create({
        url,
        folder,
        filename,
        contentType,
        size: f.size,
        data: f.buffer,
      });

      try {
        fs.writeFileSync(path.join(destDir, filename), f.buffer);
      } catch {
        // Ignore local disk cache write errors; DB holds authoritative copy.
      }

      files.push({
        url,
        filename,
        size: f.size,
      });
    }

    res.status(201).json({ files });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
