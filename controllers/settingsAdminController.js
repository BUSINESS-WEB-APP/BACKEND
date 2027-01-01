const SiteSettings = require('../models/SiteSettings');
const Category = require('../models/Category');
const Banner = require('../models/Banner');
const Offer = require('../models/Offer');
const Order = require('../models/Order');
const User = require('../models/User');
const Product = require('../models/Product');
const Enquiry = require('../models/Enquiry');
const Review = require('../models/Review');
const cache = require('../utils/cache');
const { invalidateUserCache } = require('../middleware/auth');
const googleSheets = require('../services/googleSheetsService');

const STOREFRONT_TTL_MS = 60000;

async function fetchPublicCategories() {
  const cached = cache.get('categories:public');
  if (cached) return cached;

  const [categories, productCounts] = await Promise.all([
    Category.find({ isActive: true, status: { $ne: 'hidden' } })
      .populate('parentCategory', 'name slug')
      .sort({ displayOrder: 1, name: 1 })
      .lean(),
    Product.aggregate([{ $group: { _id: '$category', count: { $sum: 1 } } }]),
  ]);

  const countMap = {};
  productCounts.forEach((row) => {
    if (row._id) countMap[String(row._id)] = row.count;
  });

  const enriched = categories.map((c) => ({
    ...c,
    sections:
      Array.isArray(c.sections) && c.sections.length > 0
        ? c.sections
        : ['men', 'women'],
    status: c.status || (c.isActive ? 'available' : 'hidden'),
    productCount: countMap[String(c._id)] || 0,
  }));

  cache.set('categories:public', enriched, STOREFRONT_TTL_MS);
  return enriched;
}

exports.getStorefrontBootstrap = async (req, res, next) => {
  try {
    const cached = cache.get('storefront:bootstrap');
    if (cached) {
      res.set('Cache-Control', 'no-cache');
      return res.json(cached);
    }

    const [settingsDoc, categories, banners, offers] = await Promise.all([
      SiteSettings.findOne({ key: 'global' }).lean(),
      fetchPublicCategories(),
      Banner.find({ isActive: true }).sort({ displayOrder: 1, createdAt: -1 }).lean(),
      Offer.find({ isActive: true })
        .populate('applicableCategories', 'name slug')
        .sort({ createdAt: -1 })
        .lean(),
    ]);

    const settings = settingsDoc || (await SiteSettings.create({ key: 'global' })).toObject();
    const payload = { settings, categories, banners, offers };
    cache.set('storefront:bootstrap', payload, STOREFRONT_TTL_MS);
    cache.set('settings:global', settings, STOREFRONT_TTL_MS);
    res.set('Cache-Control', 'no-cache');
    res.json(payload);
  } catch (err) {
    next(err);
  }
};

exports.getSiteSettings = async (req, res, next) => {
  try {
    const cached = cache.get('settings:global');
    if (cached) {
      res.set('Cache-Control', 'no-cache');
      return res.json({ settings: cached });
    }
    let settings = await SiteSettings.findOne({ key: 'global' }).lean();
    if (!settings) {
      settings = (await SiteSettings.create({ key: 'global' })).toObject();
    }
    cache.set('settings:global', settings, STOREFRONT_TTL_MS);
    res.set('Cache-Control', 'no-cache');
    res.json({ settings });
  } catch (err) {
    next(err);
  }
};

const ALLOWED_SETTINGS_KEYS = [
  'storeName',
  'tagline',
  'announcementEnabled',
  'announcementText',
  'marqueeItems',
  'trustBadges',
  'homepageSections',
  'shippingConfig',
  'paymentConfig',
  'exchangePolicy',
  'contactInfo',
  'seoDefaults',
  'pages',
  'sizeGuides',
  'chatbotConfig',
];

