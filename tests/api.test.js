require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const mongoose = require('mongoose');
const connectDB = require('../config/db');
const app = require('../server');

let server;
let baseUrl;
let adminToken = '';
let customerToken = '';
let sampleProduct = null;
let sampleCategory = null;
let createdProductId = null;
let createdOrderId = null;
let createdOrderNumber = '';
let createdEnquiryId = null;

test.before(async () => {
  await connectDB();
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}/api`;
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await mongoose.connection.close();
});

async function apiReq(path, { method = 'GET', body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data };
}

test('1. Health check & dynamic storefront bootstrap', async () => {
  const health = await apiReq('/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.status, 'ok');

  const [settings, cats, banners, offers, prods] = await Promise.all([
    apiReq('/settings'),
    apiReq('/categories'),
    apiReq('/banners'),
    apiReq('/offers'),
    apiReq('/products?limit=20'),
  ]);

  assert.equal(settings.status, 200);
  assert.ok(settings.data.settings.storeName);
  assert.ok(cats.data.categories.length >= 5);
  assert.ok(banners.data.banners.length >= 2);
  assert.ok(offers.data.offers.length >= 1);
  assert.ok(prods.data.products.length >= 10);

  sampleCategory = cats.data.categories[0];
  sampleProduct = prods.data.products[0];
});

test('2. Product detail, search & multi-filter endpoints', async () => {
  const detail = await apiReq(`/products/${sampleProduct.slug}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.data.product._id, sampleProduct._id);

  const facets = await apiReq('/products/filters');
  assert.equal(facets.status, 200);
  assert.ok(Array.isArray(facets.data.sizes) && facets.data.sizes.length > 0);
  assert.ok(Array.isArray(facets.data.colorFamilies) && facets.data.colorFamilies.length > 0);

  const filtered = await apiReq(
    `/products?category=${sampleCategory.slug}&inStock=true&isNewArrival=true&sort=price_asc`
  );
  assert.equal(filtered.status, 200);
  assert.ok(Array.isArray(filtered.data.products));

  const searchCases = [
    { q: 'Black', min: 2 },
    { q: 'T-shirts', min: 3 },
    { q: 'T shirts', min: 3 },
    { q: 'Black T-shirts', min: 1 },
    { q: 'White Oversized T-shirts', min: 1 },
    { q: 'Beige T-shirts', min: 1 },
    { q: 'Black T-shirts – Size M', min: 1 },
    { q: 'Products under ₹999', min: 1 },
    { q: 'track pants', min: 1 },
    { q: 'bottom wear', min: 1 },
    { q: 'RFBW011-OBS-28', min: 1 },
    { q: 'rfts001', min: 1 },
    { q: 'obdsidian', min: 1 },
    { q: 'ovrsized te', min: 1 },
  ];
  for (const sc of searchCases) {
    const res = await apiReq(`/products?search=${encodeURIComponent(sc.q)}&sort=relevance`);
    assert.equal(res.status, 200);
    assert.ok(res.data.total >= sc.min, `Expected matches for search "${sc.q}", got ${res.data.total}`);
  }

  const greyMenTrackPants = await apiReq('/products?search=Grey%20Track%20Pants&gender=men');
  assert.equal(greyMenTrackPants.status, 200);
  assert.equal(greyMenTrackPants.data.total, 0);

  const womenRes = await apiReq('/products?gender=women');
  assert.equal(womenRes.status, 200);
  assert.ok(womenRes.data.total >= 1);
  assert.ok(womenRes.data.products.every((p) => p.gender === 'women'));

  const menRes = await apiReq('/products?gender=men');
  assert.equal(menRes.status, 200);
  assert.ok(menRes.data.total >= 1);
  assert.ok(menRes.data.products.every((p) => p.gender === 'men'));

  const combinedMulti = await apiReq('/products?color=Black,White&size=M&maxPrice=1600&inStock=true');
  assert.equal(combinedMulti.status, 200);
  assert.ok(combinedMulti.data.total >= 2);

  const noMatch = await apiReq('/products?search=xyznonexistent123');
  assert.equal(noMatch.status, 200);
  assert.equal(noMatch.data.total, 0);
});

test('3. Authentication & role-based access control', async () => {
  const custLogin = await apiReq('/auth/login', {
    method: 'POST',
    body: { email: 'arjun@example.com', password: 'Customer@123' },
  });
  assert.equal(custLogin.status, 200);
  assert.ok(custLogin.data.token);
  customerToken = custLogin.data.token;

  // Customer should be blocked from admin dashboard
  const forbidden = await apiReq('/admin/dashboard', { token: customerToken });
  assert.equal(forbidden.status, 403);

  const admLogin = await apiReq('/auth/admin-login', {
    method: 'POST',
    body: { email: 'admin@redvein.in', password: 'Admin@123' },
  });
  assert.equal(admLogin.status, 200);
  assert.equal(admLogin.data.user.role, 'admin');
  adminToken = admLogin.data.token;

  // Forgot Password -> Reset Password flow
  const forgot = await apiReq('/auth/forgot-password', {
    method: 'POST',
    body: { email: 'kabir@example.com' },
  });
  assert.equal(forgot.status, 200);
  assert.ok(forgot.data.devResetCode);

  const reset = await apiReq('/auth/reset-password', {
    method: 'POST',
    body: {
      email: 'kabir@example.com',
      code: forgot.data.devResetCode,
      newPassword: 'Customer@123',
    },
  });
  assert.equal(reset.status, 200);
});

