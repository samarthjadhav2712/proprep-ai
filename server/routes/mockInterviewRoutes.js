const express = require('express');
const {
    createMockInterview,
    getMyMockInterviews,
    getMockInterviewById,
    deleteMockInterview,
} = require('../controllers/mockInterviewController');
const { protect } = require('../middlewares/authMiddleware');

const router = express.Router();

router.post('/create', protect, createMockInterview);
router.get('/my-interviews', protect, getMyMockInterviews);
router.get('/:id', protect, getMockInterviewById);
router.delete('/:id', protect, deleteMockInterview);

module.exports = router;