const NESTED_SETTINGS_KEYS = new Set([
  'homepageSections',
  'shippingConfig',
  'paymentConfig',
  'exchangePolicy',
  'contactInfo',
  'seoDefaults',
  'pages',
  'sizeGuides',
  'chatbotConfig',
]);

exports.updateSiteSettings = async (req, res, next) => {
  try {
    let existing = await SiteSettings.findOne({ key: 'global' }).lean();
    if (!existing) {
      existing = (await SiteSettings.create({ key: 'global' })).toObject();
    }

    const updateSet = {};
    for (const field of ALLOWED_SETTINGS_KEYS) {
      if (req.body[field] === undefined) continue;
      if (NESTED_SETTINGS_KEYS.has(field) && req.body[field] && typeof req.body[field] === 'object') {
        const incoming = { ...req.body[field] };
        delete incoming._id;
        if (field === 'shippingConfig') {
          const merged = { ...(existing[field] || {}), ...incoming };
          const threshold = Number(merged.freeShippingThreshold);
          const fee = Number(merged.standardShippingFee);
          const tax = Number(merged.taxRatePercent);
          incoming.freeShippingThreshold = Number.isFinite(threshold) && threshold >= 0 ? threshold : 1999;
          incoming.standardShippingFee = Number.isFinite(fee) && fee >= 0 ? fee : 99;
          incoming.taxRatePercent = Number.isFinite(tax) && tax >= 0 ? tax : 0;
        }
        // Use dot-notation so concurrent updates to sibling sub-fields (e.g. homepageSections toggles) never clobber one another
        for (const [subKey, subVal] of Object.entries(incoming)) {
          if (subVal !== undefined) {
            updateSet[`${field}.${subKey}`] = subVal;
          }
        }
      } else if (field === 'trustBadges' && Array.isArray(req.body[field])) {
        const allowedIcons = new Set([
          'truck',
          'shield',
          'refresh',
          'zap',
          'award',
          'headphones',
          'package',
          'sparkles',
        ]);
        updateSet.trustBadges = req.body[field]
          .filter((item) => item && typeof item === 'object')
          .map((item) => ({
            icon: allowedIcons.has(String(item.icon || '').toLowerCase())
              ? String(item.icon).toLowerCase()
              : 'truck',
            title: String(item.title || '').trim(),
            desc: String(item.desc || '').trim(),
          }))
          .filter((item) => item.title || item.desc)
          .slice(0, 6);
      } else {
        updateSet[field] = req.body[field];
      }
    }

    const settings = await SiteSettings.findOneAndUpdate(
      { key: 'global' },
      { $set: updateSet },
      { returnDocument: 'after', upsert: true, runValidators: true, setDefaultsOnInsert: true }
    );

    cache.del('settings:global');
    cache.del('storefront:bootstrap');
    googleSheets.queueSync(['homepage', 'chatbot']);
    res.json({ settings });
  } catch (err) {
    next(err);
  }
};

const IST_OFFSET_MS = 330 * 60 * 1000;

function getISTParts(date = new Date()) {
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  return {
    year: ist.getUTCFullYear(),
    month: ist.getUTCMonth(),
    day: ist.getUTCDate(),
    dow: ist.getUTCDay(),
  };
}

function istStartToUTC(year, month, day) {
  return new Date(Date.UTC(year, month, day) - IST_OFFSET_MS);
}

