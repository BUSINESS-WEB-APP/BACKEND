const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/chatController');
const { protect, optionalAuth, adminOnly } = require('../middleware/auth');

router.post('/message', optionalAuth, ctrl.handleChatMessage);
router.post('/escalate', optionalAuth, ctrl.escalateToSupport);
router.get('/admin', protect, adminOnly, ctrl.getChatbotAdmin);

module.exports = router;
