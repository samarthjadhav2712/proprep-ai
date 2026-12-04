const mongoose = require('mongoose');

const mockQuestionSchema = new mongoose.Schema(
    {
        question: { type: String, required: true },
        options: {
            type: [String],
            required: true,
            validate: {
                validator: (value) => Array.isArray(value) && value.length === 4,
                message: 'Each mock question must include exactly 4 options.',
            },
        },
        correctOptionIndex: {
            type: Number,
            required: true,
            min: 0,
            max: 3,
        },
        explanation: { type: String, default: '' },
    },
    { _id: false }
);

const mockTestSchema = new mongoose.Schema(
    {
        user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        role: { type: String, required: true },
        experience: { type: String, required: true },
        topicsToFocus: { type: String, required: true },
        note: { type: String, default: '' },
        questions: {
            type: [mockQuestionSchema],
            default: [],
        },
        studyMaterial: {
            type: mongoose.Schema.Types.Mixed,
            default: null,
        },
    },
    {
        timestamps: true,
    }
);

module.exports = mongoose.model('MockTest', mockTestSchema);
