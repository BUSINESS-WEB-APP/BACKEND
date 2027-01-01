const crypto = require('crypto');
const Razorpay = require('razorpay');
const Order = require('../models/Order');
const Product = require('../models/Product');
const Coupon = require('../models/Coupon');
const User = require('../models/User');
const SiteSettings = require('../models/SiteSettings');
const { generateOrderNumber } = require('../utils/helpers');
const cache = require('../utils/cache');
const { invalidateUserCache } = require('../middleware/auth');
const googleSheets = require('../services/googleSheetsService');
const { ensureInvoiceForOrder, syncInvoiceWithOrderLifecycle } = require('../services/invoiceService');

const isDemoRazorpay = () => {
  const key = process.env.RAZORPAY_KEY_ID || '';
  return !key || key.startsWith('rzp_test_demo_');
};

const getRazorpayInstance = () => {
  return new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET,
  });
};

// Validates cart items against live DB prices & variant stock
async function computeOrderSummary(items, couponCode) {
  if (!Array.isArray(items) || items.length === 0) {
    throw Object.assign(new Error('Cart is empty'), { statusCode: 400 });
  }

  let subtotal = 0;
  const resolvedItems = [];

  for (const item of items) {
    const product = await Product.findById(item.productId || item.product).populate('category', 'name status isActive');
    if (!product || !product.isActive) {
      throw Object.assign(new Error(`Product "${item.name || 'Item'}" is no longer available`), { statusCode: 400 });
    }
    if (product.category?.status === 'coming_soon') {
      throw Object.assign(
        new Error(`"${product.name}" is part of a Coming Soon drop and cannot be purchased yet.`),
        { statusCode: 400 }
      );
    }
    if (product.category && (!product.category.isActive || product.category.status === 'hidden')) {
      throw Object.assign(new Error(`"${product.name}" is currently unavailable`), { statusCode: 400 });
    }

    const variant = product.variants.find(
      (v) => v.size === item.size && v.color.toLowerCase() === String(item.color).toLowerCase()
    );
    if (!variant) {
      throw Object.assign(
        new Error(`Variant ${item.size} / ${item.color} for "${product.name}" not found`),
        { statusCode: 400 }
      );
    }

    const qty = Math.max(1, Number(item.quantity) || 1);
    if (variant.stock < qty) {
      throw Object.assign(
        new Error(`Insufficient stock for "${product.name}" (${variant.size}/${variant.color}). Available: ${variant.stock}`),
        { statusCode: 400 }
      );
    }

    const unitPrice =
      variant.priceOverride && variant.priceOverride > 0
        ? variant.priceOverride
        : product.discountPrice && product.discountPrice > 0
        ? product.discountPrice
        : product.price;

    subtotal += unitPrice * qty;
    resolvedItems.push({
      product: product._id,
      name: product.name,
      slug: product.slug,
      image: product.images?.[0]?.url || '',
      size: variant.size,
      color: variant.color,
      sku: variant.sku,
      price: unitPrice,
      quantity: qty,
    });
  }

  // Coupon calculation
  let discountAmount = 0;
  let appliedCoupon = '';
  if (couponCode && couponCode.trim()) {
    const coupon = await Coupon.findOne({ code: couponCode.trim().toUpperCase(), isActive: true });
    if (!coupon) {
      throw Object.assign(new Error('Invalid or inactive coupon code'), { statusCode: 400 });
    }
    const now = new Date();
    if (coupon.expiresAt && now > coupon.expiresAt) {
      throw Object.assign(new Error('Coupon has expired'), { statusCode: 400 });
    }
    if (coupon.usageLimit && coupon.usedCount >= coupon.usageLimit) {
      throw Object.assign(new Error('Coupon usage limit reached'), { statusCode: 400 });
    }
    if (subtotal < coupon.minOrderAmount) {
      throw Object.assign(
        new Error(`Minimum order ₹${coupon.minOrderAmount} required for coupon ${coupon.code}`),
        { statusCode: 400 }
      );
    }
    if (coupon.discountType === 'percentage') {
      discountAmount = Math.round((subtotal * coupon.discountValue) / 100);
      if (coupon.maxDiscountAmount) {
        discountAmount = Math.min(discountAmount, coupon.maxDiscountAmount);
      }
    } else {
      discountAmount = Math.min(subtotal, coupon.discountValue);
    }
    appliedCoupon = coupon.code;
  }

  const settings = (await SiteSettings.findOne({ key: 'global' })) || {
    shippingConfig: { freeShippingThreshold: 1999, standardShippingFee: 99, taxRatePercent: 0 },
  };
  const { freeShippingThreshold = 1999, standardShippingFee = 99, taxRatePercent = 0 } = settings.shippingConfig || {};

  const afterDiscount = Math.max(0, subtotal - discountAmount);
  const shippingFee = afterDiscount >= freeShippingThreshold || afterDiscount === 0 ? 0 : standardShippingFee;
  const taxAmount = taxRatePercent > 0 ? Math.round((afterDiscount * taxRatePercent) / 100) : 0;
  const totalAmount = afterDiscount + shippingFee + taxAmount;

  return {
    resolvedItems,
    subtotal,
    discountAmount,
    appliedCoupon,
    shippingFee,
    taxAmount,
    totalAmount,
  };
}

