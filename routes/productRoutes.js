const express = require('express');
const router = express.Router();
const productController = require('../controllers/productController');
const { protect, adminOnly } = require('../middleware/auth');

router.get('/', productController.getProducts);
router.get('/filters', productController.getProductFilters);
router.get('/:idOrSlug', productController.getProductByIdOrSlug);

router.post('/', protect, adminOnly, productController.createProduct);
router.put('/:id', protect, adminOnly, productController.updateProduct);
router.delete('/:id', protect, adminOnly, productController.deleteProduct);
router.patch('/:id/toggle', protect, adminOnly, productController.toggleProductFlags);
router.patch('/inventory/bulk', protect, adminOnly, productController.bulkUpdateInventory);

module.exports = router;