function formatISTDateKey(utcDate) {
  const { year, month, day } = getISTParts(utcDate);
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function getISOWeekKeyIST(utcDate) {
  const ist = new Date(utcDate.getTime() + IST_OFFSET_MS);
  const target = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()));
  const dayNum = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((target - yearStart) / 86400000 + 1) / 7);
  return `${target.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

exports.getDashboardAnalytics = async (req, res, next) => {
  try {
    const now = new Date();
    const istNow = getISTParts(now);

    const dailySince = istStartToUTC(istNow.year, istNow.month, istNow.day - 13);
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    const daysSinceMonday = (istNow.dow + 6) % 7;
    const weeklySince = istStartToUTC(istNow.year, istNow.month, istNow.day - daysSinceMonday - 49);

    const monthlySince = istStartToUTC(istNow.year, istNow.month - 5, 1);

    const [
      salesAgg,
      totalOrders,
      pendingOrders,
      exchangeRequestOrders,
      completedOrders,
      registeredCustomerUsers,
      recentSignups,
      recentReviews,
      unapprovedReviewsCount,
      orderBuyerAgg,
      totalProducts,
      lowStockCount,
      outOfStockCount,
      newEnquiries,
      recentOrders,
      bestSellingProducts,
      lowStockProducts,
      dailyAgg,
      weeklyAgg,
      monthlyAgg,
      statusBreakdown,
      topCategories,
    ] = await Promise.all([
      Order.aggregate([
        { $match: { orderStatus: { $nin: ['cancelled', 'returned'] } } },
        {
          $group: {
            _id: null,
            totalSales: { $sum: '$totalAmount' },
            avgOrderValue: { $avg: '$totalAmount' },
          },
        },
      ]),
      Order.countDocuments(),
      Order.countDocuments({
        orderStatus: {
          $in: [
            'placed',
            'confirmed',
            'packed',
            'shipped',
            'out_for_delivery',
            'exchange_requested',
            'return_requested',
          ],
        },
      }),
      Order.find({
        orderStatus: { $in: ['exchange_requested', 'return_requested'] },
      })
        .sort({ updatedAt: -1 })
        .limit(10)
        .select('_id orderNumber customerName exchangeReason returnReason orderStatus updatedAt')
        .lean(),
      Order.countDocuments({ orderStatus: { $in: ['delivered', 'exchanged'] } }),
      User.find({ role: 'customer' }).select('email createdAt').lean(),
      User.find({ role: 'customer', createdAt: { $gte: sevenDaysAgo } })
        .sort({ createdAt: -1 })
        .select('name email createdAt')
        .lean(),
      Review.find({ $or: [{ isApproved: false }, { createdAt: { $gte: sevenDaysAgo } }] })
        .sort({ createdAt: -1 })
        .limit(8)
        .select('userName rating product title comment isApproved adminReply createdAt')
        .populate('product', 'name')
        .lean(),
      Review.countDocuments({ isApproved: false }),
      Order.aggregate([
        { $match: { customerEmail: { $nin: [null, ''] } } },
        {
          $group: {
            _id: { $toLower: '$customerEmail' },
            firstOrderAt: { $min: '$createdAt' },
          },
        },
      ]),
      Product.countDocuments(),
      Product.countDocuments({ totalStock: { $gt: 0, $lte: 15 } }),
      Product.countDocuments({ totalStock: { $lte: 0 } }),
      Enquiry.find({ status: 'new' })
        .sort({ createdAt: -1 })
        .limit(8)
        .select('name subject message source createdAt')
        .lean(),
      Order.find()
        .sort({ createdAt: -1 })
        .limit(8)
        .select('orderNumber customerName totalAmount paymentMethod paymentStatus orderStatus createdAt')
        .lean(),
      Product.find({ isActive: true })
        .sort({ soldCount: -1 })
        .limit(6)
        .select('name price discountPrice totalStock soldCount images category')
        .populate('category', 'name')
        .lean(),
      Product.find({ totalStock: { $lte: 15 } })
        .sort({ totalStock: 1 })
        .limit(8)
        .select('name sku totalStock category')
        .populate('category', 'name')
        .lean(),
      Order.aggregate([
        {
          $match: {
            createdAt: { $gte: dailySince },
            orderStatus: { $nin: ['cancelled', 'returned'] },
          },
        },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: '+05:30' } },
            revenue: { $sum: '$totalAmount' },
            orders: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      Order.aggregate([
        {
          $match: {
            createdAt: { $gte: weeklySince },
            orderStatus: { $nin: ['cancelled', 'returned'] },
          },
        },
        {
          $group: {
            _id: { $dateToString: { format: '%G-W%V', date: '$createdAt', timezone: '+05:30' } },
            revenue: { $sum: '$totalAmount' },
            orders: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      Order.aggregate([
        {
          $match: {
            createdAt: { $gte: monthlySince },
            orderStatus: { $nin: ['cancelled', 'returned'] },
          },
        },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m', date: '$createdAt', timezone: '+05:30' } },
            revenue: { $sum: '$totalAmount' },
            orders: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      Order.aggregate([
        { $group: { _id: '$orderStatus', count: { $sum: 1 }, amount: { $sum: '$totalAmount' } } },
        { $sort: { count: -1 } },
      ]),
      Order.aggregate([
        { $match: { orderStatus: { $nin: ['cancelled', 'returned'] } } },
        { $unwind: '$items' },
        {
          $lookup: {
            from: 'products',
            localField: 'items.product',
            foreignField: '_id',
            as: 'prod',
          },
        },
        { $unwind: { path: '$prod', preserveNullAndEmptyArrays: true } },
        {
          $lookup: {
            from: 'categories',
            localField: 'prod.category',
            foreignField: '_id',
            as: 'cat',
          },
        },
        { $unwind: { path: '$cat', preserveNullAndEmptyArrays: true } },
        {
          $group: {
            _id: { $ifNull: ['$cat.name', 'Uncategorized'] },
            revenue: { $sum: { $multiply: ['$items.price', '$items.quantity'] } },
            units: { $sum: '$items.quantity' },
          },
        },
        { $sort: { revenue: -1 } },
        { $limit: 5 },
      ]),
    ]);

    // 14-Day IST series
    const dailyMap = new Map(dailyAgg.map((x) => [x._id, x]));
    const dailySeries = [];
    for (let i = 0; i < 14; i++) {
      const d = istStartToUTC(istNow.year, istNow.month, istNow.day - 13 + i);
      const key = formatISTDateKey(d);
      const found = dailyMap.get(key);
      dailySeries.push({
        key,
        label: d.toLocaleDateString('en-IN', {
          timeZone: 'Asia/Kolkata',
          day: '2-digit',
          month: 'short',
        }),
        revenue: found ? found.revenue : 0,
        orders: found ? found.orders : 0,
      });
    }

    // Full 8-Week IST series
    const weeklyMap = new Map(weeklyAgg.map((w) => [w._id, w]));
    const weeklySeries = [];
    for (let w = 0; w < 8; w++) {
      const weekStart = istStartToUTC(
        istNow.year,
        istNow.month,
        istNow.day - daysSinceMonday - 49 + w * 7
      );
      const key = getISOWeekKeyIST(weekStart);
      const found = weeklyMap.get(key);
      weeklySeries.push({
        key,
        label: weekStart.toLocaleDateString('en-IN', {
          timeZone: 'Asia/Kolkata',
          day: '2-digit',
          month: 'short',
        }),
        revenue: found ? found.revenue : 0,
        orders: found ? found.orders : 0,
      });
    }

    // Merge registered customers & order buyers for consistent KPI + growth chart
    const customerSeen = new Map();
    for (const u of registeredCustomerUsers) {
      const key = String(u.email || '').trim().toLowerCase();
      if (!key) continue;
      customerSeen.set(key, u.createdAt || new Date());
    }
    for (const o of orderBuyerAgg) {
      const key = String(o._id || '').trim().toLowerCase();
      if (!key) continue;
      if (!customerSeen.has(key)) {
        customerSeen.set(key, o.firstOrderAt || new Date());
      } else if (o.firstOrderAt && o.firstOrderAt < customerSeen.get(key)) {
        customerSeen.set(key, o.firstOrderAt);
      }
    }
    const totalCustomers = customerSeen.size;
    const custMap = new Map();
    for (const joinedAt of customerSeen.values()) {
      const p = getISTParts(new Date(joinedAt));
      const mKey = `${p.year}-${String(p.month + 1).padStart(2, '0')}`;
      custMap.set(mKey, (custMap.get(mKey) || 0) + 1);
    }

    // 6-Month IST series & Customer growth
    const monthlyMap = new Map(monthlyAgg.map((x) => [x._id, x]));
    const monthlySeries = [];
    const customerGrowth = [];
    for (let m = 5; m >= 0; m--) {
      const d = istStartToUTC(istNow.year, istNow.month - m, 1);
      const parts = getISTParts(d);
      const key = `${parts.year}-${String(parts.month + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('en-IN', {
        timeZone: 'Asia/Kolkata',
        month: 'short',
        year: '2-digit',
      });
      const foundRev = monthlyMap.get(key);
      const foundCust = custMap.get(key) || 0;
      monthlySeries.push({
        key,
        label,
        revenue: foundRev ? foundRev.revenue : 0,
        orders: foundRev ? foundRev.orders : 0,
      });
      customerGrowth.push({
        key,
        label,
        customers: foundCust,
      });
    }

    // Real DB-derived Admin Notifications across all sections
    const notifications = [];
    for (const exOrd of exchangeRequestOrders) {
      const reqType = exOrd.orderStatus === 'return_requested' ? 'Return' : 'Exchange';
      const reason = exOrd.exchangeReason || exOrd.returnReason || 'Size exchange request';
      const ts = exOrd.updatedAt ? new Date(exOrd.updatedAt).getTime() : '';
      notifications.push({
        id: `exchange-${exOrd._id}-${ts}`,
        title: `${reqType} Request: ${exOrd.orderNumber}`,
        detail: `${exOrd.customerName} — ${reason}`,
        link: `/admin/orders?status=${encodeURIComponent(exOrd.orderStatus)}&order=${encodeURIComponent(exOrd.orderNumber)}`,
        type: 'exchange',
      });
    }
    for (const enq of newEnquiries.slice(0, 6)) {
      const sourceLabel = enq.source === 'chatbot' ? 'Chatbot' : 'Contact';
      const snippet = String(enq.message || '').trim().slice(0, 70);
      notifications.push({
        id: `enquiry-${enq._id}`,
        title: `Enquiry: ${enq.subject || 'Customer Message'}`,
        detail: `${enq.name} (${sourceLabel})${snippet ? ` — ${snippet}` : ''}`,
        link: '/admin/enquiries',
        type: 'enquiry',
      });
    }
    const actionableReviews = recentReviews.filter(
      (rev) => !rev.isApproved || !String(rev.adminReply || '').trim()
    );
    if (actionableReviews.length > 0) {
      for (const rev of actionableReviews.slice(0, 5)) {
        const snippet = String(rev.title || rev.comment || '').trim().slice(0, 65);
        notifications.push({
          id: `review-${rev._id}`,
          title: `${!rev.isApproved ? 'Approve Review' : 'New Review'}: ${rev.product?.name || 'Product'} (${rev.rating}★)`,
          detail: `${rev.userName}${snippet ? ` — ${snippet}` : ''}`,
          link: '/admin/reviews',
          type: 'review',
        });
      }
    } else if (unapprovedReviewsCount > 0) {
      notifications.push({
        id: `reviews-unapproved-${unapprovedReviewsCount}`,
        title: `${unapprovedReviewsCount} Review(s) Awaiting Approval`,
        detail: 'Moderate and reply to customer reviews.',
        link: '/admin/reviews',
        type: 'review',
      });
    }
    if (pendingOrders > 0) {
      const latestPendingOrd = recentOrders.find((o) =>
        ['placed', 'confirmed', 'packed', 'shipped', 'out_for_delivery'].includes(o.orderStatus)
      );
      notifications.push({
        id: `pending-orders-${latestPendingOrd?._id || pendingOrders}`,
        title: `${pendingOrders} Active Order(s) Pending Fulfillment`,
        detail: latestPendingOrd
          ? `Latest: ${latestPendingOrd.orderNumber} (${latestPendingOrd.customerName}).`
          : 'Review and update shipment status or tracking details.',
        link: '/admin/orders',
        type: 'order',
      });
    }
    if (recentSignups.length > 0) {
      const latest = recentSignups[0];
      notifications.push({
        id: `new-customers-${latest._id}`,
        title: `${recentSignups.length} New Customer Sign-Up${recentSignups.length === 1 ? '' : 's'}`,
        detail: `Latest: ${latest.name || latest.email} (last 7 days).`,
        link: '/admin/customers',
        type: 'customer',
      });
    }
    if (outOfStockCount > 0) {
      notifications.push({
        id: `out-of-stock-${outOfStockCount}`,
        title: `${outOfStockCount} Product(s) Out of Stock`,
        detail: 'Restock sold-out products in Inventory.',
        link: '/admin/inventory',
        type: 'stock',
      });
    }
    if (lowStockCount > 0) {
      notifications.push({
        id: `low-stock-${lowStockCount}`,
        title: `${lowStockCount} Product(s) Running Low on Stock`,
        detail: 'Restock variants to avoid missed sales.',
        link: '/admin/inventory',
        type: 'inventory',
      });
    }

    res.json({
      kpis: {
        totalSales: salesAgg[0]?.totalSales || 0,
        avgOrderValue: Math.round(salesAgg[0]?.avgOrderValue || 0),
        totalOrders,
        pendingOrders,
        exchangeRequestsCount: exchangeRequestOrders.length,
        completedOrders,
        totalCustomers,
        totalProducts,
        lowStockCount: lowStockCount + outOfStockCount,
      },
      salesAnalytics: {
        daily: dailySeries,
        weekly: weeklySeries,
        monthly: monthlySeries,
      },
      revenueSeries: dailySeries,
      statusBreakdown,
      topCategories,
      customerGrowth,
      recentOrders,
      bestSellingProducts,
      lowStockProducts,
      notifications,
    });
  } catch (err) {
    next(err);
  }
};

