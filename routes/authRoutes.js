const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const { protect } = require('../middleware/auth');

router.post('/check-email', authController.checkEmail);
router.post('/register', authController.register);
router.post('/login', authController.login);
router.post('/admin-login', authController.adminLogin);
router.post('/forgot-password', authController.forgotPassword);
router.post('/reset-password', authController.resetPassword);

router.get('/me', protect, authController.getMe);
router.put('/profile', protect, authController.updateProfile);

router.post('/addresses', protect, authController.addAddress);
router.put('/addresses/:addrId', protect, authController.updateAddress);
router.delete('/addresses/:addrId', protect, authController.deleteAddress);

router.post('/wishlist/:productId', protect, authController.toggleWishlist);
router.put('/cart', protect, authController.syncCart);
router.put('/notifications/read', protect, authController.markNotificationsRead);

module.exports = router;