function normalizeAddressPart(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function isSameShippingAddress(a, b) {
  return (
    normalizeAddressPart(a.line1) === normalizeAddressPart(b.line1) &&
    normalizeAddressPart(a.line2) === normalizeAddressPart(b.line2) &&
    normalizeAddressPart(a.city) === normalizeAddressPart(b.city) &&
    normalizeAddressPart(a.state) === normalizeAddressPart(b.state) &&
    normalizeAddressPart(a.pincode) === normalizeAddressPart(b.pincode)
  );
}

async function deductStockAndFinalize(resolvedItems, couponCode, userId, orderNumber, shippingAddress) {
  for (const item of resolvedItems) {
    const prod = await Product.findById(item.product);
    if (prod) {
      const variant = prod.variants.find(
        (v) => v.size === item.size && v.color.toLowerCase() === item.color.toLowerCase()
      );
      if (variant) {
        variant.stock = Math.max(0, variant.stock - item.quantity);
      }
      prod.soldCount = (prod.soldCount || 0) + item.quantity;
      await prod.save();
    }
  }

  if (couponCode) {
    await Coupon.findOneAndUpdate({ code: couponCode }, { $inc: { usedCount: 1 } });
  }

  if (userId) {
    const user = await User.findById(userId);
    if (user) {
      user.cart = [];
      user.notifications.unshift({
        title: `Order Confirmed (${orderNumber})`,
        message: `Your REDVEIN order ${orderNumber} has been placed and is being processed.`,
        type: 'order',
        link: `/track-order?orderNumber=${orderNumber}`,
      });

      const hasRequiredAddress =
        shippingAddress &&
        String(shippingAddress.line1 || '').trim() &&
        String(shippingAddress.city || '').trim() &&
        String(shippingAddress.state || '').trim() &&
        String(shippingAddress.pincode || '').trim();

      if (hasRequiredAddress) {
        const alreadySaved = (user.addresses || []).some((addr) =>
          isSameShippingAddress(addr, shippingAddress)
        );
        if (!alreadySaved) {
          const isFirst = !user.addresses || user.addresses.length === 0;
          user.addresses.push({
            label: isFirst ? 'Home' : 'Saved',
            fullName: String(shippingAddress.fullName || user.name || '').trim() || 'Customer',
            phone: String(shippingAddress.phone || user.phone || '').trim(),
            line1: String(shippingAddress.line1).trim(),
            line2: String(shippingAddress.line2 || '').trim(),
            city: String(shippingAddress.city).trim(),
            state: String(shippingAddress.state).trim(),
            pincode: String(shippingAddress.pincode).trim(),
            country: String(shippingAddress.country || 'India').trim(),
            isDefault: isFirst,
          });
        }
      }

      await user.save();
    }
    invalidateUserCache(userId);
  }
  cache.invalidatePrefix('products:');
  cache.invalidatePrefix('product:');
}

async function restoreOrderStock(order) {
  for (const item of order.items) {
    const prod = await Product.findById(item.product);
    if (prod) {
      const variant = prod.variants.find(
        (v) => v.size === item.size && v.color.toLowerCase() === item.color.toLowerCase()
      );
      if (variant) {
        variant.stock += item.quantity;
      }
      prod.soldCount = Math.max(0, (prod.soldCount || 0) - item.quantity);
      await prod.save();
    }
  }
  cache.invalidatePrefix('products:');
  cache.invalidatePrefix('product:');
}

exports.getCheckoutQuote = async (req, res, next) => {
  try {
    const { items, couponCode } = req.body;
    const summary = await computeOrderSummary(items, couponCode);
    res.json(summary);
  } catch (err) {
    next(err);
  }
};

exports.createRazorpayOrder = async (req, res, next) => {
  try {
    const { items, couponCode } = req.body;
    const summary = await computeOrderSummary(items, couponCode);

    const amountPaise = Math.round(summary.totalAmount * 100);
    if (isDemoRazorpay()) {
      return res.json({
        demoMode: true,
        keyId: process.env.RAZORPAY_KEY_ID || 'rzp_test_demo_redvein2026',
        razorpayOrder: {
          id: `order_demo_${Date.now()}`,
          amount: amountPaise,
          currency: 'INR',
        },
        summary,
      });
    }

    const rzp = getRazorpayInstance();
    const razorpayOrder = await rzp.orders.create({
      amount: amountPaise,
      currency: 'INR',
      receipt: `rcpt_${Date.now()}`,
    });

    res.json({
      demoMode: false,
      keyId: process.env.RAZORPAY_KEY_ID,
      razorpayOrder,
      summary,
    });
  } catch (err) {
    next(err);
  }
};

const inFlightRazorpayOrders = new Set();

exports.verifyRazorpayAndPlaceOrder = async (req, res, next) => {
  let lockKey = '';
  try {
    if (!req.user?._id) {
      return res.status(401).json({ message: 'Please sign in or create an account to complete checkout' });
    }

    const {
      items,
      couponCode,
      shippingAddress,
      customerName,
      customerEmail,
      customerPhone,
      razorpayOrderId,
      razorpayPaymentId,
      razorpaySignature,
      demoMode,
    } = req.body;

    const finalEmail = customerEmail || req.user.email;
    if (!shippingAddress || !finalEmail || !customerPhone) {
      return res.status(400).json({ message: 'Shipping address, email, and phone are required' });
    }

    if (!demoMode && !isDemoRazorpay()) {
      const expectedSig = crypto
        .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
        .update(`${razorpayOrderId}|${razorpayPaymentId}`)
        .digest('hex');

      if (expectedSig !== razorpaySignature) {
        return res.status(400).json({ message: 'Payment signature verification failed' });
      }
    }

    // Idempotency: prevent duplicate orders from double-clicks or retries of the same payment/order
    const dedupeConditions = [];
    if (razorpayOrderId && String(razorpayOrderId).trim()) {
      dedupeConditions.push({ razorpayOrderId: String(razorpayOrderId).trim() });
    }
    if (razorpayPaymentId && String(razorpayPaymentId).trim()) {
      dedupeConditions.push({ razorpayPaymentId: String(razorpayPaymentId).trim() });
    }

    if (dedupeConditions.length > 0) {
      const existingOrder = await Order.findOne({ $or: dedupeConditions });
      if (existingOrder) {
        return res.status(200).json({ order: existingOrder, duplicate: true });
      }
    }

    lockKey = String(razorpayOrderId || razorpayPaymentId || '').trim();
    if (lockKey) {
      if (inFlightRazorpayOrders.has(lockKey)) {
        return res.status(409).json({
          message: 'Your order is already being processed. Please wait a moment.',
        });
      }
      inFlightRazorpayOrders.add(lockKey);
    }

    const summary = await computeOrderSummary(items, couponCode);
    const orderNumber = generateOrderNumber();

    const order = await Order.create({
      orderNumber,
      user: req.user._id,
      isGuest: false,
      customerName: customerName || shippingAddress.fullName || req.user.name,
      customerEmail: finalEmail,
      customerPhone,
      shippingAddress,
      items: summary.resolvedItems,
      subtotal: summary.subtotal,
      discountAmount: summary.discountAmount,
      couponCode: summary.appliedCoupon,
      shippingFee: summary.shippingFee,
      taxAmount: summary.taxAmount,
      totalAmount: summary.totalAmount,
      paymentMethod: 'razorpay',
      paymentStatus: 'paid',
      razorpayOrderId: razorpayOrderId || `order_demo_${Date.now()}`,
      razorpayPaymentId: razorpayPaymentId || `pay_demo_${Date.now()}`,
      razorpaySignature: razorpaySignature || 'verified_demo_signature',
      orderStatus: 'confirmed',
      trackingDetails: {
        carrier: 'REDVEIN Express',
        trackingNumber: `RFTRK${Date.now().toString().slice(-7)}`,
        estimatedDelivery: new Date(Date.now() + 4 * 24 * 60 * 60 * 1000),
        history: [
          { status: 'placed', note: 'Order placed online via Razorpay', timestamp: new Date() },
          { status: 'confirmed', note: 'Payment verified & order confirmed', timestamp: new Date() },
        ],
      },
    });

    await deductStockAndFinalize(
      summary.resolvedItems,
      summary.appliedCoupon,
      req.user?._id,
      orderNumber,
      shippingAddress
    );

    try {
      const invRes = await ensureInvoiceForOrder(order._id, { allowGenerate: true });
      if (invRes?.invoice) {
        order.invoice = invRes.invoice._id;
        order.invoiceNumber = invRes.invoice.invoiceNumber;
        order.invoiceStatus = invRes.invoice.status;
        order.invoiceIssuedAt = invRes.invoice.issuedAt;
        order.invoiceGenerationError = '';
      }
    } catch (invErr) {
      console.error(`[Invoice] Auto-generation failed for ${orderNumber}:`, invErr.message);
      order.invoiceGenerationError = invErr.message || 'Invoice generation failed';
    }

    googleSheets.queueSync(['orders', 'customers', 'products', 'inventory', 'coupons']);
    res.status(201).json({ order });
  } catch (err) {
    next(err);
  } finally {
    if (lockKey) inFlightRazorpayOrders.delete(lockKey);
  }
};

exports.placeCodOrder = async (req, res) => {
  return res.status(400).json({
    message: 'Cash on Delivery is not available. Please pay online via Razorpay (UPI, Cards, Netbanking).',
  });
};

exports.getMyOrders = async (req, res, next) => {
  try {
    const orders = await Order.find({ user: req.user._id }).sort({ createdAt: -1 }).lean();
    res.json({ orders });
  } catch (err) {
    next(err);
  }
};

exports.trackOrder = async (req, res, next) => {
  try {
    const { orderNumber } = req.params;
    const { email } = req.query;

    const order = await Order.findOne({ orderNumber: orderNumber.trim().toUpperCase() }).lean();
    if (!order) {
      return res.status(404).json({ message: 'Order not found. Check your Order Number.' });
    }

    const isAdmin = req.user?.role === 'admin';
    const isOwner = req.user && order.user && String(order.user) === String(req.user._id);
    const emailMatches = email && order.customerEmail.toLowerCase() === email.trim().toLowerCase();

    if (!isAdmin && !isOwner && !emailMatches) {
      return res.status(403).json({
        message: 'Please provide the email address used during checkout to track this order',
      });
    }

    res.json({ order });
  } catch (err) {
    next(err);
  }
};

exports.cancelOrder = async (req, res, next) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ message: 'Order not found' });

    const isOwner = req.user && order.user && String(order.user) === String(req.user._id);
    const emailMatches =
      req.body.email && order.customerEmail.toLowerCase() === req.body.email.trim().toLowerCase();
    if (req.user?.role !== 'admin' && !isOwner && !emailMatches) {
      return res.status(403).json({ message: 'Not authorized to cancel this order' });
    }

    if (!['placed', 'confirmed', 'packed'].includes(order.orderStatus)) {
      return res.status(400).json({ message: 'Order cannot be cancelled once shipped or delivered' });
    }

    order.orderStatus = 'cancelled';
    order.cancellationReason = req.body.reason || 'Cancelled by customer';
    if (order.paymentStatus === 'paid') {
      order.paymentStatus = 'refunded';
    }
    order.trackingDetails.history.push({
      status: 'cancelled',
      note: order.cancellationReason,
      timestamp: new Date(),
    });

    await restoreOrderStock(order);
    await order.save();
    await syncInvoiceWithOrderLifecycle(order, order.cancellationReason).catch((e) =>
      console.error('[Invoice] Cancel lifecycle sync error:', e.message)
    );
    const updatedOrder = await Order.findById(order._id);
    googleSheets.queueSync(['orders', 'products', 'inventory']);
    res.json({ order: updatedOrder || order, message: 'Order cancelled and stock restored' });
  } catch (err) {
    next(err);
  }
};

