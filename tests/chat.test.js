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
let createdEnquiryId = null;

test.before(async () => {
  await connectDB();
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}/api`;
});

test.after(async () => {
  if (createdEnquiryId && adminToken) {
    await fetch(`${baseUrl}/enquiries/${createdEnquiryId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    }).catch(() => {});
  }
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

test('1. Chatbot greeting, policies, size guide, and coupons', async () => {
  const greet = await apiReq('/chat/message', {
    method: 'POST',
    body: { message: 'hello' },
  });
  assert.equal(greet.status, 200);
  assert.ok(greet.data.reply);
  assert.ok(Array.isArray(greet.data.quickReplies) && greet.data.quickReplies.length > 0);

  const exchange = await apiReq('/chat/message', {
    method: 'POST',
    body: { message: 'Exchange Policy' },
  });
  assert.equal(exchange.status, 200);
  assert.match(exchange.data.reply, /exchange/i);
  assert.equal(exchange.data.action?.to, '/exchange-policy');

  const sizeGuide = await apiReq('/chat/message', {
    method: 'POST',
    body: { message: 'Size Guide' },
  });
  assert.equal(sizeGuide.status, 200);
  assert.match(sizeGuide.data.reply, /240 GSM|420 GSM/i);

  const payment = await apiReq('/chat/message', {
    method: 'POST',
    body: { message: 'Do you support COD?' },
  });
  assert.equal(payment.status, 200);
  assert.match(payment.data.reply, /Razorpay|Cash on Delivery/i);

  const coupons = await apiReq('/chat/message', {
    method: 'POST',
    body: { message: 'Active Coupons' },
  });
  assert.equal(coupons.status, 200);
  assert.ok(coupons.data.reply);
});

test('2. Chatbot product search & recommendations', async () => {
  const bestSellers = await apiReq('/chat/message', {
    method: 'POST',
    body: { message: 'Best Sellers' },
  });
  assert.equal(bestSellers.status, 200);
  assert.ok(Array.isArray(bestSellers.data.products));
  assert.ok(bestSellers.data.products.length > 0);
  assert.ok(bestSellers.data.products[0].slug);

  const search = await apiReq('/chat/message', {
    method: 'POST',
    body: { message: 'Show me oversized tees under 3000' },
  });
  assert.equal(search.status, 200);
  assert.ok(search.data.reply);
});

test('3. Chatbot order tracking & privacy checks', async () => {
  const guestPrompt = await apiReq('/chat/message', {
    method: 'POST',
    body: { message: 'Track My Order' },
  });
  assert.equal(guestPrompt.status, 200);
  assert.equal(guestPrompt.data.action?.type, 'order_lookup');

  const custLogin = await apiReq('/auth/login', {
    method: 'POST',
    body: { email: 'arjun@example.com', password: 'Customer@123' },
  });
  assert.equal(custLogin.status, 200);
  customerToken = custLogin.data.token;

  const custOrders = await apiReq('/chat/message', {
    method: 'POST',
    body: { message: 'Track My Order' },
    token: customerToken,
  });
  assert.equal(custOrders.status, 200);
  assert.ok(custOrders.data.reply);
});

test('4. Chatbot support escalation & admin management RBAC', async () => {
  const supportPrompt = await apiReq('/chat/message', {
    method: 'POST',
    body: { message: 'Talk to Support' },
  });
  assert.equal(supportPrompt.status, 200);
  assert.equal(supportPrompt.data.action?.type, 'support_form');

  const escalate = await apiReq('/chat/escalate', {
    method: 'POST',
    body: {
      name: 'Chat Test User',
      email: 'chattest@example.com',
      subject: 'Size exchange help',
      message: 'Need help exchanging M to L',
    },
  });
  assert.equal(escalate.status, 201);
  assert.equal(escalate.data.enquiry.source, 'chatbot');
  createdEnquiryId = escalate.data.enquiry._id;

  const forbidden = await apiReq('/chat/admin', { token: customerToken });
  assert.equal(forbidden.status, 403);

  const admLogin = await apiReq('/auth/admin-login', {
    method: 'POST',
    body: { email: 'admin@rawform.in', password: 'Admin@123' },
  });
  assert.equal(admLogin.status, 200);
  adminToken = admLogin.data.token;

  const adminStats = await apiReq('/chat/admin', { token: adminToken });
  assert.equal(adminStats.status, 200);
  assert.ok(adminStats.data.chatbotConfig);
  assert.ok(adminStats.data.chatbotEnquiriesCount >= 1);
});