exports.getReportsAnalytics = async (req, res, next) => {
  try {
    const [statusBreakdown, paymentBreakdown, categoryRevenue, topCustomers, allOrders] = await Promise.all([
      Order.aggregate([{ $group: { _id: '$orderStatus', count: { $sum: 1 }, amount: { $sum: '$totalAmount' } } }]),
      Order.aggregate([
        { $match: { orderStatus: { $nin: ['cancelled', 'returned'] } } },
        { $group: { _id: '$paymentMethod', count: { $sum: 1 }, amount: { $sum: '$totalAmount' } } },
      ]),
      Order.aggregate([
        { $match: { orderStatus: { $nin: ['cancelled', 'returned'] } } },
        { $unwind: '$items' },
        {
          $lookup: {
            from: 'products',
            localField: 'items.product',
            foreignField: '_id',
            as: 'prod',
          },
        },
        { $unwind: { path: '$prod', preserveNullAndEmptyArrays: true } },
        {
          $lookup: {
            from: 'categories',
            localField: 'prod.category',
            foreignField: '_id',
            as: 'cat',
          },
        },
        { $unwind: { path: '$cat', preserveNullAndEmptyArrays: true } },
        {
          $group: {
            _id: { $ifNull: ['$cat.name', 'Uncategorized'] },
            revenue: { $sum: { $multiply: ['$items.price', '$items.quantity'] } },
            units: { $sum: '$items.quantity' },
          },
        },
        { $sort: { revenue: -1 } },
      ]),
      Order.aggregate([
        { $match: { orderStatus: { $nin: ['cancelled', 'returned'] } } },
        {
          $group: {
            _id: '$customerEmail',
            name: { $first: '$customerName' },
            orders: { $sum: 1 },
            spent: { $sum: '$totalAmount' },
          },
        },
        { $sort: { spent: -1 } },
        { $limit: 10 },
      ]),
      Order.find()
        .sort({ createdAt: -1 })
        .limit(200)
        .select('orderNumber createdAt customerName customerEmail paymentMethod paymentStatus orderStatus totalAmount')
        .lean(),
    ]);

    res.json({
      statusBreakdown,
      paymentBreakdown,
      categoryRevenue,
      topCustomers,
      allOrders,
    });
  } catch (err) {
    next(err);
  }
};