exports.requestReturn = async (req, res, next) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ message: 'Order not found' });

    const isOwner = req.user && order.user && String(order.user) === String(req.user._id);
    if (req.user?.role !== 'admin' && !isOwner) {
      return res.status(403).json({ message: 'Not authorized' });
    }

    if (order.orderStatus !== 'delivered') {
      return res.status(400).json({ message: 'Exchange can only be requested for delivered orders' });
    }

    order.orderStatus = 'exchange_requested';
    order.exchangeReason = req.body.reason || 'Size exchange request';
    order.returnReason = order.exchangeReason;
    if (!order.trackingDetails) {
      order.trackingDetails = { history: [] };
    }
    if (!Array.isArray(order.trackingDetails.history)) {
      order.trackingDetails.history = [];
    }
    order.trackingDetails.history.push({
      status: 'exchange_requested',
      note: `Exchange requested: ${order.exchangeReason}`,
      timestamp: new Date(),
    });

    await order.save();
    googleSheets.queueSync(['orders']);
    res.json({ order, message: 'Exchange request submitted' });
  } catch (err) {
    next(err);
  }
};

// ADMIN ORDER ENDPOINTS
exports.getAllOrdersAdmin = async (req, res, next) => {
  try {
    const { status, paymentStatus, search, page = 1, limit = 25 } = req.query;
    const filter = {};
    if (status && status !== 'all') filter.orderStatus = status;
    if (paymentStatus && paymentStatus !== 'all') filter.paymentStatus = paymentStatus;
    if (search && search.trim()) {
      const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const rx = new RegExp(escaped, 'i');
      filter.$or = [{ orderNumber: rx }, { customerName: rx }, { customerEmail: rx }, { customerPhone: rx }];
    }

    const skip = (Math.max(1, Number(page)) - 1) * Number(limit);
    const [orders, total, exchangeCount] = await Promise.all([
      Order.find(filter).sort({ createdAt: -1 }).skip(skip).limit(Number(limit)).lean(),
      Order.countDocuments(filter),
      Order.countDocuments({ orderStatus: { $in: ['exchange_requested', 'return_requested'] } }),
    ]);

    res.json({
      orders,
      total,
      exchangeCount,
      page: Number(page),
      pages: Math.ceil(total / Number(limit)),
    });
  } catch (err) {
    next(err);
  }
};

