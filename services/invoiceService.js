const fs = require('node:fs');
const path = require('node:path');
const PDFDocument = require('pdfkit');
const Invoice = require('../models/Invoice');
const InvoiceCounter = require('../models/InvoiceCounter');
const Order = require('../models/Order');
const SiteSettings = require('../models/SiteSettings');

const SYNCOPATE_FONT_PATH = path.join(__dirname, '..', 'assets', 'fonts', 'Syncopate-Bold.ttf');

const inFlightInvoiceLocks = new Map();

function extractWhatsappDisplay(contactInfo = {}) {
  const raw = String(contactInfo.whatsapp || '').trim();
  const digits = raw.replace(/\D/g, '');
  if (digits.length >= 10) {
    if (digits.startsWith('91') && digits.length === 12) {
      return `+91 ${digits.slice(2)}`;
    }
    return `+${digits}`;
  }
  const phone = String(contactInfo.phone || '').trim();
  return phone || '+91 9677493165';
}

function isOrderEligibleForInvoice(order) {
  if (!order) return false;
  if (['cancelled', 'returned'].includes(order.orderStatus)) return false;
  return order.paymentStatus === 'paid';
}

function fmtDate(val) {
  if (!val) return '-';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
}

function fmtPdfMoney(amount) {
  const num = Number(amount || 0);
  return `Rs. ${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

async function allocateSequentialInvoiceNumber() {
  const istYear = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
  }).format(new Date());
  const counterKey = `RV-${istYear}`;
  const counter = await InvoiceCounter.findOneAndUpdate(
    { _id: counterKey },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after' }
  );
  return `${counterKey}-${String(counter.seq).padStart(4, '0')}`;
}

async function syncOrderInvoiceSummary(order, invoice) {
  if (!order || !invoice) return;
  const needsUpdate =
    String(order.invoice || '') !== String(invoice._id) ||
    order.invoiceNumber !== invoice.invoiceNumber ||
    order.invoiceStatus !== invoice.status ||
    Boolean(order.invoiceGenerationError);

  if (needsUpdate) {
    await Order.findByIdAndUpdate(order._id, {
      invoice: invoice._id,
      invoiceNumber: invoice.invoiceNumber,
      invoiceStatus: invoice.status,
      invoiceIssuedAt: invoice.issuedAt,
      invoiceGenerationError: '',
    });
  }
}

async function createInvoiceSnapshot(order) {
  const settings = await SiteSettings.findOne({ key: 'global' }).lean();
  const contact = settings?.contactInfo || {};
  const invoiceNumber = await allocateSequentialInvoiceNumber();

  const items = (order.items || []).map((item) => {
    const qty = Math.max(1, Number(item.quantity) || 1);
    const price = Number(item.price || 0);
    return {
      product: item.product || null,
      name: item.name || 'Item',
      sku: item.sku || '',
      size: item.size || '',
      color: item.color || '',
      price,
      quantity: qty,
      lineTotal: Number((price * qty).toFixed(2)),
    };
  });

  const addr = order.shippingAddress || {};
  const issuedAt = new Date();

  const payload = {
    invoiceNumber,
    order: order._id,
    orderNumber: order.orderNumber,
    user: order.user || null,
    status: 'issued',
    issuedAt,
    isNonGst: true,
    storeDetails: {
      name: settings?.storeName || 'REDVEIN',
      address: contact.address || 'Pudukkottai, Tamil Nadu, India',
      email: contact.email || 'redvein.co@gmail.com',
      whatsapp: extractWhatsappDisplay(contact),
    },
    customer: {
      name: addr.fullName || order.customerName || 'Customer',
      email: order.customerEmail || '',
      phone: order.customerPhone || addr.phone || '',
      shippingAddress: {
        fullName: addr.fullName || order.customerName || '',
        phone: addr.phone || order.customerPhone || '',
        line1: addr.line1 || '',
        line2: addr.line2 || '',
        city: addr.city || '',
        state: addr.state || '',
        pincode: addr.pincode || '',
        country: addr.country || 'India',
      },
    },
    items,
    pricing: {
      subtotal: Number(order.subtotal || 0),
      discountAmount: Number(order.discountAmount || 0),
      couponCode: order.couponCode || '',
      shippingFee: Number(order.shippingFee || 0),
      taxAmount: Number(order.taxAmount || 0),
      totalAmount: Number(order.totalAmount || 0),
    },
    payment: {
      method: order.paymentMethod || 'razorpay',
      status: order.paymentStatus || 'paid',
      razorpayOrderId: order.razorpayOrderId || '',
      razorpayPaymentId: order.razorpayPaymentId || '',
    },
    exchangePolicyNote:
      'Need a different size? Request an exchange within 7 days of delivery from My Account → Orders.',
    statusHistory: [
      {
        status: 'issued',
        note: `Invoice ${invoiceNumber} issued for order ${order.orderNumber}`,
        changedAt: issuedAt,
      },
    ],
  };

  try {
    return await Invoice.create(payload);
  } catch (err) {
    if (err?.code === 11000) {
      const winner = await Invoice.findOne({ order: order._id });
      if (winner) return winner;
    }
    throw err;
  }
}

/**
 * Atomically ensures at most one invoice exists per order (safe against concurrent calls & retries).
 */
async function ensureInvoiceForOrder(orderOrId, { allowGenerate = true } = {}) {
  const orderId = String(orderOrId?._id || orderOrId || '');
  if (!orderId) {
    throw Object.assign(new Error('Invalid order ID'), { statusCode: 400 });
  }

  if (inFlightInvoiceLocks.has(orderId)) {
    return inFlightInvoiceLocks.get(orderId);
  }

  const workPromise = (async () => {
    const order = await Order.findById(orderId);
    if (!order) {
      throw Object.assign(new Error('Order not found'), { statusCode: 404 });
    }

    const existing = await Invoice.findOne({ order: order._id });
    if (existing) {
      await syncOrderInvoiceSummary(order, existing);
      return { invoice: existing, created: false };
    }

    if (!allowGenerate) {
      return { invoice: null, created: false };
    }

    if (!isOrderEligibleForInvoice(order)) {
      return {
        invoice: null,
        created: false,
        ineligible: true,
        reason:
          order.paymentStatus !== 'paid'
            ? 'Invoice cannot be generated until payment is completed.'
            : 'Invoice cannot be generated for cancelled or unpaid orders.',
      };
    }

    try {
      const created = await createInvoiceSnapshot(order);
      await syncOrderInvoiceSummary(order, created);
      return { invoice: created, created: true };
    } catch (err) {
      await Order.findByIdAndUpdate(order._id, {
        invoiceGenerationError: err.message || 'Invoice generation failed',
      }).catch(() => {});
      throw err;
    }
  })();

  inFlightInvoiceLocks.set(orderId, workPromise);
  try {
    return await workPromise;
  } finally {
    inFlightInvoiceLocks.delete(orderId);
  }
}

/**
 * Keeps an existing invoice in sync with order cancellations or refunds without ever deleting or recreating it.
 * Also auto-generates an invoice if an admin confirms payment on an eligible unpaid order.
 */
async function syncInvoiceWithOrderLifecycle(order, reasonNote = '') {
  if (!order?._id) return null;
  const existing = await Invoice.findOne({ order: order._id });

  if (!existing) {
    if (!isOrderEligibleForInvoice(order)) {
      return null;
    }
    try {
      const { invoice } = await ensureInvoiceForOrder(order._id, { allowGenerate: true });
      return invoice;
    } catch (err) {
      console.error(`[Invoice] Auto-sync failed for ${order.orderNumber}:`, err.message);
      return null;
    }
  }

  let nextStatus = 'issued';
  if (order.paymentStatus === 'refunded') {
    nextStatus = 'refunded';
  } else if (['cancelled', 'returned'].includes(order.orderStatus)) {
    nextStatus = 'cancelled';
  }

  let changed = false;
  if (existing.status !== nextStatus) {
    existing.status = nextStatus;
    existing.statusHistory.push({
      status: nextStatus,
      note:
        reasonNote ||
        (nextStatus === 'refunded'
          ? 'Payment marked refunded'
          : nextStatus === 'cancelled'
          ? 'Order cancelled (historical invoice preserved)'
          : 'Invoice restored to active'),
      changedAt: new Date(),
    });
    changed = true;
  }

  if (existing.payment?.status !== order.paymentStatus) {
    existing.payment.status = order.paymentStatus;
    changed = true;
  }

  if (changed) {
    await existing.save();
  }
  await syncOrderInvoiceSummary(order, existing);
  return existing;
}

/**
 * Generates an Obsidian Editorial non-GST PDF matching the finalized Template 1 design.
 */
function generateInvoicePdfBuffer(invoice) {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        margin: 0,
        info: {
          Title: `REDVEIN Invoice ${invoice.invoiceNumber}`,
          Author: 'REDVEIN',
          Subject: `Retail Invoice for Order ${invoice.orderNumber}`,
        },
      });

      const chunks = [];
      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const pageW = doc.page.width; // 595.28
      const pageH = doc.page.height; // 841.89
      const padX = 36;
      const contentW = pageW - padX * 2;
      const DARK = '#0E0E0E';
      const CRIMSON = '#8B0E18';
      const MUTED = '#52525B';
      const BORDER = '#E4E4E7';
      const CARD_BG = '#FAFAFA';

      // 1. Obsidian Header Band (#0E0E0E + #8B0E18 4pt underline)
      const headerH = 92;
      doc.rect(0, 0, pageW, headerH).fill(DARK);
      doc.rect(0, headerH, pageW, 4).fill(CRIMSON);

      // Left brand (exact Syncopate logo font matching BrandWordmark: RED + Crimson V + EIN) + contact (No tagline, WhatsApp included)
      const hasBrandFont = fs.existsSync(SYNCOPATE_FONT_PATH);
      if (hasBrandFont) {
        doc.registerFont('BrandSyncopate', SYNCOPATE_FONT_PATH);
      }
      const brandFont = hasBrandFont ? 'BrandSyncopate' : 'Helvetica-Bold';
      const brandFontSize = hasBrandFont ? 18 : 21;
      doc
        .fillColor('#FAFAFA')
        .font(brandFont)
        .fontSize(brandFontSize)
        .text('RED', padX, 25, { continued: true, characterSpacing: 2 });
      doc.fillColor(CRIMSON).text('V', { continued: true, characterSpacing: 2 });
      doc.fillColor('#FAFAFA').text('EIN', { continued: true, characterSpacing: 2 });
      doc.fillColor('#A1A1AA').font('Helvetica-Bold').fontSize(10).text('®', { characterSpacing: 0 });

      const whatsapp = invoice.storeDetails?.whatsapp || '+91 9677493165';
      const storeEmail = invoice.storeDetails?.email || 'redvein.co@gmail.com';
      const storeCity = invoice.storeDetails?.address || 'Pudukkottai, Tamil Nadu, India';
      doc
        .fillColor('#D4D4D8')
        .font('Helvetica')
        .fontSize(8.5)
        .text(`${storeCity}  •  WhatsApp: ${whatsapp}`, padX, 53);
      doc.fillColor('#A1A1AA').font('Helvetica').fontSize(8).text(storeEmail, padX, 66);

      // Right Invoice metadata
      doc
        .fillColor('#A1A1AA')
        .font('Helvetica-Bold')
        .fontSize(8)
        .text('RETAIL INVOICE (NON-GST)', pageW - padX - 210, 22, { width: 210, align: 'right' });
      doc
        .fillColor('#FFFFFF')
        .font('Helvetica-Bold')
        .fontSize(16)
        .text(invoice.invoiceNumber, pageW - padX - 210, 35, { width: 210, align: 'right' });
      doc
        .fillColor('#D4D4D8')
        .font('Helvetica')
        .fontSize(8.5)
        .text(`Order #${invoice.orderNumber}  •  ${fmtDate(invoice.issuedAt)}`, pageW - padX - 210, 57, {
          width: 210,
          align: 'right',
        });

      // 2. Two Side-by-Side Cards: Billed & Shipped To | Payment & Dispatch
      let curY = headerH + 24;
      const colGap = 14;
      const cardW = (contentW - colGap) / 2;
      const cardH = 110;

      // Left card
      doc.roundedRect(padX, curY, cardW, cardH, 6).fillAndStroke(CARD_BG, BORDER);
      doc
        .fillColor('#71717A')
        .font('Helvetica-Bold')
        .fontSize(8)
        .text('BILLED & SHIPPED TO', padX + 14, curY + 12);

      const addr = invoice.customer?.shippingAddress || {};
      const custName = addr.fullName || invoice.customer?.name || 'Customer';
      doc.fillColor(DARK).font('Helvetica-Bold').fontSize(10.5).text(custName, padX + 14, curY + 26, { width: cardW - 28 });

      const addressLines = [
        [addr.line1, addr.line2].filter(Boolean).join(', '),
        `${addr.city || ''}${addr.city && addr.state ? ', ' : ''}${addr.state || ''}${addr.pincode ? ` - ${addr.pincode}` : ''}`,
        invoice.customer?.phone || addr.phone ? `Phone: ${invoice.customer?.phone || addr.phone}` : '',
        invoice.customer?.email ? `Email: ${invoice.customer.email}` : '',
      ]
        .filter((l) => l && l.trim())
        .join('\n');

      doc
        .fillColor('#3F3F46')
        .font('Helvetica')
        .fontSize(8.5)
        .text(addressLines, padX + 14, curY + 42, { width: cardW - 28, lineGap: 2.2 });

      // Right card
      const rightX = padX + cardW + colGap;
      doc.roundedRect(rightX, curY, cardW, cardH, 6).fillAndStroke(CARD_BG, BORDER);
      doc
        .fillColor('#71717A')
        .font('Helvetica-Bold')
        .fontSize(8)
        .text('PAYMENT & INVOICE STATUS', rightX + 14, curY + 12);

      const paymentMethodLabel = (invoice.payment?.method || 'razorpay') === 'cod' ? 'Cash on Delivery' : 'Razorpay (Online)';
      const payId = invoice.payment?.razorpayPaymentId || '-';
      const payStatus = String(invoice.payment?.status || 'paid').toUpperCase();
      const invStatus = String(invoice.status || 'issued').toUpperCase();

      const rowsMeta = [
        ['Payment Method', paymentMethodLabel],
        ['Payment ID', payId.length > 26 ? `${payId.slice(0, 24)}...` : payId],
        ['Payment Status', payStatus],
        ['Invoice Status', invStatus],
      ];

      rowsMeta.forEach(([label, val], idx) => {
        const ry = curY + 29 + idx * 18;
        if (idx > 0) {
          doc.moveTo(rightX + 14, ry - 4).lineTo(rightX + cardW - 14, ry - 4).strokeColor('#E4E4E7').lineWidth(0.5).stroke();
        }
        doc.fillColor(MUTED).font('Helvetica').fontSize(8.5).text(label, rightX + 14, ry);

        if (label === 'Payment Status' || label === 'Invoice Status') {
          const isBad = ['CANCELLED', 'REFUNDED', 'FAILED'].includes(val);
          const pillBg = isBad ? '#FEE2E2' : '#DCFCE7';
          const pillFg = isBad ? '#991B1B' : '#166534';
          const pillW = Math.max(46, val.length * 5.6 + 14);
          doc.roundedRect(rightX + cardW - 14 - pillW, ry - 2, pillW, 14, 7).fill(pillBg);
          doc
            .fillColor(pillFg)
            .font('Helvetica-Bold')
            .fontSize(7.5)
            .text(val, rightX + cardW - 14 - pillW, ry + 1.5, { width: pillW, align: 'center' });
        } else {
          doc
            .fillColor(DARK)
            .font('Helvetica-Bold')
            .fontSize(8.5)
            .text(val, rightX + 110, ry, { width: cardW - 124, align: 'right' });
        }
      });

      // 3. Line Items Table
      curY += cardH + 22;
      const drawTableHeader = (y) => {
        doc.rect(padX, y, contentW, 26).fill('#F4F4F5');
        doc.moveTo(padX, y).lineTo(padX + contentW, y).strokeColor(BORDER).lineWidth(0.75).stroke();
        doc.moveTo(padX, y + 26).lineTo(padX + contentW, y + 26).strokeColor(BORDER).lineWidth(0.75).stroke();

        doc.fillColor('#3F3F46').font('Helvetica-Bold').fontSize(8);
        doc.text('ITEM DESCRIPTION', padX + 12, y + 9, { width: 205 });
        doc.text('VARIANT', padX + 220, y + 9, { width: 105 });
        doc.text('QTY', padX + 330, y + 9, { width: 35, align: 'center' });
        doc.text('UNIT PRICE', padX + 370, y + 9, { width: 70, align: 'right' });
        doc.text('AMOUNT', padX + 445, y + 9, { width: contentW - 457, align: 'right' });
        return y + 26;
      };

      curY = drawTableHeader(curY);

      const items = invoice.items || [];
      items.forEach((it) => {
        if (curY > pageH - 210) {
          doc.addPage();
          curY = 40;
          curY = drawTableHeader(curY);
        }

        const rowH = 38;
        doc.fillColor(DARK).font('Helvetica-Bold').fontSize(9.5).text(String(it.name || 'Item').toUpperCase(), padX + 12, curY + 8, {
          width: 205,
          ellipsis: true,
        });
        doc.fillColor(MUTED).font('Helvetica').fontSize(8).text(`SKU: ${it.sku || '-'}`, padX + 12, curY + 21, { width: 205 });

        doc.fillColor('#3F3F46').font('Helvetica').fontSize(8.5).text(`${it.size || '-'}  •  ${it.color || '-'}`, padX + 220, curY + 13, {
          width: 105,
        });
        doc.fillColor(DARK).font('Helvetica-Bold').fontSize(9).text(String(it.quantity || 1), padX + 330, curY + 13, {
          width: 35,
          align: 'center',
        });
        doc.fillColor('#3F3F46').font('Helvetica').fontSize(9).text(fmtPdfMoney(it.price), padX + 370, curY + 13, {
          width: 70,
          align: 'right',
        });
        doc.fillColor(DARK).font('Helvetica-Bold').fontSize(9).text(fmtPdfMoney(it.lineTotal ?? it.price * it.quantity), padX + 445, curY + 13, {
          width: contentW - 457,
          align: 'right',
        });

        doc.moveTo(padX, curY + rowH).lineTo(padX + contentW, curY + rowH).strokeColor(BORDER).lineWidth(0.5).stroke();
        curY += rowH;
      });

      // Outer left/right border around items section look
      curY += 20;
      if (curY > pageH - 180) {
        doc.addPage();
        curY = 40;
      }

      // 4. Exchange Note (Left) + Totals Summary Card (Right)
      doc.fillColor(DARK).font('Helvetica-Bold').fontSize(9.5).text('Exchange & Support Notes', padX, curY);
      doc
        .fillColor(MUTED)
        .font('Helvetica')
        .fontSize(8.5)
        .text(
          invoice.exchangePolicyNote ||
            'Need a different size? Request an exchange within 7 days of delivery from My Account → Orders.',
          padX,
          curY + 15,
          { width: 255, lineGap: 2.5 }
        );
      doc
        .fillColor(DARK)
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .text(`WhatsApp Support: ${whatsapp}`, padX, curY + 50);

      const sumW = 225;
      const sumX = pageW - padX - sumW;
      const pricing = invoice.pricing || {};
      const hasDiscount = Number(pricing.discountAmount || 0) > 0;
      const hasTax = Number(pricing.taxAmount || 0) > 0;
      const summaryLines = [
        ['Subtotal', fmtPdfMoney(pricing.subtotal), false],
        ...(hasDiscount
          ? [[`Discount${pricing.couponCode ? ` (${pricing.couponCode})` : ''}`, `- ${fmtPdfMoney(pricing.discountAmount)}`, true]]
          : []),
        ['Shipping Fee', Number(pricing.shippingFee || 0) === 0 ? 'FREE' : fmtPdfMoney(pricing.shippingFee), false],
        ...(hasTax ? [['Tax', fmtPdfMoney(pricing.taxAmount), false]] : []),
      ];

      const sumBoxH = 44 + summaryLines.length * 18;
      doc.roundedRect(sumX, curY, sumW, sumBoxH, 6).fillAndStroke(CARD_BG, BORDER);

      summaryLines.forEach(([label, val, isGreen], idx) => {
        const sy = curY + 12 + idx * 18;
        doc.fillColor(isGreen ? '#15803D' : '#3F3F46').font('Helvetica').fontSize(9).text(label, sumX + 14, sy);
        doc
          .fillColor(isGreen ? '#15803D' : DARK)
          .font(isGreen ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(9)
          .text(val, sumX + 110, sy, { width: sumW - 124, align: 'right' });
      });

      const totY = curY + 14 + summaryLines.length * 18;
      doc.moveTo(sumX + 14, totY - 4).lineTo(sumX + sumW - 14, totY - 4).strokeColor('#D4D4D8').lineWidth(0.75).stroke();
      const totalLabel = invoice.status === 'refunded' ? 'Total (Refunded)' : invoice.status === 'cancelled' ? 'Total (Cancelled)' : 'Total Paid';
      doc.fillColor(DARK).font('Helvetica-Bold').fontSize(10.5).text(totalLabel, sumX + 14, totY + 3);
      doc
        .fillColor(CRIMSON)
        .font('Helvetica-Bold')
        .fontSize(11.5)
        .text(fmtPdfMoney(pricing.totalAmount), sumX + 110, totY + 2, { width: sumW - 124, align: 'right' });

      // 5. Footer
      const footerY = pageH - 48;
      doc.moveTo(padX, footerY - 12).lineTo(padX + contentW, footerY - 12).strokeColor(BORDER).lineWidth(0.75).stroke();
      doc.fillColor(MUTED).font('Helvetica').fontSize(8.5).text('Thank you for wearing REDVEIN®.', padX, footerY);
      doc
        .fillColor('#71717A')
        .font('Helvetica')
        .fontSize(8)
        .text('Computer-generated non-GST retail invoice  •  No signature required', pageW - padX - 280, footerY, {
          width: 280,
          align: 'right',
        });

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

module.exports = {
  isOrderEligibleForInvoice,
  ensureInvoiceForOrder,
  syncInvoiceWithOrderLifecycle,
  generateInvoicePdfBuffer,
};
