const SiteSettings = require('../models/SiteSettings');
const Product = require('../models/Product');
const Category = require('../models/Category');
const Order = require('../models/Order');
const Coupon = require('../models/Coupon');
const Offer = require('../models/Offer');
const Enquiry = require('../models/Enquiry');
const googleSheets = require('../services/googleSheetsService');

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'am', 'i', 'me', 'my', 'we', 'you', 'your',
  'for', 'of', 'in', 'on', 'at', 'to', 'from', 'with', 'by', 'about', 'can', 'could', 'would',
  'should', 'please', 'pls', 'show', 'find', 'search', 'look', 'looking', 'want', 'need', 'buy',
  'get', 'give', 'tell', 'any', 'some', 'have', 'got', 'do', 'does', 'what', 'which', 'under',
  'below', 'less', 'than', 'above', 'over', 'more', 'price', 'rs', 'inr', 'rupees', 'size',
]);

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function getGlobalSettings() {
  let settings = await SiteSettings.findOne({ key: 'global' });
  if (!settings) {
    settings = await SiteSettings.create({ key: 'global' });
  }
  return settings;
}

function formatOrderSummary(order) {
  const history = order.trackingDetails?.history || [];
  const latest = history.length > 0 ? history[history.length - 1] : null;
  return {
    orderNumber: order.orderNumber,
    orderStatus: order.orderStatus,
    paymentStatus: order.paymentStatus,
    totalAmount: order.totalAmount,
    itemsCount: (order.items || []).reduce((sum, i) => sum + (i.quantity || 1), 0),
    carrier: order.trackingDetails?.carrier || 'REDVEIN Express',
    trackingNumber: order.trackingDetails?.trackingNumber || 'Pending',
    estimatedDelivery: order.trackingDetails?.estimatedDelivery || null,
    latestNote: latest?.note || '',
  };
}

function formatProductCard(product) {
  return {
    _id: product._id,
    name: product.name,
    slug: product.slug,
    price: product.price,
    discountPrice: product.discountPrice,
    image: product.images?.[0]?.url || '',
    categoryName: product.category?.name || '',
    totalStock: product.totalStock || 0,
    isComingSoon: product.category?.status === 'coming_soon',
  };
}

function matchCustomFaq(text, customFaqs = []) {
  const lower = text.toLowerCase();
  let best = null;
  let bestScore = 0;

  for (const faq of customFaqs) {
    if (faq.isActive === false) continue;
    let score = 0;
    const keywords = Array.isArray(faq.keywords) ? faq.keywords : [];
    for (const kw of keywords) {
      const k = String(kw || '').trim().toLowerCase();
      if (k && lower.includes(k)) {
        score += k.split(/\s+/).length >= 2 ? 3 : 2;
      }
    }
    const qLower = String(faq.question || '').trim().toLowerCase();
    if (qLower && (lower === qLower || (lower.length > 6 && qLower.includes(lower)))) {
      score += 4;
    }
    if (score > bestScore) {
      bestScore = score;
      best = faq;
    }
  }
  return bestScore >= 2 ? best : null;
}