test('4. Coupon validation & Guest Razorpay + COD checkout + Order Tracking + Cancellation', async () => {
  const couponRes = await apiReq('/coupons/validate', {
    method: 'POST',
    body: { code: 'RAW10', subtotal: 2500 },
  });
  assert.equal(couponRes.status, 200);
  assert.equal(couponRes.data.discountAmount, 250);

  const variant = sampleProduct.variants.find((v) => v.stock >= 2);
  assert.ok(variant, 'Sample product must have a variant with stock >= 2');
  const initialStock = variant.stock;

  const cartItems = [
    {
      productId: sampleProduct._id,
      size: variant.size,
      color: variant.color,
      quantity: 1,
    },
  ];

  // COD must be rejected (not available)
  const codAttempt = await apiReq('/orders/cod', {
    method: 'POST',
    body: { items: cartItems },
  });
  assert.equal(codAttempt.status, 400);

  // Create Razorpay order
  const rzpCreate = await apiReq('/orders/razorpay/create-order', {
    method: 'POST',
    body: { items: cartItems, couponCode: 'RAW10' },
  });
  assert.equal(rzpCreate.status, 200);
  assert.ok(rzpCreate.data.razorpayOrder.id);

  // Verify Razorpay & place Guest Order
  const rzpVerify = await apiReq('/orders/razorpay/verify', {
    method: 'POST',
    body: {
      items: cartItems,
      couponCode: 'RAW10',
      customerName: 'Test Guest Buyer',
      customerEmail: 'guest@test.in',
      customerPhone: '+91 90000 11111',
      shippingAddress: {
        fullName: 'Test Guest Buyer',
        phone: '+91 90000 11111',
        line1: '123 Test Street',
        city: 'Mumbai',
        state: 'Maharashtra',
        pincode: '400001',
      },
      razorpayOrderId: rzpCreate.data.razorpayOrder.id,
      razorpayPaymentId: 'pay_test_integration_001',
      razorpaySignature: 'demo_sig',
      demoMode: true,
    },
  });
  assert.equal(rzpVerify.status, 201);
  assert.equal(rzpVerify.data.order.paymentStatus, 'paid');
  createdOrderId = rzpVerify.data.order._id;
  createdOrderNumber = rzpVerify.data.order.orderNumber;

  // Verify stock was deducted
  const afterBuy = await apiReq(`/products/${sampleProduct.slug}`);
  const afterVar = afterBuy.data.product.variants.find((v) => v.sku === variant.sku);
  assert.equal(afterVar.stock, initialStock - 1);

  // Track order as guest with email
  const track = await apiReq(`/orders/track/${createdOrderNumber}?email=guest@test.in`);
  assert.equal(track.status, 200);
  assert.equal(track.data.order.orderNumber, createdOrderNumber);

  // Cancel guest order and verify stock restored
  const cancel = await apiReq(`/orders/${createdOrderId}/cancel`, {
    method: 'POST',
    body: { email: 'guest@test.in', reason: 'Integration test cleanup' },
  });
  assert.equal(cancel.status, 200);
  assert.equal(cancel.data.order.orderStatus, 'cancelled');

  const afterCancel = await apiReq(`/products/${sampleProduct.slug}`);
  const restoredVar = afterCancel.data.product.variants.find((v) => v.sku === variant.sku);
  assert.equal(restoredVar.stock, initialStock);
});

