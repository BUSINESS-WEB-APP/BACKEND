require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const morgan = require('morgan');
const path = require('path');

const connectDB = require('./config/db');
const errorHandler = require('./middleware/errorHandler');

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

// Serve uploaded images with aggressive caching
app.use(
  '/uploads',
  express.static(path.join(__dirname, 'uploads'), {
    maxAge: '7d',
  })
);

app.use('/', seoRoutes);

app.get('/', (req, res) => {
  res.json({ status: 'ok', service: 'RAWFORM API' });
});

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'RAWFORM API', timestamp: new Date().toISOString() });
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

app.use((req, res) => {
  res.status(404).json({ message: `Route not found: ${req.originalUrl}` });
});

app.use(errorHandler);

const PORT = process.env.PORT || 5000;

if (require.main === module) {
  connectDB().then(() => {
    app.listen(PORT, () => {
      console.log(`RAWFORM API Server running on http://localhost:${PORT}`);
    });
  });
}

module.exports = app;