exports.getOrderByIdAdmin = async (req, res, next) => {
  try {
    const order = await Order.findById(req.params.id)
      .populate('user', 'name email phone')
      .populate('invoice');
    if (!order) return res.status(404).json({ message: 'Order not found' });
    res.json({ order });
  } catch (err) {
    next(err);
  }
};

exports.updateOrderStatusAdmin = async (req, res, next) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ message: 'Order not found' });

    const { orderStatus, paymentStatus, trackingDetails, adminNote, statusNote } = req.body;
    const prevStatus = order.orderStatus;

    if (orderStatus && orderStatus !== prevStatus) {
      order.orderStatus = orderStatus;
      order.trackingDetails.history.push({
        status: orderStatus,
        note: statusNote || `Status updated to ${orderStatus.replace(/_/g, ' ')}`,
        timestamp: new Date(),
      });

      if (
        ['cancelled', 'returned'].includes(orderStatus) &&
        !['cancelled', 'returned'].includes(prevStatus)
      ) {
        await restoreOrderStock(order);
        if (order.paymentStatus === 'paid') {
          order.paymentStatus = 'refunded';
        }
      }

      if (orderStatus === 'delivered' && order.paymentMethod === 'cod') {
        order.paymentStatus = 'paid';
      }

      if (order.user) {
        await User.findByIdAndUpdate(order.user, {
          $push: {
            notifications: {
              $each: [
                {
                  title: `Order ${order.orderNumber} Update`,
                  message: `Your order status is now: ${orderStatus.replace(/_/g, ' ').toUpperCase()}.`,
                  type: 'order',
                  link: `/track-order?orderNumber=${order.orderNumber}`,
                },
              ],
              $position: 0,
            },
          },
        });
      }
    }

    if (paymentStatus) order.paymentStatus = paymentStatus;
    if (adminNote !== undefined) order.adminNote = adminNote;

    if (trackingDetails) {
      if (trackingDetails.carrier !== undefined) order.trackingDetails.carrier = trackingDetails.carrier;
      if (trackingDetails.trackingNumber !== undefined)
        order.trackingDetails.trackingNumber = trackingDetails.trackingNumber;
      if (trackingDetails.trackingUrl !== undefined) order.trackingDetails.trackingUrl = trackingDetails.trackingUrl;
      if (trackingDetails.estimatedDelivery !== undefined)
        order.trackingDetails.estimatedDelivery = trackingDetails.estimatedDelivery;
    }

    await order.save();
    await syncInvoiceWithOrderLifecycle(order, statusNote).catch((e) =>
      console.error('[Invoice] Status lifecycle sync error:', e.message)
    );
    const refreshedOrder = await Order.findById(order._id);
    googleSheets.queueSync(['orders', 'products', 'inventory']);
    res.json({ order: refreshedOrder || order });
  } catch (err) {
    next(err);
  }
};
