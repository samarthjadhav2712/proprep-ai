const mongoose = require('mongoose');

const mockInterviewSchema = new mongoose.Schema(
    {
        user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        role: { type: String, required: true },
        experience: { type: String, required: true },
        topicsToFocus: { type: String, required: true },
        note: { type: String, default: '' },
        questions: {
            type: [String],
            default: [],
        },
        status: {
            type: String,
            enum: ['in-progress', 'completed'],
            default: 'in-progress',
        },
        feedback: {
            type: mongoose.Schema.Types.Mixed,
            default: null,
        },
        completedAt: { type: Date, default: null },
        studyMaterial: {
            type: mongoose.Schema.Types.Mixed,
            default: null,
        },
    },
    {
        timestamps: true,
    }
);

module.exports = mongoose.model('MockInterview', mockInterviewSchema);