async function handleOrderTrackingIntent({ text, orderNumberInput, emailInput, user }) {
  const orderMatch = (orderNumberInput || text).match(/\bRF-\d{6}-\d+\b/i);
  const extractedOrderNo = orderMatch ? orderMatch[0].toUpperCase() : '';

  if (extractedOrderNo) {
    const order = await Order.findOne({ orderNumber: extractedOrderNo });
    if (!order) {
      return {
        reply: `I couldn't find an order numbered **${extractedOrderNo}**. Please double-check the order number or visit our Track Order page.`,
        quickReplies: ['Track My Order', 'Talk to Support', 'Best Sellers'],
        action: { type: 'order_lookup' },
      };
    }

    const isAdmin = user?.role === 'admin';
    const isOwner = user && order.user && String(order.user) === String(user._id);
    const emailMatches =
      emailInput && order.customerEmail.toLowerCase() === emailInput.trim().toLowerCase();

    if (!isAdmin && !isOwner && !emailMatches) {
      return {
        reply: `I found order **${order.orderNumber}**. For your privacy, please enter the checkout email address used for this order to view its live status.`,
        quickReplies: ['Talk to Support', 'Exchange Policy'],
        action: { type: 'order_email_verify', pendingOrderNumber: order.orderNumber },
      };
    }

    const summary = formatOrderSummary(order);
    return {
      reply: `Here is the latest status for **${summary.orderNumber}**: **${summary.orderStatus.replace(/_/g, ' ').toUpperCase()}**.`,
      orders: [summary],
      quickReplies: ['Exchange Policy', 'Best Sellers', 'Talk to Support'],
      action: {
        type: 'link',
        label: 'Open Full Shipment Tracker',
        to: `/track-order?orderNumber=${encodeURIComponent(summary.orderNumber)}`,
      },
    };
  }

  if (user) {
    const recentOrders = await Order.find({ user: user._id }).sort({ createdAt: -1 }).limit(3);
    if (recentOrders.length > 0) {
      return {
        reply: `Here ${recentOrders.length === 1 ? 'is your latest order' : `are your ${recentOrders.length} most recent orders`}:`,
        orders: recentOrders.map(formatOrderSummary),
        quickReplies: ['Exchange Policy', 'Talk to Support', 'Best Sellers'],
        action: { type: 'link', label: 'View All Orders in Account', to: '/account' },
      };
    }
    return {
      reply:
        'You do not have any orders placed on this account yet. If you placed a guest order, enter your Order Number (e.g. RF-261205-2088) and checkout email below.',
      quickReplies: ['New Drops', 'Best Sellers', 'Active Coupons'],
      action: { type: 'order_lookup' },
    };
  }

  return {
    reply:
      'I can check your shipment right here. Enter your REDVEIN Order Number (e.g. `RF-261205-2088`) and checkout email below:',
    quickReplies: ['Exchange Policy', 'Talk to Support'],
    action: { type: 'order_lookup' },
  };
}

