const crypto = require('node:crypto');
const Product = require('../models/Product');
const Order = require('../models/Order');
const User = require('../models/User');
const Category = require('../models/Category');
const Coupon = require('../models/Coupon');
const Offer = require('../models/Offer');
const Banner = require('../models/Banner');
const Review = require('../models/Review');
const Enquiry = require('../models/Enquiry');
const SiteSettings = require('../models/SiteSettings');
const GoogleSheetSyncState = require('../models/GoogleSheetSyncState');

const DEFAULT_SPREADSHEET_ID = '1Qdkm6oUBogbfyH2eaXWGmtcIr0TFTKdWIi3kCCwXHQ0';
const DEFAULT_SPREADSHEET_URL =
  'https://docs.google.com/spreadsheets/d/1Qdkm6oUBogbfyH2eaXWGmtcIr0TFTKdWIi3kCCwXHQ0/edit?gid=1106791542';
const SHEETS_API_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';
const OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';

const TAB_CONFIGS = {
  products: {
    preferredTitle: 'PRODUCTS',
    idColIndex: 0,
    preserveMissingRows: false,
    headers: [
      'Product ID',
      'Product Name',
      'Description',
      'Category',
      'Price',
      'Sale Price',
      'Stock',
      'Product Status',
      'Product Images',
      'Created Date',
      'Updated Date',
    ],
  },
  orders: {
    preferredTitle: 'ORDERS',
    idColIndex: 0,
    preserveMissingRows: true,
    headers: [
      'Order ID',
      'Customer Details',
      'Products Ordered',
      'Quantity',
      'Subtotal',
      'Discount',
      'Shipping Charges',
      'Total Amount',
      'Payment Method',
      'Payment Status',
      'Order Status',
      'Courier Partner',
      'Tracking ID',
      'Tracking URL',
      'Order Date',
    ],
  },
  customers: {
    preferredTitle: 'CUSTOMERS',
    idColIndex: 0,
    preserveMissingRows: false,
    headers: [
      'Customer ID',
      'Customer Name',
      'Email',
      'Phone Number',
      'Address',
      'Total Orders',
      'Total Spending',
      'Registration Date',
    ],
  },
  categories: {
    preferredTitle: 'CATEGORIES',
    idColIndex: 0,
    preserveMissingRows: false,
    headers: [
      'Category ID',
      'Category Name',
      'Category Description',
      'Category Image',
      'Display Status',
      'Created Date',
    ],
  },
  inventory: {
    preferredTitle: 'INVENTORY',
    idColIndex: 2, // Unique SKU per variant row
    preserveMissingRows: false,
    headers: [
      'Product ID',
      'Product Name',
      'SKU',
      'Available Stock',
      'Reserved Stock',
      'Stock Status',
      'Last Updated',
    ],
  },
  coupons: {
    preferredTitle: 'Coupons',
    idColIndex: 0,
    preserveMissingRows: false,
    headers: [
      'Coupon ID',
      'Code',
      'Description',
      'Discount Type',
      'Discount Value',
      'Min Order Amount',
      'Max Discount',
      'Usage Limit',
      'Used Count',
      'Expires At',
      'Active',
      'Updated Date',
    ],
  },
  offers: {
    preferredTitle: 'Offers',
    idColIndex: 0,
    preserveMissingRows: false,
    headers: [
      'Offer ID',
      'Title',
      'Subtitle',
      'Badge',
      'Discount Label',
      'Coupon Code',
      'Categories',
      'Start Date',
      'End Date',
      'Active',
      'Updated Date',
    ],
  },
  banners: {
    preferredTitle: 'Banners',
    idColIndex: 0,
    preserveMissingRows: false,
    headers: [
      'Banner ID',
      'Title',
      'Subtitle',
      'Badge Text',
      'Placement',
      'CTA Text',
      'CTA Link',
      'Desktop Image',
      'Display Order',
      'Active',
      'Updated Date',
    ],
  },
  homepage: {
    preferredTitle: 'Homepage CMS',
    idColIndex: 0,
    preserveMissingRows: false,
    headers: ['Section Key', 'Setting Name', 'Value', 'Updated Date'],
  },
  reviews: {
    preferredTitle: 'Reviews',
    idColIndex: 0,
    preserveMissingRows: false,
    headers: [
      'Review ID',
      'Product Name',
      'Customer Name',
      'Rating',
      'Title',
      'Comment',
      'Verified Buyer',
      'Approved',
      'Admin Reply',
      'Created Date',
    ],
  },
  enquiries: {
    preferredTitle: 'Enquiries',
    idColIndex: 0,
    preserveMissingRows: false,
    headers: [
      'Enquiry ID',
      'Customer Name',
      'Email',
      'Phone',
      'Subject',
      'Message',
      'Source',
      'Status',
      'Admin Notes',
      'Created Date',
    ],
  },
  chatbot: {
    preferredTitle: 'Chatbot',
    idColIndex: 0,
    preserveMissingRows: false,
    headers: ['Record ID', 'Type', 'Key / Question', 'Value / Answer', 'Keywords / Details', 'Active / Updated'],
  },
  escalations: {
    preferredTitle: 'Chatbot Escalations',
    idColIndex: 0,
    preserveMissingRows: false,
    headers: [
      'Escalation ID',
      'Customer Name',
      'Email',
      'Phone',
      'Subject',
      'Message',
      'Status',
      'Admin Notes',
      'Created Date',
    ],
  },
};

