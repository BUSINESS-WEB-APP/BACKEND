const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/bannerOfferController');
const { protect, adminOnly } = require('../middleware/auth');

router.get('/banners', ctrl.getBanners);
router.post('/banners', protect, adminOnly, ctrl.createBanner);
router.put('/banners/:id', protect, adminOnly, ctrl.updateBanner);
router.delete('/banners/:id', protect, adminOnly, ctrl.deleteBanner);

router.get('/offers', ctrl.getOffers);
router.post('/offers', protect, adminOnly, ctrl.createOffer);
router.put('/offers/:id', protect, adminOnly, ctrl.updateOffer);
router.delete('/offers/:id', protect, adminOnly, ctrl.deleteOffer);

module.exports = router;
