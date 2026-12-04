import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import moment from 'moment';
import { motion } from 'framer-motion';
import DashboardLayout from '../../components/Layouts/DashboardLayout';
import axiosInstance from '../../utils/axiosInstance';
import { API_PATHS } from '../../utils/apiPath';
import StudyMaterialSection from '../../components/StudyMaterial/StudyMaterialSection';

const MockTest = () => {
    const { testId } = useParams();
    const navigate = useNavigate();
    const [mockTestData, setMockTestData] = useState(null);
    const [answers, setAnswers] = useState({});
    const [isSubmitted, setIsSubmitted] = useState(false);
    const [score, setScore] = useState(0);
    const [isLoading, setIsLoading] = useState(true);
    const [errorMsg, setErrorMsg] = useState('');
    const [studyMaterial, setStudyMaterial] = useState(null);
    const [isStudyLoading, setIsStudyLoading] = useState(false);
    const [studyErrorMsg, setStudyErrorMsg] = useState('');

    const totalQuestions = mockTestData?.questions?.length || 0;

    const attemptedCount = useMemo(
        () => Object.values(answers).filter((value) => value !== undefined && value !== null).length,
        [answers]
    );

    const fetchMockTestById = async () => {
        try {
            const response = await axiosInstance.get(API_PATHS.MOCK_TEST.GET_ONE(testId));
            setMockTestData(response.data?.mockTest || null);
            setStudyMaterial(response.data?.mockTest?.studyMaterial || null);
        } catch (error) {
            console.error('Error fetching mock test:', error);
            setErrorMsg('Failed to fetch mock test. Please try again later.');
        } finally {
            setIsLoading(false);
        }
    };

    const handleOptionSelect = (questionIndex, optionIndex) => {
        if (isSubmitted) return;

        setAnswers((prev) => ({
            ...prev,
            [questionIndex]: optionIndex,
        }));
    };

    const handleSubmitTest = () => {
        if (!mockTestData?.questions?.length) return;

        let computedScore = 0;

        mockTestData.questions.forEach((question, index) => {
            if (answers[index] === question.correctOptionIndex) {
                computedScore += 1;
            }
        });

        setScore(computedScore);
        setIsSubmitted(true);
    };

    const handleGenerateStudyMaterial = async () => {
        try {
            setIsStudyLoading(true);
            setStudyErrorMsg('');

            const response = await axiosInstance.post(API_PATHS.AI.GENERATE_STUDY_MATERIAL, {
                sourceType: 'mock-test',
                sourceId: testId,
                answers,
            });

            setStudyMaterial(response.data?.studyMaterial || null);
        } catch (error) {
            console.error('Study material error:', error);
            setStudyErrorMsg(error?.response?.data?.message || 'Failed to generate study material. Please try again.');
        } finally {
            setIsStudyLoading(false);
        }
    };

    const handleRetake = () => {
        setAnswers({});
        setScore(0);
        setIsSubmitted(false);
    };

    useEffect(() => {
        if (testId) fetchMockTestById();
    }, [testId]);

    return (
        <DashboardLayout>
            <div className="relative min-h-screen bg-gradient-to-br from-emerald-50 via-white to-cyan-50 py-8 px-4 md:px-8">
                <div className="max-w-5xl mx-auto">
                    {isLoading ? (
                        <div className="flex items-center justify-center h-[70vh] text-slate-600 text-lg">Loading Mock Test...</div>
                    ) : !mockTestData ? (
                        <div className="text-center text-rose-500 font-medium py-20">{errorMsg || 'Mock test not found.'}</div>
                    ) : (
                        <>
                            <motion.div
                                initial={{ opacity: 0, y: 20 }}
                                animate={{ opacity: 1, y: 0 }}
                                className="bg-white/80 backdrop-blur-md border border-white rounded-2xl p-6 md:p-8 shadow-lg"
                            >
                                <h1 className="text-2xl md:text-3xl font-bold text-slate-800">Mock Test Practice</h1>
                                <p className="text-sm text-slate-500 mt-2">
                                    Role: <span className="font-semibold text-slate-700">{mockTestData.role}</span>
                                </p>
                                <p className="text-sm text-slate-500">
                                    Topics: <span className="font-semibold text-slate-700">{mockTestData.topicsToFocus}</span>
                                </p>
                                <p className="text-sm text-slate-500">
                                    Experience: <span className="font-semibold text-slate-700">{mockTestData.experience} years</span>
                                </p>
                                {mockTestData.note && (
                                    <p className="text-sm text-slate-500">
                                        Note: <span className="font-semibold text-slate-700">{mockTestData.note}</span>
                                    </p>
                                )}
                                <p className="text-xs text-slate-400 mt-2">
                                    Last updated: {moment(mockTestData.updatedAt).format('DD MMM YYYY')}
                                </p>

                                <div className="mt-4 flex flex-wrap gap-3">
                                    <span className="text-xs font-semibold px-3 py-1 rounded-full bg-emerald-100 text-emerald-700">
                                        {totalQuestions} Questions
                                    </span>
                                    <span className="text-xs font-semibold px-3 py-1 rounded-full bg-cyan-100 text-cyan-700">
                                        Attempted: {attemptedCount}/{totalQuestions}
                                    </span>
                                    {isSubmitted && (
                                        <span className="text-xs font-semibold px-3 py-1 rounded-full bg-indigo-100 text-indigo-700">
                                            Score: {score}/{totalQuestions}
                                        </span>
                                    )}
                                </div>
                            </motion.div>

                            <div className="mt-6 space-y-5">
                                {mockTestData.questions.map((item, questionIndex) => {
                                    const selected = answers[questionIndex];

                                    return (
                                        <motion.div
                                            key={`${item.question}-${questionIndex}`}
                                            initial={{ opacity: 0, y: 16 }}
                                            animate={{ opacity: 1, y: 0 }}
                                            transition={{ delay: questionIndex * 0.04 }}
                                            className="bg-white/80 backdrop-blur-md border border-white rounded-xl p-5 shadow-md"
                                        >
                                            <h3 className="text-base md:text-lg font-semibold text-slate-800">
                                                Q{questionIndex + 1}. {item.question}
                                            </h3>

                                            <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-3">
                                                {item.options.map((option, optionIndex) => {
                                                    const isSelected = selected === optionIndex;
                                                    const isCorrect = optionIndex === item.correctOptionIndex;
                                                    const isWrongSelection = isSubmitted && isSelected && !isCorrect;
                                                    const showCorrect = isSubmitted && isCorrect;

                                                    return (
                                                        <button
                                                            key={`${option}-${optionIndex}`}
                                                            type="button"
                                                            onClick={() => handleOptionSelect(questionIndex, optionIndex)}
                                                            disabled={isSubmitted}
                                                            className={`text-left px-4 py-3 rounded-lg border text-sm font-medium transition-all ${
                                                                showCorrect
                                                                    ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                                                                    : isWrongSelection
                                                                      ? 'border-rose-300 bg-rose-50 text-rose-700'
                                                                      : isSelected
                                                                        ? 'border-cyan-300 bg-cyan-50 text-cyan-700'
                                                                        : 'border-slate-200 bg-white text-slate-700 hover:border-cyan-200 hover:bg-cyan-50/50'
                                                            }`}
                                                        >
                                                            <span className="font-semibold mr-2">{String.fromCharCode(65 + optionIndex)}.</span>
                                                            {option}
                                                        </button>
                                                    );
                                                })}
                                            </div>

                                            {isSubmitted && (
                                                <p className="mt-4 text-sm text-slate-600 leading-relaxed">
                                                    <span className="font-semibold text-slate-700">Explanation: </span>
                                                    {item.explanation || 'No explanation provided.'}
                                                </p>
                                            )}
                                        </motion.div>
                                    );
                                })}
                            </div>

                            <div className="mt-8 flex flex-wrap gap-3">
                                {!isSubmitted ? (
                                    <button
                                        type="button"
                                        onClick={handleSubmitTest}
                                        className="px-6 py-3 rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 text-white font-semibold shadow-md hover:shadow-lg transition-all"
                                    >
                                        Submit Test
                                    </button>
                                ) : (
                                    <>
                                        <button
                                            type="button"
                                            onClick={handleRetake}
                                            className="px-6 py-3 rounded-full bg-gradient-to-r from-indigo-500 to-cyan-500 text-white font-semibold shadow-md hover:shadow-lg transition-all"
                                        >
                                            Retake Test
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => navigate('/dashboard')}
                                            className="px-6 py-3 rounded-full border border-slate-300 text-slate-700 font-semibold bg-white hover:bg-slate-50 transition-all"
                                        >
                                            Back to Dashboard
                                        </button>
                                    </>
                                )}
                            </div>

                            {isSubmitted && (
                                <StudyMaterialSection
                                    studyMaterial={studyMaterial}
                                    isLoading={isStudyLoading}
                                    errorMsg={studyErrorMsg}
                                    onGenerate={handleGenerateStudyMaterial}
                                    description="Get YouTube videos, articles and practice links based on the questions you got wrong."
                                />
                            )}
                        </>
                    )}
                </div>
            </div>
        </DashboardLayout>
    );
};

export default MockTest;