exports.getCustomersAdmin = async (req, res, next) => {
  try {
    const search = String(req.query.search || '').trim();
    const [registeredCustomers, allOrders] = await Promise.all([
      User.find({ role: 'customer' }).select('-password').sort({ createdAt: -1 }).lean(),
      Order.find()
        .sort({ createdAt: -1 })
        .select('user customerName customerEmail customerPhone shippingAddress totalAmount createdAt')
        .lean(),
    ]);

    const formatAddress = (addr) => {
      if (!addr) return '';
      const street = [addr.line1, addr.line2].filter(Boolean).join(', ');
      const region = [addr.city, addr.state].filter(Boolean).join(', ');
      const pin = addr.pincode ? ` - ${addr.pincode}` : '';
      return `${street}${street && region ? ', ' : ''}${region}${pin}`.trim();
    };

    const statsByUserId = new Map();
    const statsByEmail = new Map();

    for (const ord of allOrders) {
      const amount = Number(ord.totalAmount) || 0;
      const ordAddr = ord.shippingAddress?.line1 ? ord.shippingAddress : null;
      if (ord.user) {
        const uid = String(ord.user);
        const prev = statsByUserId.get(uid) || { orderCount: 0, totalSpent: 0, shippingAddress: null };
        prev.orderCount += 1;
        prev.totalSpent += amount;
        if (!prev.shippingAddress && ordAddr) prev.shippingAddress = ordAddr;
        statsByUserId.set(uid, prev);
      }

      const emailKey = String(ord.customerEmail || '').trim().toLowerCase();
      if (emailKey) {
        const prev = statsByEmail.get(emailKey) || {
          email: ord.customerEmail,
          name: ord.shippingAddress?.fullName || ord.customerName || '',
          phone: ord.customerPhone || ord.shippingAddress?.phone || '',
          shippingAddress: ordAddr,
          orderCount: 0,
          totalSpent: 0,
          firstOrderAt: ord.createdAt,
          lastOrderAt: ord.createdAt,
        };
        prev.orderCount += 1;
        prev.totalSpent += amount;
        if (!prev.shippingAddress && ordAddr) prev.shippingAddress = ordAddr;
        if (ord.createdAt && (!prev.firstOrderAt || ord.createdAt < prev.firstOrderAt)) {
          prev.firstOrderAt = ord.createdAt;
        }
        statsByEmail.set(emailKey, prev);
      }
    }

    const seenEmails = new Set();
    const combined = registeredCustomers.map((c) => {
      const emailKey = String(c.email || '').trim().toLowerCase();
      if (emailKey) seenEmails.add(emailKey);
      const userStat = statsByUserId.get(String(c._id));
      const emailStat = emailKey ? statsByEmail.get(emailKey) : null;
      const orderCount = Math.max(userStat?.orderCount || 0, emailStat?.orderCount || 0);
      const totalSpent = Math.max(userStat?.totalSpent || 0, emailStat?.totalSpent || 0);
      const savedAddrs = Array.isArray(c.addresses) ? c.addresses : [];
      const fallbackOrderAddr = userStat?.shippingAddress || emailStat?.shippingAddress || null;
      const primaryAddr =
        savedAddrs.find((a) => a.isDefault) || savedAddrs[0] || fallbackOrderAddr;
      return {
        ...c,
        addresses: savedAddrs.length > 0 ? savedAddrs : primaryAddr ? [primaryAddr] : [],
        primaryAddress: primaryAddr || null,
        formattedAddress: formatAddress(primaryAddr),
        isGuest: false,
        orderCount,
        totalSpent,
      };
    });

    for (const [emailKey, row] of statsByEmail.entries()) {
      if (seenEmails.has(emailKey)) continue;
      combined.push({
        _id: `guest:${emailKey}`,
        name: row.name || emailKey,
        email: row.email || emailKey,
        phone: row.phone || '',
        addresses: row.shippingAddress ? [row.shippingAddress] : [],
        primaryAddress: row.shippingAddress || null,
        formattedAddress: formatAddress(row.shippingAddress),
        isActive: true,
        isGuest: true,
        orderCount: row.orderCount,
        totalSpent: row.totalSpent,
        createdAt: row.firstOrderAt || new Date(),
      });
    }

    const filtered = search
      ? combined.filter((c) => {
          const q = search.toLowerCase();
          return (
            String(c.name || '').toLowerCase().includes(q) ||
            String(c.email || '').toLowerCase().includes(q) ||
            String(c.phone || '').toLowerCase().includes(q) ||
            String(c.formattedAddress || '').toLowerCase().includes(q)
          );
        })
      : combined;

    filtered.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

    res.json({ customers: filtered });
  } catch (err) {
    next(err);
  }
};

