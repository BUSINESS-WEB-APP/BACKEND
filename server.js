require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const morgan = require('morgan');
const fs = require('fs');
const path = require('path');

const connectDB = require('./config/db');
const errorHandler = require('./middleware/errorHandler');
const UploadedMedia = require('./models/UploadedMedia');

const authRoutes = require('./routes/authRoutes');
const productRoutes = require('./routes/productRoutes');
const categoryRoutes = require('./routes/categoryRoutes');
const orderRoutes = require('./routes/orderRoutes');
const couponRoutes = require('./routes/couponRoutes');
const bannerOfferRoutes = require('./routes/bannerOfferRoutes');
const reviewEnquiryRoutes = require('./routes/reviewEnquiryRoutes');
const settingsAdminRoutes = require('./routes/settingsAdminRoutes');
const uploadRoutes = require('./routes/uploadRoutes');
const seoRoutes = require('./routes/seoRoutes');
const chatRoutes = require('./routes/chatRoutes');
const invoiceRoutes = require('./routes/invoiceRoutes');

const app = express();
app.set('trust proxy', 1);

const configuredOrigins = (process.env.CLIENT_URL || '')
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const defaultProdOrigins = ['https://eighty8-seven.vercel.app'];
const allowedOrigins = new Set([...configuredOrigins, ...defaultProdOrigins]);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);
app.use(compression());
app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin) return cb(null, true);
      const cleanOrigin = origin.replace(/\/+$/, '');
      if (
        allowedOrigins.has(cleanOrigin) ||
        /^https:\/\/eighty8(-[a-z0-9-]+)?\.vercel\.app$/i.test(cleanOrigin) ||
        (process.env.NODE_ENV !== 'production' &&
          /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(cleanOrigin))
      ) {
        return cb(null, true);
      }
      return cb(new Error(`CORS policy blocked origin: ${origin}`));
    },
    credentials: true,
  })
);
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
if (process.env.NODE_ENV !== 'test') {
  app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));
}

// Serve uploaded images with aggressive caching, falling back to MongoDB storage after ephemeral restarts
const uploadsRoot = path.join(__dirname, 'uploads');
app.use(
  '/uploads',
  express.static(uploadsRoot, {
    maxAge: '7d',
  })
);

app.get('/uploads/:folder/:filename', async (req, res, next) => {
  try {
    const folder = String(req.params.folder || '');
    const filename = String(req.params.filename || '');
    if (
      !/^[a-zA-Z0-9_-]+$/.test(folder) ||
      !/^[a-zA-Z0-9._-]+$/.test(filename) ||
      filename.includes('..')
    ) {
      return next();
    }

    const url = `/uploads/${folder}/${filename}`;
    const media = await UploadedMedia.findOne({ url }).select('data contentType');
    if (!media || !media.data) {
      return next();
    }

    const buf = Buffer.isBuffer(media.data)
      ? media.data
      : Buffer.from(media.data.buffer || media.data);

    // Warm local disk cache asynchronously so subsequent hits skip MongoDB.
    try {
      const folderDir = path.join(uploadsRoot, folder);
      fs.mkdirSync(folderDir, { recursive: true });
      fs.writeFileSync(path.join(folderDir, filename), buf);
    } catch {
      // Ignore disk cache warm errors.
    }

    res.set('Content-Type', media.contentType || 'application/octet-stream');
    res.set('Cache-Control', 'public, max-age=604800');
    res.set('X-Content-Type-Options', 'nosniff');
    if (media.contentType === 'image/svg+xml') {
      res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
    }
    return res.send(buf);
  } catch (err) {
    return next(err);
  }
});

app.use('/', seoRoutes);

app.get('/', (req, res) => {
  res.json({ status: 'ok', service: 'REDVEIN API' });
});

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'REDVEIN API',
    mediaPersistence: 'mongodb',
    timestamp: new Date().toISOString(),
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/products', productRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/coupons', couponRoutes);
app.use('/api', bannerOfferRoutes);
app.use('/api', reviewEnquiryRoutes);
app.use('/api', settingsAdminRoutes);
app.use('/api/upload', uploadRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/invoices', invoiceRoutes);

app.use((req, res) => {
  res.status(404).json({ message: `Route not found: ${req.originalUrl}` });
});

app.use(errorHandler);

const PORT = process.env.PORT || 5000;

if (require.main === module) {
  connectDB().then(() => {
    app.listen(PORT, () => {
      console.log(`REDVEIN API Server running on http://localhost:${PORT}`);
    });
  });
}

module.exports = app;
