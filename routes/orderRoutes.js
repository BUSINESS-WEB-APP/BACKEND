const express = require('express');
const router = express.Router();
const orderController = require('../controllers/orderController');
const { protect, optionalAuth, adminOnly } = require('../middleware/auth');

router.post('/checkout-quote', optionalAuth, orderController.getCheckoutQuote);
router.post('/razorpay/create-order', optionalAuth, orderController.createRazorpayOrder);
router.post('/razorpay/verify', optionalAuth, orderController.verifyRazorpayAndPlaceOrder);
router.post('/cod', optionalAuth, orderController.placeCodOrder);

router.get('/my', protect, orderController.getMyOrders);
router.get('/track/:orderNumber', optionalAuth, orderController.trackOrder);
router.post('/:id/cancel', optionalAuth, orderController.cancelOrder);
router.post('/:id/return', protect, orderController.requestReturn);
router.post('/:id/exchange', protect, orderController.requestReturn);

// Admin routes
router.get('/', protect, adminOnly, orderController.getAllOrdersAdmin);
router.get('/:id', protect, adminOnly, orderController.getOrderByIdAdmin);
router.put('/:id/status', protect, adminOnly, orderController.updateOrderStatusAdmin);

module.exports = router;
