const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/settingsAdminController');
const { protect, adminOnly } = require('../middleware/auth');

router.get('/storefront/bootstrap', ctrl.getStorefrontBootstrap);
router.get('/settings', ctrl.getSiteSettings);
router.put('/settings', protect, adminOnly, ctrl.updateSiteSettings);

router.get('/admin/dashboard', protect, adminOnly, ctrl.getDashboardAnalytics);
router.get('/admin/reports', protect, adminOnly, ctrl.getReportsAnalytics);
router.get('/admin/customers', protect, adminOnly, ctrl.getCustomersAdmin);
router.get('/admin/customers/:id', protect, adminOnly, ctrl.getCustomerDetailAdmin);
router.patch('/admin/customers/:id/toggle', protect, adminOnly, ctrl.toggleCustomerStatusAdmin);

router.get('/admin/google-sheets/status', protect, adminOnly, ctrl.getGoogleSheetsStatus);
router.post('/admin/google-sheets/sync', protect, adminOnly, ctrl.syncGoogleSheetsNow);

module.exports = router;
