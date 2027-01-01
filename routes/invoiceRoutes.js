const express = require('express');
const router = express.Router();
const invoiceController = require('../controllers/invoiceController');
const { protect, adminOnly } = require('../middleware/auth');

router.post('/admin/generate/:orderId', protect, adminOnly, invoiceController.generateOrRetryInvoiceAdmin);
router.get('/order/:orderId/pdf', protect, invoiceController.downloadInvoicePdfByOrder);
router.get('/order/:orderId', protect, invoiceController.getInvoiceByOrder);

module.exports = router;
