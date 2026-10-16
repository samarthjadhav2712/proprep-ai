const MockInterview = require('../models/mockInterview');

// @desc    Create a mock interview session
// @route   POST /api/mock-interviews/create
// @access  Private
const createMockInterview = async (req, res) => {
    try {
        const { role, experience, topicsToFocus, note, questions } = req.body;
        const userId = req.user.id;

        if (!role || !experience || !topicsToFocus || !Array.isArray(questions) || questions.length < 5) {
            return res.status(400).json({ message: 'Please provide role, experience, topics and at least 5 questions.' });
        }

        const normalizedQuestions = questions
            .map((item) => (typeof item === 'string' ? item.trim() : item?.question?.trim()))
            .filter(Boolean)
            .slice(0, 8);

        if (normalizedQuestions.length < 5) {
            return res.status(400).json({ message: 'Question set is invalid for interview mode.' });
        }

        const mockInterview = await MockInterview.create({
            user: userId,
            role,
            experience,
            topicsToFocus,
            note: note || '',
            questions: normalizedQuestions,
        });

        res.status(201).json({ success: true, mockInterview });
    } catch (error) {
        console.error('Error creating mock interview:', error);
        res.status(500).json({ message: 'Server error' });
    }
};

// @desc    Get all mock interview sessions for user
// @route   GET /api/mock-interviews/my-interviews
// @access  Private
const getMyMockInterviews = async (req, res) => {
    try {
        const interviews = await MockInterview.find({ user: req.user.id }).sort({ createdAt: -1 });
        res.status(200).json({ success: true, interviews });
    } catch (error) {
        console.error('Error fetching mock interviews:', error);
        res.status(500).json({ success: false, message: 'Server error' });
    }
};

// @desc    Get mock interview by ID
// @route   GET /api/mock-interviews/:id
// @access  Private
const getMockInterviewById = async (req, res) => {
    try {
        const mockInterview = await MockInterview.findById(req.params.id);

        if (!mockInterview) {
            return res.status(404).json({ success: false, message: 'Mock interview not found' });
        }

        if (mockInterview.user.toString() !== req.user.id) {
            return res.status(401).json({ success: false, message: 'Not authorized' });
        }

        res.status(200).json({ success: true, mockInterview });
    } catch (error) {
        console.error('Error fetching mock interview:', error);
        res.status(500).json({ message: 'Server error' });
    }
};

// @desc    Delete mock interview by ID
// @route   DELETE /api/mock-interviews/:id
// @access  Private
const deleteMockInterview = async (req, res) => {
    try {
        const mockInterview = await MockInterview.findById(req.params.id);

        if (!mockInterview) {
            return res.status(404).json({ success: false, message: 'Mock interview not found' });
        }

        if (mockInterview.user.toString() !== req.user.id) {
            return res.status(401).json({ success: false, message: 'Not authorized' });
        }

        await mockInterview.deleteOne();

        res.status(200).json({ success: true, message: 'Mock interview deleted successfully' });
    } catch (error) {
        console.error('Error deleting mock interview:', error);
        res.status(500).json({ message: 'Server error' });
    }
};

module.exports = {
    createMockInterview,
    getMyMockInterviews,
    getMockInterviewById,
    deleteMockInterview,
};
