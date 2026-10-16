import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import Input from '../../components/Inputs/Input';
import axiosInstance from '../../utils/axiosInstance';
import { API_PATHS } from '../../utils/apiPath';

const LoaderIcon = () => (
    <svg
        className="animate-spin h-5 w-5 text-white"
        xmlns="http://www.w3.org/2000/svg"
        fill="none"
        viewBox="0 0 24 24"
    >
        <circle
            className="opacity-25"
            cx="12"
            cy="12"
            r="10"
            stroke="currentColor"
            strokeWidth="4"
        ></circle>
        <path
            className="opacity-75"
            fill="currentColor"
            d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
        ></path>
    </svg>
);

const CreateMockInterviewForm = ({ onClose }) => {
    const navigate = useNavigate();
    const [formData, setFormData] = useState({
        role: '',
        experience: '',
        topicsToFocus: '',
        note: '',
    });
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState('');

    const handleChange = (key, value) => {
        setFormData((prev) => ({
            ...prev,
            [key]: value,
        }));
    };

    const handleCreateMockInterview = async (e) => {
        e.preventDefault();

        const { role, experience, topicsToFocus, note } = formData;

        if (!role || !experience || !topicsToFocus) {
            setError('Please fill in all required fields.');
            return;
        }

        setError('');
        setIsLoading(true);

        try {
            const aiResponse = await axiosInstance.post(API_PATHS.AI.GENERATE_MOCK_INTERVIEW_QUESTIONS, {
                role,
                experience,
                topicsToFocus,
                note,
                numberOfQuestions: 6,
            });

            const generatedQuestions = aiResponse.data;

            const response = await axiosInstance.post(API_PATHS.MOCK_INTERVIEW.CREATE, {
                ...formData,
                questions: generatedQuestions,
            });

            if (response.data?.mockInterview?._id) {
                navigate(`/ai-mock-interview/${response.data.mockInterview._id}`);
                onClose?.();
            }
        } catch (apiError) {
            const errorMessage = apiError?.response?.data?.message || 'Something went wrong. Please try again!';
            setError(errorMessage);
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="p-6"
        >
            <h3 className="text-2xl font-bold text-gray-900">AI Mock Interview</h3>
            <p className="mt-2 text-sm text-gray-600">
                Same setup as mock test, but this mode runs as a real one-question-at-a-time interview with voice.
            </p>

            <form onSubmit={handleCreateMockInterview} className="mt-8 space-y-5">
                <Input
                    value={formData.role}
                    onChange={({ target }) => handleChange('role', target.value)}
                    label="Target Role *"
                    placeholder="e.g., Software Engineer"
                    type="text"
                />
                <Input
                    value={formData.experience}
                    onChange={({ target }) => handleChange('experience', target.value)}
                    label="Years of Experience *"
                    placeholder="e.g., 2"
                    type="number"
                />
                <Input
                    value={formData.topicsToFocus}
                    onChange={({ target }) => handleChange('topicsToFocus', target.value)}
                    label="Topics to Focus On *"
                    placeholder="Comma-separated, e.g., React, Node.js, OOP"
                    type="text"
                />
                <Input
                    value={formData.note}
                    onChange={({ target }) => handleChange('note', target.value)}
                    label="Additional Note (Optional)"
                    placeholder="Any specific instruction for interviewer"
                    type="text"
                />

                {error && <p className="text-sm text-red-600 text-center">{error}</p>}

                <button
                    type="submit"
                    className="w-full flex items-center justify-center gap-3 py-3 px-4 rounded-full shadow-sm text-sm font-semibold text-white bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 disabled:opacity-75 disabled:cursor-not-allowed transition-all"
                    disabled={isLoading}
                >
                    {isLoading ? (
                        <>
                            <LoaderIcon />
                            <span>Preparing Interview...</span>
                        </>
                    ) : (
                        'Start AI Mock Interview'
                    )}
                </button>
            </form>
        </motion.div>
    );
};

export default CreateMockInterviewForm;
