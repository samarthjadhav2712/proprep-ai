const express = require('express');
const {
    createMockTest,
    getMyMockTests,
    getMockTestById,
    deleteMockTest,
} = require('../controllers/mockTestController');
const { protect } = require('../middlewares/authMiddleware');

const router = express.Router();

router.post('/create', protect, createMockTest);
router.get('/my-tests', protect, getMyMockTests);
router.get('/:id', protect, getMockTestById);
router.delete('/:id', protect, deleteMockTest);

module.exports = router;