async function handleProductSearchIntent(text) {
  const lower = text.toLowerCase();
  const wantsBestSellers = /\b(best\s*sellers?|bestsellers?|popular|top\s*selling|trending)\b/i.test(lower);
  const wantsNewDrops = /\b(new\s*drops?|new\s*arrivals?|latest\s*drops?|new\s*collection|just\s*dropped)\b/i.test(lower);

  const underMatch = lower.match(/(?:under|below|less\s*than|max)\s*₹?\s*(\d{3,6})/);
  const aboveMatch = lower.match(/(?:above|over|more\s*than|min)\s*₹?\s*(\d{3,6})/);
  const maxPrice = underMatch ? Number(underMatch[1]) : null;
  const minPrice = aboveMatch ? Number(aboveMatch[1]) : null;

  const sizeMatch = text.match(/\b(XS|XXL|XL|S|M|L|28|30|32|34|36)\b/i);
  const requestedSize = sizeMatch ? sizeMatch[1].toUpperCase() : null;

  const activeCategories = await Category.find({ isActive: true, status: { $ne: 'hidden' } });
  const matchedCat = activeCategories.find((cat) => {
    const nameLower = cat.name.toLowerCase();
    const slugWords = cat.slug.replace(/-/g, ' ');
    const singular = nameLower.replace(/s$/, '');
    return (
      lower.includes(nameLower) ||
      lower.includes(slugWords) ||
      (singular.length >= 3 && lower.includes(singular))
    );
  });

  const filter = { isActive: true };
  if (wantsBestSellers) filter.isBestSeller = true;
  if (wantsNewDrops) filter.isNewArrival = true;

  if (matchedCat) {
    const childCats = await Category.find(
      { parentCategory: matchedCat._id, isActive: true, status: { $ne: 'hidden' } },
      '_id'
    );
    filter.category =
      childCats.length > 0 ? { $in: [matchedCat._id, ...childCats.map((c) => c._id)] } : matchedCat._id;
  }

  if (requestedSize) {
    filter.variants = { $elemMatch: { size: requestedSize, stock: { $gt: 0 } } };
  }

  if (minPrice !== null || maxPrice !== null) {
    const min = minPrice ?? 0;
    const max = maxPrice ?? 9999999;
    filter.$and = [
      {
        $or: [
          { discountPrice: { $ne: null, $gt: 0, $gte: min, $lte: max } },
          {
            $or: [{ discountPrice: null }, { discountPrice: 0 }],
            price: { $gte: min, $lte: max },
          },
        ],
      },
    ];
  }

  const tokens = lower
    .replace(/₹|\d{3,6}/g, ' ')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));

  const nonCategoryTokens = matchedCat
    ? tokens.filter((t) => !matchedCat.name.toLowerCase().includes(t) && !matchedCat.slug.includes(t))
    : tokens;

  const keywordTokens = nonCategoryTokens.filter(
    (t) =>
      ![
        'best', 'seller', 'sellers', 'bestseller', 'bestsellers', 'popular', 'trending',
        'new', 'drop', 'drops', 'arrival', 'arrivals', 'latest', 'product', 'products',
        'items', 'clothes', 'apparel', 'streetwear', 'shop', 'catalog',
        'xs', 's', 'm', 'l', 'xl', 'xxl', '28', '30', '32', '34', '36',
      ].includes(t)
  );

  if (keywordTokens.length > 0) {
    const regexList = keywordTokens.map((t) => new RegExp(escapeRegex(t), 'i'));
    filter.$or = [
      { name: { $in: regexList } },
      { shortDescription: { $in: regexList } },
      { tags: { $in: regexList } },
      { description: { $in: regexList } },
    ];
  }

  const hasProductSignal =
    wantsBestSellers ||
    wantsNewDrops ||
    Boolean(matchedCat) ||
    maxPrice !== null ||
    minPrice !== null ||
    keywordTokens.length > 0 ||
    /\b(product|products|shop|catalog|recommend|suggest|collection|tee|tees|hoodie|cargo|shirt|cap|jacket)\b/i.test(
      lower
    );

  if (!hasProductSignal) return null;

  const sort = wantsBestSellers ? { soldCount: -1, createdAt: -1 } : { createdAt: -1 };
  let products = await Product.find(filter)
    .populate('category', 'name slug status isActive')
    .sort(sort)
    .limit(8);

  products = products
    .filter((p) => !p.category || (p.category.isActive !== false && p.category.status !== 'hidden'))
    .slice(0, 4);

  // Fallback when isBestSeller / isNewArrival flags have no active items in DB
  if (products.length === 0 && (wantsBestSellers || wantsNewDrops) && !matchedCat && keywordTokens.length === 0) {
    const fallbackFilter = { isActive: true };
    if (filter.variants) fallbackFilter.variants = filter.variants;
    if (filter.$and) fallbackFilter.$and = filter.$and;
    const fallbackProducts = await Product.find(fallbackFilter)
      .populate('category', 'name slug status isActive')
      .sort(sort)
      .limit(8);
    products = fallbackProducts
      .filter((p) => !p.category || (p.category.isActive !== false && p.category.status !== 'hidden'))
      .slice(0, 4);
  }

  if (products.length === 0) {
    return {
      reply:
        'I could not find exact matches for that search right now. Would you like to browse our full archive or check our current best sellers?',
      quickReplies: ['Best Sellers', 'New Drops', 'Active Coupons', 'Talk to Support'],
      action: { type: 'link', label: 'Browse All Products', to: '/shop' },
    };
  }

  const labelParts = [];
  if (wantsBestSellers) labelParts.push('best sellers');
  else if (wantsNewDrops) labelParts.push('latest drops');
  else if (matchedCat) labelParts.push(matchedCat.name.toLowerCase());
  else labelParts.push('matching pieces');

  if (requestedSize) labelParts.push(`in size ${requestedSize}`);
  if (maxPrice !== null) labelParts.push(`under ₹${maxPrice.toLocaleString('en-IN')}`);

  const shopPath = matchedCat
    ? `/category/${matchedCat.slug}`
    : wantsBestSellers
    ? '/best-sellers'
    : wantsNewDrops
    ? '/new-arrivals'
    : '/shop';

  return {
    reply: `Here are top ${labelParts.join(' ')} from the REDVEIN archive:`,
    products: products.map(formatProductCard),
    quickReplies: ['Size Guide', 'Active Coupons', 'Track My Order', 'Talk to Support'],
    action: { type: 'link', label: 'View More in Store', to: shopPath },
  };
}

