const express = require('express');
const router = express.Router();
const upload = require('../middleware/upload');
const { protect, adminOnly } = require('../middleware/auth');

router.post('/', protect, adminOnly, upload.array('images', 10), (req, res) => {
  const folder = req.query.folder ? req.query.folder.replace(/[^a-zA-Z0-9_-]/g, '') : 'general';
  const files = (req.files || []).map((f) => ({
    url: `/uploads/${folder}/${f.filename}`,
    filename: f.filename,
    size: f.size,
  }));
  res.status(201).json({ files });
});

module.exports = router;
