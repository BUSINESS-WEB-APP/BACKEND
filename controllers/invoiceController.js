const Order = require('../models/Order');
const Invoice = require('../models/Invoice');
const {
  ensureInvoiceForOrder,
  generateInvoicePdfBuffer,
  isOrderEligibleForInvoice,
} = require('../services/invoiceService');

function canAccessOrderInvoice(reqUser, order) {
  if (!reqUser || !order) return false;
  if (reqUser.role === 'admin') return true;
  return Boolean(order.user && String(order.user) === String(reqUser._id));
}

exports.getInvoiceByOrder = async (req, res, next) => {
  try {
    const order = await Order.findById(req.params.orderId);
    if (!order) {
      return res.status(404).json({ message: 'Order not found' });
    }
    if (!canAccessOrderInvoice(req.user, order)) {
      return res.status(403).json({ message: 'Not authorized to access this invoice' });
    }

    let invoice = await Invoice.findOne({ order: order._id }).lean();
    if (!invoice) {
      if (!isOrderEligibleForInvoice(order)) {
        return res.status(404).json({
          message:
            order.paymentStatus !== 'paid'
              ? 'Invoice is not available until payment is completed.'
              : 'Invoice is not available for cancelled or unpaid orders.',
        });
      }
      const result = await ensureInvoiceForOrder(order._id, { allowGenerate: true });
      if (!result.invoice) {
        return res.status(400).json({ message: result.reason || 'Invoice is not available for this order' });
      }
      invoice = result.invoice.toObject ? result.invoice.toObject() : result.invoice;
    }

    res.json({ invoice });
  } catch (err) {
    next(err);
  }
};

exports.downloadInvoicePdfByOrder = async (req, res, next) => {
  try {
    const order = await Order.findById(req.params.orderId);
    if (!order) {
      return res.status(404).json({ message: 'Order not found' });
    }
    if (!canAccessOrderInvoice(req.user, order)) {
      return res.status(403).json({ message: 'Not authorized to download this invoice' });
    }

    let invoice = await Invoice.findOne({ order: order._id }).lean();
    if (!invoice) {
      if (!isOrderEligibleForInvoice(order)) {
        return res.status(404).json({
          message:
            order.paymentStatus !== 'paid'
              ? 'Invoice cannot be downloaded before payment is completed.'
              : 'Invoice is not available for cancelled or unpaid orders.',
        });
      }
      const result = await ensureInvoiceForOrder(order._id, { allowGenerate: true });
      if (!result.invoice) {
        return res.status(400).json({ message: result.reason || 'Invoice not available' });
      }
      invoice = result.invoice.toObject ? result.invoice.toObject() : result.invoice;
    }

    const pdfBuffer = await generateInvoicePdfBuffer(invoice);
    const safeFilename = `${String(invoice.invoiceNumber || order.orderNumber).replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
    res.setHeader('Content-Length', pdfBuffer.length);
    res.setHeader('Cache-Control', 'no-store');
    res.send(pdfBuffer);
  } catch (err) {
    next(err);
  }
};

exports.generateOrRetryInvoiceAdmin = async (req, res, next) => {
  try {
    const result = await ensureInvoiceForOrder(req.params.orderId, { allowGenerate: true });
    if (result.ineligible || !result.invoice) {
      return res.status(400).json({
        message: result.reason || 'Order is not eligible for invoice generation',
      });
    }
    res.status(result.created ? 201 : 200).json({
      invoice: result.invoice,
      created: result.created,
      message: result.created
        ? `Invoice ${result.invoice.invoiceNumber} generated successfully`
        : `Invoice ${result.invoice.invoiceNumber} already exists`,
    });
  } catch (err) {
    next(err);
  }
};