exports.handleChatMessage = async (req, res, next) => {
  try {
    const { message = '', orderNumber = '', email = '' } = req.body || {};
    const text = String(message).trim();
    const settings = await getGlobalSettings();
    const botConfig = settings.chatbotConfig || {};

    if (!text && !orderNumber) {
      return res.status(400).json({ message: 'Please enter a message.' });
    }

    const quickDefaults =
      Array.isArray(botConfig.quickPrompts) && botConfig.quickPrompts.length > 0
        ? botConfig.quickPrompts
        : ['Best Sellers', 'New Drops', 'Track My Order', 'Exchange Policy', 'Size Guide', 'Talk to Support'];

    // 1. Direct order lookup / tracking intent
    const hasOrderNumber = /\bRF-\d{6}-\d+\b/i.test(orderNumber || text);
    const hasTrackIntent = /\b(track|order\s*status|where\s*is\s*my\s*order|my\s*order|shipment|awb)\b/i.test(
      text
    );
    if (hasOrderNumber || hasTrackIntent) {
      const result = await handleOrderTrackingIntent({
        text,
        orderNumberInput: orderNumber,
        emailInput: email,
        user: req.user,
      });
      return res.json(result);
    }

    // 2. Greeting
    if (/^(hi|hello|hey|yo|hola|namaste|good\s*(morning|afternoon|evening))[\s!?.]*$/i.test(text)) {
      return res.json({
        reply:
          botConfig.welcomeMessage ||
          'Welcome to REDVEIN. Ask me about drops, sizing, order tracking, coupons, or store policies.',
        quickReplies: quickDefaults,
      });
    }

    // 3. Support / Human Escalation (avoid matching "do you support COD/UPI")
    const isSupportQuestion =
      /\b(customer\s*support|talk\s*to\s*(support|human|agent|someone)|speak\s*to|human|agent|representative|complaint|escalate|raise\s*a?\s*ticket|contact\s*(us|support)|help\s*me)\b/i.test(
        text
      ) || /^support$/i.test(text);
    if (isSupportQuestion) {
      const contact = settings.contactInfo || {};
      return res.json({
        reply: `You can submit a support request directly below and our team will respond via email. You can also reach us at ${contact.email || 'redvein.co@gmail.com'} or ${contact.phone || '+91 9677493165'}.`,
        quickReplies: ['Best Sellers', 'Track My Order', 'Exchange Policy'],
        action: { type: 'support_form' },
      });
    }

    // 4. Custom Admin FAQs
    const faqHit = matchCustomFaq(text, botConfig.customFaqs || []);
    if (faqHit) {
      return res.json({
        reply: faqHit.answer,
        quickReplies: ['Best Sellers', 'Size Guide', 'Exchange Policy', 'Talk to Support'],
      });
    }

    // 5. Coupons & Offers
    if (/\b(coupon|coupons|discount|promo|code|offer|offers|deal|deals)\b/i.test(text)) {
      const now = new Date();
      const [coupons, offers] = await Promise.all([
        Coupon.find({
          isActive: true,
          $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
        })
          .sort({ createdAt: -1 })
          .limit(5),
        Offer.find({ isActive: true }).sort({ createdAt: -1 }).limit(3),
      ]);

      const validCoupons = coupons.filter((c) => !c.usageLimit || c.usedCount < c.usageLimit);
      if (validCoupons.length === 0 && offers.length === 0) {
        return res.json({
          reply: 'No active promo codes are listed right now, but check our New Drops and Best Sellers for drop pricing!',
          quickReplies: ['Best Sellers', 'New Drops', 'Talk to Support'],
        });
      }

      const formattedCoupons = validCoupons.map((c) => ({
        code: c.code,
        description: c.description || 'Storewide offer',
        discountLabel:
          c.discountType === 'percentage' ? `${c.discountValue}% OFF` : `₹${c.discountValue} OFF`,
        minOrderAmount: c.minOrderAmount || 0,
      }));

      const offerNote =
        offers.length > 0
          ? ` Active drop highlights: ${offers.map((o) => o.title).join(' • ')}.`
          : '';

      return res.json({
        reply: `Here are the active REDVEIN promo codes you can apply at checkout:${offerNote}`,
        coupons: formattedCoupons,
        quickReplies: ['Best Sellers', 'New Drops', 'Shipping Info'],
        action: { type: 'link', label: 'Shop & Apply at Checkout', to: '/shop' },
      });
    }

    // 6. Exchange / Return Policy
    if (/\b(exchange|return|returns|refund|refunds|replace|replacement)\b/i.test(text)) {
      const ex = settings.exchangePolicy || {};
      return res.json({
        reply: `**${ex.headline || 'NO RETURNS – ONLY EXCHANGE'}**\n\n${ex.shortNotice || ''}\n\n• **Window:** Within ${ex.eligibilityWindowDays || 7} days of delivery.\n• **Conditions:** ${ex.conditions || ''}\n• **How to request:** ${ex.instructions || ''}`,
        quickReplies: ['Size Guide', 'Track My Order', 'Talk to Support'],
        action: { type: 'link', label: 'Read Full Exchange Policy', to: '/exchange-policy' },
      });
    }

    // 7. Payment / COD / Razorpay
    if (/\b(cod|cash\s*on\s*delivery|payment|razorpay|upi|card|netbanking|pay)\b/i.test(text)) {
      const pay = settings.paymentConfig || {};
      const codText = pay.codEnabled
        ? 'Cash on Delivery is currently available on eligible orders.'
        : 'Cash on Delivery (COD) is **disabled storewide**. All orders are prepaid online via **Razorpay** (UPI, Debit/Credit Cards, Netbanking & Wallets).';
      return res.json({
        reply: codText,
        quickReplies: ['Active Coupons', 'Shipping Info', 'Best Sellers'],
        action: { type: 'link', label: 'Explore Storefront', to: '/shop' },
      });
    }

    // 8. Shipping
    if (/\b(shipping|delivery\s*fee|free\s*shipping|delivery\s*charge)\b/i.test(text)) {
      const ship = settings.shippingConfig || {};
      const threshold = ship.freeShippingThreshold ?? 1999;
      const fee = ship.standardShippingFee ?? 99;
      return res.json({
        reply: `We offer **Free Express Shipping** on orders above **₹${Number(threshold).toLocaleString('en-IN')}**. Orders below that carry a flat **₹${fee}** express shipping fee. Orders dispatch within 24 hours.`,
        quickReplies: ['New Drops', 'Active Coupons', 'Track My Order'],
      });
    }

    // 9. Size Guide & Fit
    if (/\b(size\s*guide|sizing|fit|measurement|chest|waist|size\s*chart)\b/i.test(text)) {
      return res.json({
        reply:
          '**REDVEIN Size & Fit Guide (Boxy / Streetwear Fit)**\n• **240 GSM Tees (Chest):** S 42" • M 44" • L 46" • XL 48" • XXL 50"\n• **420 GSM Hoodies (Chest):** S 45" • M 47" • L 49" • XL 52"\n• **Bottoms / Cargos (Waist):** 28 (29") • 30 (31") • 32 (33") • 34 (35") • 36 (37")\n\nTrue to streetwear oversized drape — pick your usual size for a boxy fit, or size down one for a closer fit.',
        quickReplies: ['Oversized Tees', 'Boxy Hoodies', 'Exchange Policy'],
      });
    }

    // 10. Product Search & Recommendations
    const productResult = await handleProductSearchIntent(text);
    if (productResult) {
      return res.json(productResult);
    }

    // 11. Fallback
    return res.json({
      reply:
        "I didn't quite catch that, but I can help you find REDVEIN pieces, check active coupons, explain sizing/exchanges, track your order, or connect you with support.",
      quickReplies: quickDefaults,
    });
  } catch (err) {
    next(err);
  }
};