test('5. Admin Product CRUD, Dashboard KPIs, Reports, and Contact Enquiry workflow', async () => {
  // Admin Dashboard & Reports
  const dash = await apiReq('/admin/dashboard', { token: adminToken });
  assert.equal(dash.status, 200);
  assert.ok(dash.data.kpis.totalProducts >= 10);
  assert.ok(typeof dash.data.kpis.pendingOrders === 'number');
  assert.ok(typeof dash.data.kpis.completedOrders === 'number');
  assert.ok(Array.isArray(dash.data.salesAnalytics?.daily));
  assert.ok(Array.isArray(dash.data.salesAnalytics?.monthly));
  assert.ok(Array.isArray(dash.data.topCategories));
  assert.ok(Array.isArray(dash.data.customerGrowth));
  assert.ok(Array.isArray(dash.data.notifications));

  const reports = await apiReq('/admin/reports', { token: adminToken });
  assert.equal(reports.status, 200);
  assert.ok(Array.isArray(reports.data.categoryRevenue));

  const ordersList = await apiReq('/orders?status=all&search=%2B91', { token: adminToken });
  assert.equal(ordersList.status, 200);
  assert.ok(Array.isArray(ordersList.data.orders));

  // Admin Create -> Searchable Immediately -> Delete Product
  const uniqueSku = `RF-TEST-${Date.now()}`;
  const uniqueVarSku = `RF-TST-M-${Date.now()}`;
  const createProd = await apiReq('/products', {
    method: 'POST',
    token: adminToken,
    body: {
      name: 'TEST ARCHIVE TEE',
      sku: uniqueSku,
      category: sampleCategory._id,
      price: 1999,
      discountPrice: 1499,
      description: 'Integration test product',
      images: [{ url: '/uploads/catalog/tee-black.jpg', alt: 'Test' }],
      colors: [{ name: 'Black', hex: '#000000' }],
      variants: [{ size: 'M', color: 'Black', sku: uniqueVarSku, stock: 5 }],
    },
  });
  assert.equal(createProd.status, 201);
  createdProductId = createProd.data.product._id;

  const findNewBySku = await apiReq(`/products?search=${encodeURIComponent(uniqueVarSku)}`);
  assert.equal(findNewBySku.status, 200);
  assert.ok(findNewBySku.data.products.some((p) => p._id === createdProductId));

  const delProd = await apiReq(`/products/${createdProductId}`, {
    method: 'DELETE',
    token: adminToken,
  });
  assert.equal(delProd.status, 200);

  // Dynamic Category Sections (Men / Women / Unisex) + Unisex Product Filtering -> Cleanup
  const catSlug = `unisex-test-cat-${Date.now()}`;
  const createCat = await apiReq('/categories', {
    method: 'POST',
    token: adminToken,
    body: {
      name: `Unisex Test Drop ${Date.now()}`,
      slug: catSlug,
      sections: ['unisex'],
      status: 'available',
    },
  });
  assert.equal(createCat.status, 201);
  assert.deepEqual(createCat.data.category.sections, ['unisex']);
  const tempCatId = createCat.data.category._id;

  const updCat = await apiReq(`/categories/${tempCatId}`, {
    method: 'PUT',
    token: adminToken,
    body: { name: `Unisex Edited ${Date.now()}`, sections: ['unisex', 'women'] },
  });
  assert.equal(updCat.status, 200);
  assert.deepEqual(updCat.data.category.sections, ['unisex', 'women']);

  const unisexCatsRes = await apiReq('/categories?section=unisex');
  assert.equal(unisexCatsRes.status, 200);
  assert.ok(unisexCatsRes.data.categories.some((c) => c._id === tempCatId));

  const menCatsRes = await apiReq('/categories?section=men');
  assert.equal(menCatsRes.status, 200);
  assert.ok(!menCatsRes.data.categories.some((c) => c._id === tempCatId));

  const unisexProdSku = `RF-UNI-${Date.now()}`;
  const createUnisexProd = await apiReq('/products', {
    method: 'POST',
    token: adminToken,
    body: {
      name: 'UNISEX ARCHIVE HOODIE TEST',
      sku: unisexProdSku,
      category: tempCatId,
      gender: 'unisex',
      price: 2499,
      description: 'Unisex integration test item',
      images: [{ url: '/uploads/catalog/tee-black.jpg', alt: 'Unisex Test' }],
      colors: [{ name: 'Black', hex: '#0E0E0E' }],
      variants: [{ size: 'L', color: 'Black', sku: `${unisexProdSku}-L`, stock: 4 }],
    },
  });
  assert.equal(createUnisexProd.status, 201);
  const tempUnisexProdId = createUnisexProd.data.product._id;

  const unisexList = await apiReq(`/products?gender=unisex&category=${encodeURIComponent(catSlug)}`);
  assert.equal(unisexList.status, 200);
  assert.ok(unisexList.data.products.some((p) => p._id === tempUnisexProdId));

  const delUnisexProd = await apiReq(`/products/${tempUnisexProdId}`, {
    method: 'DELETE',
    token: adminToken,
  });
  assert.equal(delUnisexProd.status, 200);

  const delCat = await apiReq(`/categories/${tempCatId}`, {
    method: 'DELETE',
    token: adminToken,
  });
  assert.equal(delCat.status, 200);

  // Contact Enquiry Public Submit -> Admin Resolve -> Delete
  const enqCreate = await apiReq('/enquiries', {
    method: 'POST',
    body: {
      name: 'Test Customer',
      email: 'enquiry@test.in',
      subject: 'Sizing question',
      message: 'Testing enquiry API',
    },
  });
  assert.equal(enqCreate.status, 201);
  createdEnquiryId = enqCreate.data.enquiry._id;

  const enqUpd = await apiReq(`/enquiries/${createdEnquiryId}`, {
    method: 'PUT',
    token: adminToken,
    body: { status: 'resolved', adminNotes: 'Replied via test' },
  });
  assert.equal(enqUpd.status, 200);
  assert.equal(enqUpd.data.enquiry.status, 'resolved');

  const enqDel = await apiReq(`/enquiries/${createdEnquiryId}`, {
    method: 'DELETE',
    token: adminToken,
  });
  assert.equal(enqDel.status, 200);
});
