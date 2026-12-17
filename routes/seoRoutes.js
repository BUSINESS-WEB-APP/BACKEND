const express = require('express');
const router = express.Router();
const Product = require('../models/Product');
const Category = require('../models/Category');

const getBaseUrl = (req) => {
  const configured = (process.env.CLIENT_URL || '')
    .split(',')
    .map((u) => u.trim().replace(/\/+$/, ''))
    .find(Boolean);
  if (configured) return configured;

  const host = req.get('x-forwarded-host') || req.get('host') || '';
  if (host && !host.includes('onrender.com')) {
    const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
    return `${proto}://${host}`;
  }
  return 'https://eighty8-seven.vercel.app';
};

router.get('/robots.txt', (req, res) => {
  const baseUrl = getBaseUrl(req);
  const content = [
    'User-agent: *',
    'Allow: /',
    'Disallow: /admin',
    'Disallow: /admin/',
    'Disallow: /checkout',
    'Disallow: /cart',
    'Disallow: /wishlist',
    'Disallow: /account',
    'Disallow: /api/',
    '',
    `Sitemap: ${baseUrl}/sitemap.xml`,
  ].join('\n');

  res.type('text/plain').send(content);
});

router.get('/sitemap.xml', async (req, res, next) => {
  try {
    const baseUrl = getBaseUrl(req);
    const [categories, products] = await Promise.all([
      Category.find({ isActive: true }).select('slug updatedAt').lean(),
      Product.find({ isActive: true }).select('slug updatedAt').lean(),
    ]);

    const today = new Date().toISOString().split('T')[0];

    const staticPaths = [
      { loc: '/', changefreq: 'daily', priority: '1.0', lastmod: today },
      { loc: '/shop', changefreq: 'daily', priority: '0.9', lastmod: today },
      { loc: '/new-arrivals', changefreq: 'daily', priority: '0.9', lastmod: today },
      { loc: '/best-sellers', changefreq: 'daily', priority: '0.9', lastmod: today },
      { loc: '/about', changefreq: 'monthly', priority: '0.6', lastmod: today },
      { loc: '/contact', changefreq: 'monthly', priority: '0.6', lastmod: today },
      { loc: '/track-order', changefreq: 'monthly', priority: '0.5', lastmod: today },
      { loc: '/privacy-policy', changefreq: 'yearly', priority: '0.3', lastmod: today },
      { loc: '/terms-conditions', changefreq: 'yearly', priority: '0.3', lastmod: today },
      { loc: '/return-refund-policy', changefreq: 'yearly', priority: '0.4', lastmod: today },
    ];

    const catUrls = categories.map((c) => ({
      loc: `/category/${c.slug}`,
      changefreq: 'weekly',
      priority: '0.8',
      lastmod: (c.updatedAt ? new Date(c.updatedAt) : new Date()).toISOString().split('T')[0],
    }));

    const prodUrls = products.map((p) => ({
      loc: `/product/${p.slug}`,
      changefreq: 'weekly',
      priority: '0.8',
      lastmod: (p.updatedAt ? new Date(p.updatedAt) : new Date()).toISOString().split('T')[0],
    }));

    const all = [...staticPaths, ...catUrls, ...prodUrls];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${all
  .map(
    (u) => `  <url>
    <loc>${baseUrl}${u.loc}</loc>
    <lastmod>${u.lastmod}</lastmod>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`
  )
  .join('\n')}
</urlset>`;

    res.type('application/xml').send(xml);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