const ALL_SCOPES = Object.keys(TAB_CONFIGS);

let tokenCache = { token: '', expiresAt: 0, email: '' };
let pendingScopes = new Set();
let queueScheduled = false;
let queueChain = Promise.resolve();

function getSpreadsheetId() {
  return String(process.env.GOOGLE_SHEETS_SPREADSHEET_ID || DEFAULT_SPREADSHEET_ID).trim();
}

function getSpreadsheetUrl() {
  const id = getSpreadsheetId();
  return id === DEFAULT_SPREADSHEET_ID
    ? DEFAULT_SPREADSHEET_URL
    : `https://docs.google.com/spreadsheets/d/${id}/edit`;
}

function parseServiceAccountCredentials() {
  const rawJson = String(process.env.GOOGLE_SERVICE_ACCOUNT_JSON || '').trim();
  if (rawJson) {
    try {
      const jsonText = rawJson.startsWith('{')
        ? rawJson
        : Buffer.from(rawJson, 'base64').toString('utf8');
      const parsed = JSON.parse(jsonText);
      if (parsed.client_email && parsed.private_key) {
        return {
          clientEmail: String(parsed.client_email).trim(),
          privateKey: String(parsed.private_key).replace(/\\n/g, '\n'),
        };
      }
    } catch {
      // Fallback to discrete env vars
    }
  }

  const email = String(process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || '').trim();
  const key = String(process.env.GOOGLE_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();
  if (email && key) {
    return { clientEmail: email, privateKey: key };
  }
  return null;
}

function base64UrlEncode(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

async function getAccessToken(creds) {
  const now = Math.floor(Date.now() / 1000);
  if (tokenCache.token && tokenCache.email === creds.clientEmail && tokenCache.expiresAt > now + 90) {
    return tokenCache.token;
  }

  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: creds.clientEmail,
      scope: SHEETS_SCOPE,
      aud: OAUTH_TOKEN_URL,
      exp: now + 3600,
      iat: now,
    })
  );
  const unsigned = `${header}.${claim}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsigned);
  signer.end();
  const signature = base64UrlEncode(signer.sign(creds.privateKey));
  const assertion = `${unsigned}.${signature}`;

  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion,
  });

  const resp = await fetch(OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || `Google OAuth failed (${resp.status})`);
  }

  tokenCache = {
    token: data.access_token,
    expiresAt: now + (Number(data.expires_in) || 3500),
    email: creds.clientEmail,
  };
  return tokenCache.token;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function sheetsApiRequest(creds, method, pathSuffix, body = null, attempt = 1) {
  const token = await getAccessToken(creds);
  const spreadsheetId = getSpreadsheetId();
  const url = `${SHEETS_API_BASE}/${spreadsheetId}${pathSuffix}`;
  const resp = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  if ((resp.status === 429 || resp.status >= 500) && attempt < 3) {
    await sleep(attempt === 1 ? 1200 : 3500);
    return sheetsApiRequest(creds, method, pathSuffix, body, attempt + 1);
  }

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const errMsg = data?.error?.message || `Google Sheets API error (${resp.status})`;
    throw new Error(errMsg);
  }
  return data;
}

function escapeSheetTitle(title) {
  return `'${String(title).replace(/'/g, "''")}'`;
}

function columnIndexToLetter(zeroBasedIndex) {
  let n = zeroBasedIndex + 1;
  let col = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    col = String.fromCharCode(65 + rem) + col;
    n = Math.floor((n - 1) / 26);
  }
  return col;
}

