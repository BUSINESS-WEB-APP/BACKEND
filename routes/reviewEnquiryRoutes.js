const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/reviewEnquiryController');
const { protect, adminOnly } = require('../middleware/auth');

// Reviews
router.get('/reviews/product/:productId', ctrl.getProductReviews);
router.post('/reviews', protect, ctrl.createReview);
router.get('/reviews', protect, adminOnly, ctrl.getAllReviewsAdmin);
router.put('/reviews/:id', protect, adminOnly, ctrl.updateReviewAdmin);
router.delete('/reviews/:id', protect, adminOnly, ctrl.deleteReviewAdmin);

// Enquiries
router.post('/enquiries', ctrl.createEnquiry);
router.get('/enquiries', protect, adminOnly, ctrl.getAllEnquiriesAdmin);
router.put('/enquiries/:id', protect, adminOnly, ctrl.updateEnquiryAdmin);
router.delete('/enquiries/:id', protect, adminOnly, ctrl.deleteEnquiryAdmin);

module.exports = router;
