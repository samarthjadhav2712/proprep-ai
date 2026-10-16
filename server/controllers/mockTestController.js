const MockTest = require('../models/mockTest');

// @desc    Create a mock test
// @route   POST /api/mock-tests/create
// @access  Private
const createMockTest = async (req, res) => {
    try {
        const { role, experience, topicsToFocus, note, questions } = req.body;
        const userId = req.user.id;

        if (!role || !experience || !topicsToFocus || !Array.isArray(questions) || questions.length === 0) {
            return res.status(400).json({ message: 'Please provide role, experience, topics, and generated questions.' });
        }

        const mockTest = await MockTest.create({
            user: userId,
            role,
            experience,
            topicsToFocus,
            note: note || '',
            questions,
        });

        res.status(201).json({ success: true, mockTest });
    } catch (error) {
        console.error('Error creating mock test:', error);
        res.status(500).json({ message: 'Server error' });
    }
};

// @desc    Get all mock tests for the logged-in user
// @route   GET /api/mock-tests/my-tests
// @access  Private
const getMyMockTests = async (req, res) => {
    try {
        const tests = await MockTest.find({ user: req.user.id }).sort({ createdAt: -1 });
        res.status(200).json({ success: true, tests });
    } catch (error) {
        console.error('Error fetching mock tests:', error);
        res.status(500).json({ success: false, message: 'Server error' });
    }
};

// @desc    Get mock test by ID
// @route   GET /api/mock-tests/:id
// @access  Private
const getMockTestById = async (req, res) => {
    try {
        const mockTest = await MockTest.findById(req.params.id);

        if (!mockTest) {
            return res.status(404).json({ success: false, message: 'Mock test not found' });
        }

        if (mockTest.user.toString() !== req.user.id) {
            return res.status(401).json({ success: false, message: 'Not authorized' });
        }

        res.status(200).json({ success: true, mockTest });
    } catch (error) {
        console.error('Error fetching mock test:', error);
        res.status(500).json({ message: 'Server error' });
    }
};

// @desc    Delete a mock test by ID
// @route   DELETE /api/mock-tests/:id
// @access  Private
const deleteMockTest = async (req, res) => {
    try {
        const mockTest = await MockTest.findById(req.params.id);

        if (!mockTest) {
            return res.status(404).json({ success: false, message: 'Mock test not found' });
        }

        if (mockTest.user.toString() !== req.user.id) {
            return res.status(401).json({ success: false, message: 'Not authorized' });
        }

        await mockTest.deleteOne();

        res.status(200).json({ success: true, message: 'Mock test deleted successfully' });
    } catch (error) {
        console.error('Error deleting mock test:', error);
        res.status(500).json({ message: 'Server error' });
    }
};

module.exports = {
    createMockTest,
    getMyMockTests,
    getMockTestById,
    deleteMockTest,
};