function fmtDate(d) {
  if (!d) return '';
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function fmtAddress(addr) {
  if (!addr) return '';
  const street = [addr.line1, addr.line2].filter(Boolean).join(', ');
  const region = [addr.city, addr.state].filter(Boolean).join(', ');
  const pin = addr.pincode ? ` - ${addr.pincode}` : '';
  return `${street}${street && region ? ', ' : ''}${region}${pin}`.trim();
}

function cleanStr(val, maxLen = 1000) {
  const s = val === undefined || val === null ? '' : String(val);
  return s.length > maxLen ? `${s.slice(0, maxLen - 3)}...` : s;
}

async function resolveSpreadsheetTabMap(creds) {
  const meta = await sheetsApiRequest(
    creds,
    'GET',
    '?fields=properties.title,sheets.properties(sheetId,title)'
  );
  const byLower = new Map();
  for (const s of meta.sheets || []) {
    const title = s?.properties?.title;
    const sheetId = s?.properties?.sheetId;
    if (title) {
      byLower.set(title.trim().toLowerCase(), { sheetId, title });
    }
  }
  return { spreadsheetTitle: meta?.properties?.title || 'REDVEIN', byLower };
}

async function ensureTabExists(creds, tabMap, preferredTitle) {
  const key = preferredTitle.trim().toLowerCase();
  if (tabMap.has(key)) {
    return tabMap.get(key);
  }

  const res = await sheetsApiRequest(creds, 'POST', ':batchUpdate', {
    requests: [{ addSheet: { properties: { title: preferredTitle } } }],
  });
  const createdProps = res?.replies?.[0]?.addSheet?.properties;
  const info = {
    sheetId: createdProps?.sheetId ?? null,
    title: createdProps?.title || preferredTitle,
  };
  tabMap.set(key, info);
  return info;
}

async function reconcileTab(creds, tabInfo, config, desiredRows) {
  const { headers, idColIndex, preserveMissingRows } = config;
  const title = tabInfo.title;
  const endCol = columnIndexToLetter(headers.length - 1);
  const escaped = escapeSheetTitle(title);

  const readRes = await sheetsApiRequest(
    creds,
    'GET',
    `/values/${encodeURIComponent(`${escaped}!A1:${endCol}`)}`
  );
  const currentValues = Array.isArray(readRes?.values) ? readRes.values : [];

  const updateBatch = [];
  const headerMismatch =
    !currentValues[0] ||
    headers.some((h, i) => String(currentValues[0]?.[i] ?? '').trim() !== h);

  if (headerMismatch) {
    updateBatch.push({
      range: `${escaped}!A1:${endCol}1`,
      values: [headers],
    });
  }

  // Track existing rows (1-based sheet row numbers, starting at row 2) by unique ID
  const existingRowsById = new Map();
  const duplicateOrMissingRowIndices = [];

  for (let i = 1; i < currentValues.length; i++) {
    const rowNum = i + 1;
    const row = currentValues[i] || [];
    const rowId = String(row[idColIndex] ?? '').trim();
    if (!rowId || existingRowsById.has(rowId)) {
      duplicateOrMissingRowIndices.push(rowNum);
    } else {
      existingRowsById.set(rowId, { rowNum, row });
    }
  }

  const desiredIdSet = new Set();
  const appendRows = [];

  for (const desired of desiredRows) {
    const normalizedRow = headers.map((_, idx) =>
      desired[idx] === undefined || desired[idx] === null ? '' : desired[idx]
    );
    const idVal = String(normalizedRow[idColIndex] ?? '').trim();
    if (!idVal) continue;
    desiredIdSet.add(idVal);

    const existing = existingRowsById.get(idVal);
    if (existing) {
      const changed = normalizedRow.some(
        (cell, idx) => String(existing.row?.[idx] ?? '') !== String(cell ?? '')
      );
      if (changed) {
        updateBatch.push({
          range: `${escaped}!A${existing.rowNum}:${endCol}${existing.rowNum}`,
          values: [normalizedRow],
        });
      }
    } else {
      appendRows.push(normalizedRow);
    }
  }

  if (updateBatch.length > 0) {
    await sheetsApiRequest(creds, 'POST', '/values:batchUpdate', {
      valueInputOption: 'USER_ENTERED',
      data: updateBatch,
    });
  }

  if (appendRows.length > 0) {
    await sheetsApiRequest(
      creds,
      'POST',
      `/values/${encodeURIComponent(`${escaped}!A:${endCol}`)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
      { values: appendRows }
    );
  }

  // Delete obsolete or duplicate rows bottom-to-top so indices do not shift
  if (!preserveMissingRows) {
    for (const [idVal, info] of existingRowsById.entries()) {
      if (!desiredIdSet.has(idVal)) {
        duplicateOrMissingRowIndices.push(info.rowNum);
      }
    }
  }

  const rowsToDelete = [...new Set(duplicateOrMissingRowIndices)].sort((a, b) => b - a);
  if (rowsToDelete.length > 0 && tabInfo.sheetId !== null && tabInfo.sheetId !== undefined) {
    await sheetsApiRequest(creds, 'POST', ':batchUpdate', {
      requests: rowsToDelete.map((rowNum) => ({
        deleteDimension: {
          range: {
            sheetId: tabInfo.sheetId,
            dimension: 'ROWS',
            startIndex: rowNum - 1,
            endIndex: rowNum,
          },
        },
      })),
    });
  }

  return {
    tabTitle: title,
    totalRows: desiredRows.length,
    updated: updateBatch.length,
    appended: appendRows.length,
    deleted: rowsToDelete.length,
  };
}

// Data row builders directly from MongoDB primary source of truth
async function buildProductsRows() {
  const products = await Product.find().populate('category', 'name').sort({ createdAt: -1 }).lean();
  return products.map((p) => [
    String(p._id),
    cleanStr(p.name, 200),
    cleanStr(p.description || p.shortDescription, 800),
    cleanStr(p.category?.name || 'Uncategorized', 100),
    Number(p.price || 0),
    p.discountPrice ? Number(p.discountPrice) : '',
    Number(p.totalStock || 0),
    p.isActive ? 'Active' : 'Inactive',
    (p.images || []).map((img) => img.url).filter(Boolean).join(', '),
    fmtDate(p.createdAt),
    fmtDate(p.updatedAt),
  ]);
}

async function buildOrdersRows() {
  const orders = await Order.find().sort({ createdAt: 1 }).lean();
  return orders.map((o) => {
    const addr = fmtAddress(o.shippingAddress);
    const custDetails = [o.customerName, o.customerEmail, o.customerPhone, addr].filter(Boolean).join(' | ');
    const itemsList = (o.items || [])
      .map((it) => `${it.name} (${it.size}/${it.color}, SKU:${it.sku}) x${it.quantity}`)
      .join(' | ');
    const totalQty = (o.items || []).reduce((sum, it) => sum + (Number(it.quantity) || 0), 0);

    return [
      o.orderNumber || String(o._id),
      cleanStr(custDetails, 600),
      cleanStr(itemsList, 800),
      totalQty,
      Number(o.subtotal || 0),
      Number(o.discountAmount || 0),
      Number(o.shippingFee || 0),
      Number(o.totalAmount || 0),
      (o.paymentMethod || 'razorpay').toUpperCase(),
      (o.paymentStatus || 'pending').toUpperCase(),
      (o.orderStatus || 'placed').replace(/_/g, ' ').toUpperCase(),
      o.trackingDetails?.carrier || '',
      o.trackingDetails?.trackingNumber || '',
      o.trackingDetails?.trackingUrl || '',
      fmtDate(o.createdAt),
    ];
  });
}

async function buildCustomersRows() {
  const [registered, orders] = await Promise.all([
    User.find({ role: 'customer' }).select('-password').sort({ createdAt: 1 }).lean(),
    Order.find().sort({ createdAt: -1 }).select('user customerName customerEmail customerPhone shippingAddress totalAmount createdAt').lean(),
  ]);

  const byUid = new Map();
  const byEmail = new Map();

  for (const ord of orders) {
    const amt = Number(ord.totalAmount) || 0;
    const addr = ord.shippingAddress?.line1 ? ord.shippingAddress : null;
    if (ord.user) {
      const uid = String(ord.user);
      const prev = byUid.get(uid) || { count: 0, spent: 0, addr: null };
      prev.count += 1;
      prev.spent += amt;
      if (!prev.addr && addr) prev.addr = addr;
      byUid.set(uid, prev);
    }
    const email = String(ord.customerEmail || '').trim().toLowerCase();
    if (email) {
      const prev = byEmail.get(email) || {
        name: ord.shippingAddress?.fullName || ord.customerName || email,
        email: ord.customerEmail,
        phone: ord.customerPhone || ord.shippingAddress?.phone || '',
        addr,
        count: 0,
        spent: 0,
        firstAt: ord.createdAt,
      };
      prev.count += 1;
      prev.spent += amt;
      if (!prev.addr && addr) prev.addr = addr;
      if (ord.createdAt && (!prev.firstAt || ord.createdAt < prev.firstAt)) {
        prev.firstAt = ord.createdAt;
      }
      byEmail.set(email, prev);
    }
  }

  const seenEmails = new Set();
  const rows = [];

  for (const c of registered) {
    const emailKey = String(c.email || '').trim().toLowerCase();
    if (emailKey) seenEmails.add(emailKey);
    const uStat = byUid.get(String(c._id));
    const eStat = emailKey ? byEmail.get(emailKey) : null;
    const saved = Array.isArray(c.addresses) ? c.addresses : [];
    const primaryAddr = saved.find((a) => a.isDefault) || saved[0] || uStat?.addr || eStat?.addr || null;
    rows.push([
      String(c._id),
      cleanStr(c.name, 150),
      c.email || '',
      c.phone || '',
      cleanStr(fmtAddress(primaryAddr), 400),
      Math.max(uStat?.count || 0, eStat?.count || 0),
      Math.max(uStat?.spent || 0, eStat?.spent || 0),
      fmtDate(c.createdAt),
    ]);
  }

  for (const [emailKey, g] of byEmail.entries()) {
    if (seenEmails.has(emailKey)) continue;
    rows.push([
      `guest:${emailKey}`,
      cleanStr(g.name, 150),
      g.email || emailKey,
      g.phone || '',
      cleanStr(fmtAddress(g.addr), 400),
      g.count,
      g.spent,
      fmtDate(g.firstAt),
    ]);
  }
  return rows;
}

async function buildCategoriesRows() {
  const categories = await Category.find().sort({ displayOrder: 1, name: 1 }).lean();
  return categories.map((c) => [
    String(c._id),
    cleanStr(c.name, 120),
    cleanStr(c.description, 400),
    c.image || '',
    (c.status || (c.isActive ? 'available' : 'hidden')).replace(/_/g, ' ').toUpperCase(),
    fmtDate(c.createdAt),
  ]);
}

async function buildInventoryRows() {
  const [products, activeOrders] = await Promise.all([
    Product.find().sort({ name: 1 }).lean(),
    Order.find({ orderStatus: { $in: ['placed', 'confirmed', 'packed'] } })
      .select('items')
      .lean(),
  ]);

  const reservedBySku = new Map();
  for (const ord of activeOrders) {
    for (const it of ord.items || []) {
      if (!it.sku) continue;
      reservedBySku.set(it.sku, (reservedBySku.get(it.sku) || 0) + (Number(it.quantity) || 0));
    }
  }

  const rows = [];
  for (const p of products) {
    if (Array.isArray(p.variants) && p.variants.length > 0) {
      for (const v of p.variants) {
        const sku = v.sku || p.sku;
        const avail = Number(v.stock || 0);
        const reserved = reservedBySku.get(sku) || 0;
        const status = avail <= 0 ? 'Out of Stock' : avail <= 5 ? 'Low Stock' : 'In Stock';
        rows.push([
          String(p._id),
          cleanStr(`${p.name} (${v.size}/${v.color})`, 200),
          sku,
          avail,
          reserved,
          status,
          fmtDate(p.updatedAt),
        ]);
      }
    } else {
      const avail = Number(p.totalStock || 0);
      const reserved = reservedBySku.get(p.sku) || 0;
      const status = avail <= 0 ? 'Out of Stock' : avail <= 5 ? 'Low Stock' : 'In Stock';
      rows.push([
        String(p._id),
        cleanStr(p.name, 200),
        p.sku,
        avail,
        reserved,
        status,
        fmtDate(p.updatedAt),
      ]);
    }
  }
  return rows;
}

async function buildCouponsRows() {
  const coupons = await Coupon.find().sort({ createdAt: -1 }).lean();
  return coupons.map((c) => [
    String(c._id),
    c.code,
    cleanStr(c.description, 300),
    c.discountType,
    Number(c.discountValue || 0),
    Number(c.minOrderAmount || 0),
    c.maxDiscountAmount ?? '',
    c.usageLimit ?? 'Unlimited',
    Number(c.usedCount || 0),
    c.expiresAt ? fmtDate(c.expiresAt) : 'No Expiry',
    c.isActive ? 'Yes' : 'No',
    fmtDate(c.updatedAt),
  ]);
}

async function buildOffersRows() {
  const offers = await Offer.find().populate('applicableCategories', 'name').sort({ createdAt: -1 }).lean();
  return offers.map((o) => [
    String(o._id),
    cleanStr(o.title, 180),
    cleanStr(o.subtitle, 300),
    o.badge || '',
    o.discountLabel || '',
    o.couponCode || '',
    (o.applicableCategories || []).map((c) => c.name).filter(Boolean).join(', '),
    fmtDate(o.startDate),
    o.endDate ? fmtDate(o.endDate) : '',
    o.isActive ? 'Yes' : 'No',
    fmtDate(o.updatedAt),
  ]);
}

async function buildBannersRows() {
  const banners = await Banner.find().sort({ displayOrder: 1, createdAt: -1 }).lean();
  return banners.map((b) => [
    String(b._id),
    cleanStr(b.title, 180),
    cleanStr(b.subtitle, 300),
    b.badgeText || '',
    b.placement || 'hero',
    b.ctaText || '',
    b.ctaLink || '',
    b.imageDesktop || '',
    Number(b.displayOrder || 0),
    b.isActive ? 'Yes' : 'No',
    fmtDate(b.updatedAt),
  ]);
}

async function buildHomepageRows() {
  const settings = await SiteSettings.findOne({ key: 'global' }).lean();
  if (!settings) return [];
  const updated = fmtDate(settings.updatedAt);
  const hs = settings.homepageSections || {};
  const sc = settings.shippingConfig || {};
  const ci = settings.contactInfo || {};
  const ep = settings.exchangePolicy || {};

  return [
    ['store_name', 'Store Name', settings.storeName || 'REDVEIN', updated],
    ['tagline', 'Tagline', settings.tagline || '', updated],
    ['announcement', 'Announcement Bar', `${settings.announcementEnabled ? 'Enabled' : 'Hidden'} | ${settings.announcementText || ''}`, updated],
    ['section_hero', 'Show Hero Section', hs.showHero !== false ? 'Shown' : 'Hidden', updated],
    ['section_categories', 'Show Categories Section', hs.showCategories !== false ? 'Shown' : 'Hidden', updated],
    ['section_new_arrivals', 'Show New Arrivals Section', hs.showNewArrivals !== false ? 'Shown' : 'Hidden', updated],
    ['section_offers', 'Show Offers Section', hs.showOffers !== false ? 'Shown' : 'Hidden', updated],
    ['section_best_sellers', 'Show Best Sellers Section', hs.showBestSellers !== false ? 'Shown' : 'Hidden', updated],
    ['section_mid_banner', 'Show Mid Banner Section', hs.showMidBanner !== false ? 'Shown' : 'Hidden', updated],
    ['section_editorial', 'Show Our Story Editorial', hs.showEditorial !== false ? 'Shown' : 'Hidden', updated],
    ['section_unisex', 'Show Unisex Nav Section', hs.showUnisex ? 'Shown' : 'Hidden', updated],
    ['shipping_threshold', 'Free Shipping Threshold (INR)', Number(sc.freeShippingThreshold ?? 1999), updated],
    ['shipping_fee', 'Standard Shipping Fee (INR)', Number(sc.standardShippingFee ?? 99), updated],
    ['exchange_policy', 'Exchange Policy Headline', ep.headline || '', updated],
    ['contact_email', 'Contact Email', ci.email || '', updated],
    ['contact_phone', 'Contact Phone', ci.phone || '', updated],
    ['contact_address', 'Studio Address', ci.address || '', updated],
  ];
}

async function buildReviewsRows() {
  const reviews = await Review.find().populate('product', 'name').sort({ createdAt: -1 }).lean();
  return reviews.map((r) => [
    String(r._id),
    cleanStr(r.product?.name || 'Product', 160),
    cleanStr(r.userName, 120),
    Number(r.rating || 0),
    cleanStr(r.title, 200),
    cleanStr(r.comment, 500),
    r.isVerifiedBuyer ? 'Yes' : 'No',
    r.isApproved ? 'Approved' : 'Pending',
    cleanStr(r.adminReply, 400),
    fmtDate(r.createdAt),
  ]);
}

async function buildEnquiriesRows() {
  const enquiries = await Enquiry.find().sort({ createdAt: -1 }).lean();
  return enquiries.map((e) => [
    String(e._id),
    cleanStr(e.name, 120),
    e.email || '',
    e.phone || '',
    cleanStr(e.subject, 200),
    cleanStr(e.message, 600),
    e.source === 'chatbot' ? 'Chatbot' : 'Contact Form',
    (e.status || 'new').replace(/_/g, ' ').toUpperCase(),
    cleanStr(e.adminNotes, 400),
    fmtDate(e.createdAt),
  ]);
}

async function buildChatbotRows() {
  const settings = await SiteSettings.findOne({ key: 'global' }).lean();
  const cfg = settings?.chatbotConfig || {};
  const updated = fmtDate(settings?.updatedAt);
  const rows = [
    ['cfg_status', 'Config', 'Chatbot Enabled', cfg.enabled !== false ? 'Yes' : 'No', '', updated],
    ['cfg_name', 'Config', 'Bot Name', cfg.botName || 'REDVEIN CONCIERGE', '', updated],
    ['cfg_welcome', 'Config', 'Welcome Message', cleanStr(cfg.welcomeMessage, 400), '', updated],
    ['cfg_prompts', 'Config', 'Quick Prompts', (cfg.quickPrompts || []).join(' | '), '', updated],
  ];

  for (const faq of cfg.customFaqs || []) {
    rows.push([
      `faq_${String(faq._id || faq.question)}`,
      'Custom FAQ',
      cleanStr(faq.question, 250),
      cleanStr(faq.answer, 500),
      (faq.keywords || []).join(', '),
      faq.isActive !== false ? 'Active' : 'Inactive',
    ]);
  }
  return rows;
}

async function buildEscalationsRows() {
  const items = await Enquiry.find({ source: 'chatbot' }).sort({ createdAt: -1 }).lean();
  return items.map((e) => [
    String(e._id),
    cleanStr(e.name, 120),
    e.email || '',
    e.phone || '',
    cleanStr(e.subject, 200),
    cleanStr(e.message, 600),
    (e.status || 'new').replace(/_/g, ' ').toUpperCase(),
    cleanStr(e.adminNotes, 400),
    fmtDate(e.createdAt),
  ]);
}

const SCOPE_BUILDERS = {
  products: buildProductsRows,
  orders: buildOrdersRows,
  customers: buildCustomersRows,
  categories: buildCategoriesRows,
  inventory: buildInventoryRows,
  coupons: buildCouponsRows,
  offers: buildOffersRows,
  banners: buildBannersRows,
  homepage: buildHomepageRows,
  reviews: buildReviewsRows,
  enquiries: buildEnquiriesRows,
  chatbot: buildChatbotRows,
  escalations: buildEscalationsRows,
};

async function recordSyncOutcome({ status, lastError = '', tabCounts = null, scope = 'all' }) {
  try {
    const existing = await GoogleSheetSyncState.findOne({ key: 'global' }).lean();
    const prevTabCounts = existing?.tabCounts && typeof existing.tabCounts === 'object' ? existing.tabCounts : {};
    const mergedTabs = tabCounts ? { ...prevTabCounts, ...tabCounts } : prevTabCounts;

    const update = {
      spreadsheetId: getSpreadsheetId(),
      status,
      lastAttemptAt: new Date(),
      lastError: lastError || '',
      tabCounts: mergedTabs,
    };

    if (status === 'connected') {
      update.lastSyncAt = new Date();
    }

    const ops = { $set: update };
    if (lastError) {
      ops.$push = {
        recentErrors: {
          $each: [{ scope, message: lastError, timestamp: new Date() }],
          $position: 0,
          $slice: 10,
        },
      };
    }

    await GoogleSheetSyncState.findOneAndUpdate({ key: 'global' }, ops, {
      upsert: true,
      returnDocument: 'after',
    });
  } catch (dbErr) {
    console.error('[GoogleSheets] Failed to persist sync state:', dbErr.message);
  }
}

async function runSyncScopes(scopes) {
  const creds = parseServiceAccountCredentials();
  if (!creds) {
    await recordSyncOutcome({
      status: 'unconfigured',
      lastError:
        'Google Service Account credentials not configured on server (set GOOGLE_SERVICE_ACCOUNT_JSON or GOOGLE_SERVICE_ACCOUNT_EMAIL + GOOGLE_PRIVATE_KEY).',
    });
    return { synced: false, reason: 'unconfigured' };
  }

  const normalizedScopes = [
    ...new Set(
      (Array.isArray(scopes) ? scopes : [scopes]).filter((s) => Boolean(SCOPE_BUILDERS[s]))
    ),
  ];
  if (normalizedScopes.length === 0) return { synced: true, results: {} };

  try {
    const { byLower } = await resolveSpreadsheetTabMap(creds);
    const results = {};
    const tabCounts = {};

    for (const scope of normalizedScopes) {
      const cfg = TAB_CONFIGS[scope];
      const tabInfo = await ensureTabExists(creds, byLower, cfg.preferredTitle);
      const rows = await SCOPE_BUILDERS[scope]();
      const summary = await reconcileTab(creds, tabInfo, cfg, rows);
      results[scope] = summary;
      tabCounts[tabInfo.title] = summary.totalRows;
    }

    await recordSyncOutcome({ status: 'connected', lastError: '', tabCounts });
    return { synced: true, results };
  } catch (err) {
    console.error('[GoogleSheets] Sync error:', err.message);
    await recordSyncOutcome({
      status: 'error',
      lastError: err.message,
      scope: normalizedScopes.join(','),
    });
    return { synced: false, error: err.message };
  }
}

/**
 * Enqueue one or more domain sync scopes asynchronously (non-blocking).
 * Coalesces rapid simultaneous updates into a serialized background run.
 */
function queueSync(scopes = ['all']) {
  const list = Array.isArray(scopes) ? scopes : [scopes];
  for (const s of list) {
    if (s === 'all') {
      ALL_SCOPES.forEach((k) => pendingScopes.add(k));
    } else if (SCOPE_BUILDERS[s]) {
      pendingScopes.add(s);
    }
  }

  if (queueScheduled || pendingScopes.size === 0) return;
  queueScheduled = true;

  setTimeout(() => {
    const batch = [...pendingScopes];
    pendingScopes.clear();
    queueScheduled = false;
    queueChain = queueChain
      .then(() => runSyncScopes(batch))
      .catch((err) => {
        console.error('[GoogleSheets] Queue failure:', err.message);
      });
  }, 250);
}

async function syncAllNow() {
  return new Promise((resolve) => {
    queueChain = queueChain.then(async () => {
      const res = await runSyncScopes(ALL_SCOPES);
      resolve(res);
    });
  });
}

async function getIntegrationStatus({ verifyRemote = false } = {}) {
  const creds = parseServiceAccountCredentials();
  let state = await GoogleSheetSyncState.findOne({ key: 'global' }).lean();
  if (!state) {
    state = (
      await GoogleSheetSyncState.create({
        key: 'global',
        spreadsheetId: getSpreadsheetId(),
        status: creds ? 'connected' : 'unconfigured',
      })
    ).toObject();
  }

  let remoteMeta = null;
  let liveError = state.lastError || '';
  let liveStatus = creds ? state.status || 'connected' : 'unconfigured';

  if (verifyRemote && creds) {
    try {
      const meta = await resolveSpreadsheetTabMap(creds);
      remoteMeta = {
        spreadsheetTitle: meta.spreadsheetTitle,
        tabs: [...meta.byLower.values()].map((t) => t.title),
      };
      liveStatus = 'connected';
      liveError = '';
      await recordSyncOutcome({ status: 'connected', lastError: '' });
    } catch (err) {
      liveStatus = 'error';
      liveError = err.message;
      await recordSyncOutcome({ status: 'error', lastError: err.message, scope: 'status_check' });
    }
    state = await GoogleSheetSyncState.findOne({ key: 'global' }).lean();
  }

  return {
    configured: Boolean(creds),
    status: creds ? liveStatus : 'unconfigured',
    spreadsheetId: getSpreadsheetId(),
    spreadsheetUrl: getSpreadsheetUrl(),
    serviceAccountEmail: creds?.clientEmail || '',
    lastSyncAt: state?.lastSyncAt || null,
    lastAttemptAt: state?.lastAttemptAt || null,
    lastError: creds ? liveError : 'Missing Google Service Account credentials in server environment.',
    recentErrors: state?.recentErrors || [],
    tabCounts: state?.tabCounts || {},
    remoteMeta,
    supportedTabs: ALL_SCOPES.map((k) => TAB_CONFIGS[k].preferredTitle),
  };
}

module.exports = {
  DEFAULT_SPREADSHEET_ID,
  DEFAULT_SPREADSHEET_URL,
  TAB_CONFIGS,
  ALL_SCOPES,
  queueSync,
  syncAllNow,
  runSyncScopes,
  getIntegrationStatus,
  __testExports: {
    reconcileTab,
    resolveSpreadsheetTabMap,
    ensureTabExists,
    buildProductsRows,
    buildOrdersRows,
    buildCustomersRows,
    buildCategoriesRows,
    buildInventoryRows,
    parseServiceAccountCredentials,
  },
};
