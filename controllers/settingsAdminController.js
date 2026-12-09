const SiteSettings = require('../models/SiteSettings');
const Order = require('../models/Order');
const User = require('../models/User');
const Product = require('../models/Product');
const Enquiry = require('../models/Enquiry');

exports.getSiteSettings = async (req, res, next) => {
  try {
    let settings = await SiteSettings.findOne({ key: 'global' });
    if (!settings) {
      settings = await SiteSettings.create({ key: 'global' });
    }
    res.json({ settings });
  } catch (err) {
    next(err);
  }
};

exports.updateSiteSettings = async (req, res, next) => {
  try {
    let settings = await SiteSettings.findOne({ key: 'global' });
    if (!settings) {
      settings = new SiteSettings({ key: 'global' });
    }
    Object.assign(settings, req.body);
    await settings.save();
    res.json({ settings });
  } catch (err) {
    next(err);
  }
};

exports.getDashboardAnalytics = async (req, res, next) => {
  try {
    const now = new Date();
    const dailySince = new Date(now);
    dailySince.setDate(now.getDate() - 13);
    dailySince.setHours(0, 0, 0, 0);

    const weeklySince = new Date(now);
    weeklySince.setDate(now.getDate() - 55);
    weeklySince.setHours(0, 0, 0, 0);

    const monthlySince = new Date(now.getFullYear(), now.getMonth() - 5, 1);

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
      Order.find().sort({ createdAt: -1 }).limit(8),
      Product.find({ isActive: true }).sort({ soldCount: -1 }).limit(6).populate('category', 'name'),
      Product.find({ totalStock: { $lte: 15 } }).sort({ totalStock: 1 }).limit(8).populate('category', 'name'),
      Order.aggregate([
        {
          $match: {
            createdAt: { $gte: dailySince },
            orderStatus: { $nin: ['cancelled', 'returned'] },
          },
        },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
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
            _id: { $dateToString: { format: '%Y-W%V', date: '$createdAt' } },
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
            _id: { $dateToString: { format: '%Y-%m', date: '$createdAt' } },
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
            _id: { $dateToString: { format: '%Y-%m', date: '$createdAt' } },
            count: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]),
    ]);

    // 14-Day series
    const dailySeries = [];
    for (let i = 0; i < 14; i++) {
      const d = new Date(dailySince);
      d.setDate(dailySince.getDate() + i);
      const key = d.toISOString().slice(0, 10);
      const found = dailyAgg.find((x) => x._id === key);
      dailySeries.push({
        key,
        label: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
        revenue: found ? found.revenue : 0,
        orders: found ? found.orders : 0,
      });
    }

    // 8-Week series
    const weeklySeries = weeklyAgg.map((w) => ({
      key: w._id,
      label: w._id,
      revenue: w.revenue,
      orders: w.orders,
    }));

    // 6-Month series & Customer growth
    const monthlySeries = [];
    const customerGrowth = [];
    for (let m = 5; m >= 0; m--) {
      const d = new Date(now.getFullYear(), now.getMonth() - m, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
      const foundRev = monthlyAgg.find((x) => x._id === key);
      const foundCust = customerGrowthAgg.find((x) => x._id === key);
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
      Order.find().sort({ createdAt: -1 }).limit(200),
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
    res.json({ customer });
  } catch (err) {
    next(err);
  }
};