exports.escalateToSupport = async (req, res, next) => {
  try {
    const body = req.body || {};
    const name = String(body.name || req.user?.name || '').trim();
    const email = String(body.email || req.user?.email || '').trim().toLowerCase();
    const phone = String(body.phone || req.user?.phone || '').trim();
    const subject = String(body.subject || 'Chatbot Support Escalation').trim();
    const message = String(body.message || '').trim();

    if (!name || !email || !message) {
      return res.status(400).json({ message: 'Name, email, and message are required.' });
    }

    const enquiry = await Enquiry.create({
      name,
      email,
      phone,
      subject: subject.startsWith('[Chatbot]') ? subject : `[Chatbot] ${subject}`,
      message,
      source: 'chatbot',
    });

    googleSheets.queueSync(['enquiries', 'escalations']);
    res.status(201).json({
      enquiry,
      message: 'Support ticket created! Our team will reach out to you shortly.',
    });
  } catch (err) {
    next(err);
  }
};

exports.getChatbotAdmin = async (req, res, next) => {
  try {
    const [settings, chatbotEnquiriesCount, recentChatbotEnquiries] = await Promise.all([
      getGlobalSettings(),
      Enquiry.countDocuments({ source: 'chatbot' }),
      Enquiry.find({ source: 'chatbot' }).sort({ createdAt: -1 }).limit(10),
    ]);

    res.json({
      chatbotConfig: settings.chatbotConfig,
      chatbotEnquiriesCount,
      recentChatbotEnquiries,
    });
  } catch (err) {
    next(err);
  }
};