exports.getCustomerDetailAdmin = async (req, res, next) => {
  try {
    const rawId = decodeURIComponent(String(req.params.id || ''));
    if (rawId.startsWith('guest:')) {
      const email = rawId.slice('guest:'.length).trim().toLowerCase();
      if (!email) return res.status(404).json({ message: 'Customer not found' });
      const escaped = email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const orders = await Order.find({
        customerEmail: new RegExp(`^${escaped}$`, 'i'),
      })
        .sort({ createdAt: -1 })
        .lean();
      if (orders.length === 0) return res.status(404).json({ message: 'Customer not found' });
      const latest = orders[0];
      return res.json({
        customer: {
          _id: rawId,
          name: latest.shippingAddress?.fullName || latest.customerName || email,
          email: latest.customerEmail || email,
          phone: latest.customerPhone || latest.shippingAddress?.phone || '',
          isActive: true,
          isGuest: true,
          addresses: latest.shippingAddress ? [latest.shippingAddress] : [],
        },
        orders,
      });
    }

    const customer = await User.findById(rawId).select('-password');
    if (!customer) return res.status(404).json({ message: 'Customer not found' });
    const escapedEmail = String(customer.email || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const orders = await Order.find({
      $or: [
        { user: customer._id },
        ...(escapedEmail ? [{ customerEmail: new RegExp(`^${escapedEmail}$`, 'i') }] : []),
      ],
    }).sort({ createdAt: -1 });
    res.json({ customer, orders });
  } catch (err) {
    next(err);
  }
};

exports.toggleCustomerStatusAdmin = async (req, res, next) => {
  try {
    const customer = await User.findById(req.params.id);
    if (!customer) return res.status(404).json({ message: 'Customer not found' });
    customer.isActive = !customer.isActive;
    await customer.save();
    invalidateUserCache(customer._id);
    googleSheets.queueSync(['customers']);
    res.json({ customer });
  } catch (err) {
    next(err);
  }
};

exports.getGoogleSheetsStatus = async (req, res, next) => {
  try {
    const verifyRemote = req.query.verify === 'true';
    const status = await googleSheets.getIntegrationStatus({ verifyRemote });
    res.json(status);
  } catch (err) {
    next(err);
  }
};

exports.syncGoogleSheetsNow = async (req, res, next) => {
  try {
    const syncResult = await googleSheets.syncAllNow();
    const status = await googleSheets.getIntegrationStatus({ verifyRemote: false });
    res.json({ syncResult, ...status });
  } catch (err) {
    next(err);
  }
};
