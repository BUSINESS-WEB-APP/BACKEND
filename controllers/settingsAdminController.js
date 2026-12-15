const SiteSettings = require('../models/SiteSettings');
const Category = require('../models/Category');
const Banner = require('../models/Banner');
const Offer = require('../models/Offer');
const Order = require('../models/Order');
const User = require('../models/User');
const Product = require('../models/Product');
const Enquiry = require('../models/Enquiry');
const cache = require('../utils/cache');
const { invalidateUserCache } = require('../middleware/auth');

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
        : ['men', 'women', 'unisex'],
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
  'homepageSections',
  'shippingConfig',
  'paymentConfig',
  'exchangePolicy',
  'contactInfo',
  'seoDefaults',
  'pages',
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

    const daysSinceMonday = (istNow.dow + 6) % 7;
    const weeklySince = istStartToUTC(istNow.year, istNow.month, istNow.day - daysSinceMonday - 49);

    const monthlySince = istStartToUTC(istNow.year, istNow.month - 5, 1);

    const [
      salesAgg,
      totalOrders,
      pendingOrders,
      completedOrders,
      totalCustomers,
      totalProducts,
      lowStockCount,
      newEnquiriesCount,
      recentOrders,
      bestSellingProducts,
      lowStockProducts,
      dailyAgg,
      weeklyAgg,
      monthlyAgg,
      statusBreakdown,
      topCategories,
      customerGrowthAgg,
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
      Order.countDocuments({ orderStatus: { $in: ['delivered', 'exchanged'] } }),
      User.countDocuments({ role: 'customer' }),
      Product.countDocuments(),
      Product.countDocuments({ totalStock: { $lte: 15 } }),
      Enquiry.countDocuments({ status: 'new' }),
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
      User.aggregate([
        { $match: { role: 'customer', createdAt: { $gte: monthlySince } } },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m', date: '$createdAt', timezone: '+05:30' } },
            count: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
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

    // 6-Month IST series & Customer growth
    const monthlyMap = new Map(monthlyAgg.map((x) => [x._id, x]));
    const custMap = new Map(customerGrowthAgg.map((x) => [x._id, x]));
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
      const foundCust = custMap.get(key);
      monthlySeries.push({
        key,
        label,
        revenue: foundRev ? foundRev.revenue : 0,
        orders: foundRev ? foundRev.orders : 0,
      });
      customerGrowth.push({
        key,
        label,
        customers: foundCust ? foundCust.count : 0,
      });
    }

    // Real DB-derived Admin Notifications
    const notifications = [];
    if (pendingOrders > 0) {
      notifications.push({
        id: 'pending-orders',
        title: `${pendingOrders} Active Order(s) Pending Fulfillment`,
        detail: 'Review and update shipment status or tracking details.',
        link: '/admin/orders',
        type: 'order',
      });
    }
    if (lowStockCount > 0) {
      notifications.push({
        id: 'low-stock',
        title: `${lowStockCount} Product(s) Running Low on Stock`,
        detail: 'Restock variants to avoid missed sales.',
        link: '/admin/inventory',
        type: 'inventory',
      });
    }
    if (newEnquiriesCount > 0) {
      notifications.push({
        id: 'new-enquiries',
        title: `${newEnquiriesCount} Unread Contact Enquir${newEnquiriesCount === 1 ? 'y' : 'ies'}`,
        detail: 'Respond to customer messages in Enquiries.',
        link: '/admin/enquiries',
        type: 'enquiry',
      });
    }

    res.json({
      kpis: {
        totalSales: salesAgg[0]?.totalSales || 0,
        avgOrderValue: Math.round(salesAgg[0]?.avgOrderValue || 0),
        totalOrders,
        pendingOrders,
        completedOrders,
        totalCustomers,
        totalProducts,
        lowStockCount,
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
    const { search } = req.query;
    const filter = { role: 'customer' };
    if (search && search.trim()) {
      const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const rx = new RegExp(escaped, 'i');
      filter.$or = [{ name: rx }, { email: rx }, { phone: rx }];
    }

    const customers = await User.find(filter).sort({ createdAt: -1 }).lean();
    const orderStats = await Order.aggregate([
      { $match: { user: { $ne: null } } },
      {
        $group: {
          _id: '$user',
          orderCount: { $sum: 1 },
          totalSpent: { $sum: '$totalAmount' },
        },
      },
    ]);

    const statsMap = new Map(orderStats.map((s) => [String(s._id), s]));
    const enriched = customers.map((c) => ({
      ...c,
      orderCount: statsMap.get(String(c._id))?.orderCount || 0,
      totalSpent: statsMap.get(String(c._id))?.totalSpent || 0,
    }));

    res.json({ customers: enriched });
  } catch (err) {
    next(err);
  }
};

exports.getCustomerDetailAdmin = async (req, res, next) => {
  try {
    const customer = await User.findById(req.params.id);
    if (!customer) return res.status(404).json({ message: 'Customer not found' });
    const orders = await Order.find({
      $or: [{ user: customer._id }, { customerEmail: customer.email }],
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
    res.json({ customer });
  } catch (err) {
    next(err);
  }
};
