import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import DashboardLayout from '../../components/Layouts/DashboardLayout';
import axiosInstance from '../../utils/axiosInstance';
import { API_PATHS } from '../../utils/apiPath';
import StudyMaterialSection from '../../components/StudyMaterial/StudyMaterialSection';

const RobotIcon = () => (
    <svg viewBox="0 0 64 64" className="w-14 h-14" fill="none" xmlns="http://www.w3.org/2000/svg">
        <rect x="10" y="18" width="44" height="34" rx="10" fill="#0f172a" />
        <rect x="22" y="6" width="20" height="12" rx="6" fill="#334155" />
        <circle cx="24" cy="34" r="5" fill="#22d3ee" />
        <circle cx="40" cy="34" r="5" fill="#22d3ee" />
        <rect x="24" y="44" width="16" height="4" rx="2" fill="#94a3b8" />
    </svg>
);

const MockInterview = () => {
    const { interviewId } = useParams();
    const [interviewData, setInterviewData] = useState(null);
    const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
    const [answers, setAnswers] = useState({});
    const [isRecording, setIsRecording] = useState(false);
    const [isTranscribing, setIsTranscribing] = useState(false);
    const [isPlayingAudio, setIsPlayingAudio] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [feedback, setFeedback] = useState(null);
    const [errorMsg, setErrorMsg] = useState('');
    const [isLoading, setIsLoading] = useState(true);
    const [studyMaterial, setStudyMaterial] = useState(null);
    const [isStudyLoading, setIsStudyLoading] = useState(false);
    const [studyErrorMsg, setStudyErrorMsg] = useState('');

    const mediaRecorderRef = useRef(null);
    const chunksRef = useRef([]);
    const activeAudioRef = useRef(null);

    const questions = interviewData?.questions || [];
    const currentQuestion = questions[currentQuestionIndex] || '';
    const localStorageKey = useMemo(() => `mockInterviewAnswers_${interviewId}`, [interviewId]);

    const fetchInterview = async () => {
        try {
            const response = await axiosInstance.get(API_PATHS.MOCK_INTERVIEW.GET_ONE(interviewId));
            const session = response.data?.mockInterview || null;
            setInterviewData(session);

            if (session?.feedback) {
                setFeedback(session.feedback);
            }

            if (session?.studyMaterial) {
                setStudyMaterial(session.studyMaterial);
            }

            const storedAnswers = localStorage.getItem(`mockInterviewAnswers_${interviewId}`);
            if (storedAnswers) {
                setAnswers(JSON.parse(storedAnswers));
            }
        } catch (error) {
            console.error('Error loading interview:', error);
            setErrorMsg('Failed to load interview session.');
        } finally {
            setIsLoading(false);
        }
    };

    const persistAnswer = (questionIndex, text) => {
        setAnswers((prev) => {
            const updated = {
                ...prev,
                [questionIndex]: text,
            };
            localStorage.setItem(localStorageKey, JSON.stringify(updated));
            return updated;
        });
    };

    const stopActiveAudio = () => {
        if (activeAudioRef.current) {
            activeAudioRef.current.pause();
            activeAudioRef.current.currentTime = 0;
            activeAudioRef.current = null;
        }
        setIsPlayingAudio(false);
    };

    const speakWithBrowserVoice = (text) => {
        if (!text || !window?.speechSynthesis) return false;

        try {
            window.speechSynthesis.cancel();
            const utterance = new SpeechSynthesisUtterance(text);
            utterance.rate = 0.95;
            utterance.pitch = 1;
            utterance.lang = 'en-IN';
            utterance.onend = () => setIsPlayingAudio(false);
            utterance.onerror = () => setIsPlayingAudio(false);
            setIsPlayingAudio(true);
            window.speechSynthesis.speak(utterance);
            return true;
        } catch {
            return false;
        }
    };

    const playQuestionAudio = async (text, silent = false) => {
        if (!text) return;

        setErrorMsg('');
        stopActiveAudio();
        const isSpeaking = speakWithBrowserVoice(text);

        if (!isSpeaking && !silent) {
            setErrorMsg('Browser voice is unavailable in this environment.');
        }
    };

    const startRecording = async () => {
        try {
            setErrorMsg('');
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            const recorder = new MediaRecorder(stream);

            chunksRef.current = [];
            recorder.ondataavailable = (event) => {
                if (event.data.size > 0) {
                    chunksRef.current.push(event.data);
                }
            };

            recorder.onstop = async () => {
                const audioBlob = new Blob(chunksRef.current, { type: 'audio/webm' });
                await transcribeAudio(audioBlob);
                stream.getTracks().forEach((track) => track.stop());
            };

            mediaRecorderRef.current = recorder;
            recorder.start();
            setIsRecording(true);
        } catch (error) {
            console.error('Recording error:', error);
            setErrorMsg('Microphone permission denied or unavailable.');
        }
    };

    const stopRecording = () => {
        if (!mediaRecorderRef.current || mediaRecorderRef.current.state === 'inactive') return;

        mediaRecorderRef.current.stop();
        setIsRecording(false);
    };

    const transcribeAudio = async (audioBlob) => {
        try {
            setIsTranscribing(true);
            const formData = new FormData();
            formData.append('audio', audioBlob, `interview-answer-${currentQuestionIndex + 1}.webm`);

            const response = await axiosInstance.post(API_PATHS.SARVAM.STT, formData, {
                headers: {
                    'Content-Type': 'multipart/form-data',
                },
            });

            const transcript = response.data?.transcript || '';
            if (!transcript) {
                setErrorMsg('Could not transcribe your answer. Please record again.');
                return;
            }

            persistAnswer(currentQuestionIndex, transcript);
        } catch (error) {
            console.error('STT error:', error);
            const message = error?.response?.data?.message || 'Speech transcription failed.';
            setErrorMsg(message);
        } finally {
            setIsTranscribing(false);
        }
    };

    const handleNext = () => {
        if (currentQuestionIndex < questions.length - 1) {
            setCurrentQuestionIndex((prev) => prev + 1);
        }
    };

    const handlePrev = () => {
        if (currentQuestionIndex > 0) {
            setCurrentQuestionIndex((prev) => prev - 1);
        }
    };

    const submitInterview = async () => {
        try {
            setIsSubmitting(true);
            setErrorMsg('');

            const qaPairs = questions.map((question, index) => ({
                question,
                userAnswer: answers[index] || '',
            }));

            const response = await axiosInstance.post(API_PATHS.AI.GENERATE_MOCK_INTERVIEW_FEEDBACK, {
                interviewId,
                qaPairs,
            });

            setFeedback(response.data?.feedback || null);
        } catch (error) {
            console.error('Feedback error:', error);
            const message = error?.response?.data?.message || 'Failed to generate interview feedback.';
            setErrorMsg(message);
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleGenerateStudyMaterial = async () => {
        try {
            setIsStudyLoading(true);
            setStudyErrorMsg('');

            const response = await axiosInstance.post(API_PATHS.AI.GENERATE_STUDY_MATERIAL, {
                sourceType: 'mock-interview',
                sourceId: interviewId,
            });

            setStudyMaterial(response.data?.studyMaterial || null);
        } catch (error) {
            console.error('Study material error:', error);
            setStudyErrorMsg(error?.response?.data?.message || 'Failed to generate study material. Please try again.');
        } finally {
            setIsStudyLoading(false);
        }
    };

    useEffect(() => {
        if (interviewId) fetchInterview();
    }, [interviewId]);

    useEffect(() => {
        if (!currentQuestion || feedback) return;
        playQuestionAudio(currentQuestion, true);
    }, [currentQuestionIndex, currentQuestion, feedback]);

    useEffect(() => () => stopActiveAudio(), []);

    return (
        <DashboardLayout>
            <div className="min-h-screen bg-gradient-to-br from-white via-cyan-50 to-slate-100 py-8 px-4 md:px-8">
                <div className="max-w-5xl mx-auto">
                    {isLoading ? (
                        <div className="text-center py-20 text-slate-600">Loading AI interview...</div>
                    ) : !interviewData ? (
                        <div className="text-center py-20 text-rose-400">{errorMsg || 'Interview not found.'}</div>
                    ) : (
                        <>
                            <motion.div
                                initial={{ opacity: 0, y: 16 }}
                                animate={{ opacity: 1, y: 0 }}
                                className="bg-white/90 border border-cyan-100 rounded-2xl p-5 shadow-lg"
                            >
                                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                                    <div>
                                        <h1 className="text-2xl md:text-3xl font-bold text-slate-800">AI Mock Interview</h1>
                                        <p className="text-sm text-slate-500 mt-1">
                                            Live call mode with AI interviewer voice and your spoken responses.
                                        </p>
                                    </div>
                                    <div className="flex items-center gap-3 bg-cyan-50 border border-cyan-200 px-4 py-2 rounded-full">
                                        <RobotIcon />
                                        <div className="text-sm">
                                            <p className="font-semibold text-slate-700">Interviewer Bot</p>
                                        </div>
                                    </div>
                                </div>

                                <div className="mt-5 flex flex-wrap gap-2 text-xs">
                                    <span className="bg-slate-100 text-slate-700 px-3 py-1 rounded-full">Role: {interviewData.role}</span>
                                    <span className="bg-slate-100 text-slate-700 px-3 py-1 rounded-full">Topics: {interviewData.topicsToFocus}</span>
                                    <span className="bg-cyan-100 text-cyan-700 px-3 py-1 rounded-full">Round: {currentQuestionIndex + 1}/{questions.length}</span>
                                </div>
                            </motion.div>

                            {!feedback && (
                                <motion.div
                                    initial={{ opacity: 0, y: 16 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    className="mt-6"
                                >
                                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                                        <div className="lg:col-span-2 bg-white border border-cyan-100 rounded-2xl p-4 relative overflow-hidden min-h-[360px] shadow-md">
                                            <div className="absolute inset-0 bg-[radial-gradient(circle_at_top,_rgba(34,211,238,0.18)_0%,_rgba(15,23,42,0.1)_50%,_rgba(15,23,42,0.35)_100%)]" />
                                            <div className="relative z-10 h-full flex flex-col justify-between">
                                                <div className="flex items-center justify-between">
                                                    <p className="text-sm text-cyan-700 font-medium">Interviewer Live</p>
                                                    <span className={`text-xs px-2.5 py-1 rounded-full ${isPlayingAudio ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                                                        {isPlayingAudio ? 'Speaking' : 'Ready'}
                                                    </span>
                                                </div>

                                                <div className="flex flex-col items-center justify-center gap-4 py-6">
                                                    <div className="relative">
                                                        <div className={`absolute -inset-3 rounded-full ${isPlayingAudio ? 'animate-ping bg-cyan-300/25' : 'bg-transparent'}`} />
                                                        <div className="relative w-24 h-24 rounded-full bg-slate-800 border border-cyan-200/60 flex items-center justify-center">
                                                            <RobotIcon />
                                                        </div>
                                                    </div>
                                                    <p className="text-slate-700 font-medium">AI Interviewer</p>
                                                </div>

                                                <div className="bg-cyan-50 border border-cyan-200 rounded-xl p-4 text-slate-700">
                                                    <p className="text-xs text-cyan-700 uppercase tracking-wide mb-1">Current Question</p>
                                                    <p className="text-sm md:text-base leading-relaxed">{currentQuestion}</p>
                                                </div>
                                            </div>
                                        </div>

                                        <div className="bg-white border border-cyan-100 rounded-2xl p-4 shadow-md">
                                            <div className="flex items-center justify-between mb-3">
                                                <p className="text-sm text-slate-700 font-semibold">You</p>
                                                <span className={`text-xs px-2.5 py-1 rounded-full ${isRecording ? 'bg-rose-100 text-rose-700' : 'bg-slate-100 text-slate-600'}`}>
                                                    {isRecording ? 'Mic On' : 'Mic Off'}
                                                </span>
                                            </div>

                                            <div className="bg-cyan-50/95 border border-cyan-100 rounded-xl px-4 py-3 text-slate-700 min-h-[188px]">
                                                <p className="text-xs text-cyan-700 font-semibold mb-2">Transcribed Answer</p>
                                                {answers[currentQuestionIndex] || 'Your transcribed answer appears here after recording.'}
                                            </div>

                                            <div className="mt-4 space-y-2">
                                                <button
                                                    type="button"
                                                    onClick={() => playQuestionAudio(currentQuestion)}
                                                    disabled={isPlayingAudio}
                                                    className="w-full px-4 py-2 rounded-full bg-slate-800 text-white text-sm font-medium disabled:opacity-60"
                                                >
                                                    {isPlayingAudio ? 'Playing...' : 'Play Question Voice'}
                                                </button>

                                                {!isRecording ? (
                                                    <button
                                                        type="button"
                                                        onClick={startRecording}
                                                        disabled={isTranscribing}
                                                        className="w-full px-4 py-2 rounded-full bg-gradient-to-r from-orange-500 to-amber-500 text-white text-sm font-medium disabled:opacity-60"
                                                    >
                                                        Start Answer Recording
                                                    </button>
                                                ) : (
                                                    <button
                                                        type="button"
                                                        onClick={stopRecording}
                                                        className="w-full px-4 py-2 rounded-full bg-rose-500 text-white text-sm font-medium"
                                                    >
                                                        Stop Recording
                                                    </button>
                                                )}

                                                {isTranscribing && (
                                                    <span className="block text-center px-4 py-2 rounded-full bg-amber-100 text-amber-700 text-sm font-medium">
                                                        Transcribing with Sarvam...
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                    </div>

                                    <div className="mt-5 flex flex-wrap justify-center gap-3 bg-white border border-cyan-100 rounded-2xl p-4 shadow-md">
                                        <button
                                            type="button"
                                            onClick={handlePrev}
                                            disabled={currentQuestionIndex === 0}
                                            className="px-5 py-2 rounded-full border border-slate-300 text-slate-700 text-sm font-medium disabled:opacity-50"
                                        >
                                            Previous
                                        </button>
                                        <button
                                            type="button"
                                            onClick={handleNext}
                                            disabled={currentQuestionIndex >= questions.length - 1}
                                            className="px-5 py-2 rounded-full border border-slate-300 text-slate-700 text-sm font-medium disabled:opacity-50"
                                        >
                                            Next
                                        </button>

                                        {currentQuestionIndex === questions.length - 1 && (
                                            <button
                                                type="button"
                                                onClick={submitInterview}
                                                disabled={isSubmitting}
                                                className="px-5 py-2 rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 text-white text-sm font-semibold disabled:opacity-60"
                                            >
                                                {isSubmitting ? 'Generating Final Feedback...' : 'Finish Interview'}
                                            </button>
                                        )}
                                    </div>
                                </motion.div>
                            )}

                            <AnimatePresence>
                                {feedback && (
                                    <motion.div
                                        initial={{ opacity: 0, y: 20 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        className="mt-6 space-y-4"
                                    >
                                        <div className="bg-white border border-emerald-100 rounded-2xl p-6 shadow-md">
                                            <h2 className="text-xl font-bold text-slate-800">Interview Feedback</h2>
                                            <p className="text-sm text-slate-600 mt-2">Overall Rating: <span className="font-semibold">{feedback.overallRating ?? 'N/A'} / 10</span></p>
                                            <p className="text-slate-700 mt-3">{feedback.overallFeedback || 'No summary provided.'}</p>

                                            {Array.isArray(feedback.strengths) && feedback.strengths.length > 0 && (
                                                <div className="mt-4">
                                                    <h3 className="font-semibold text-slate-800">Strengths</h3>
                                                    <ul className="list-disc list-inside text-sm text-slate-600 mt-2 space-y-1">
                                                        {feedback.strengths.map((item, idx) => <li key={`s-${idx}`}>{item}</li>)}
                                                    </ul>
                                                </div>
                                            )}

                                            {Array.isArray(feedback.improvements) && feedback.improvements.length > 0 && (
                                                <div className="mt-4">
                                                    <h3 className="font-semibold text-slate-800">Improvements</h3>
                                                    <ul className="list-disc list-inside text-sm text-slate-600 mt-2 space-y-1">
                                                        {feedback.improvements.map((item, idx) => <li key={`i-${idx}`}>{item}</li>)}
                                                    </ul>
                                                </div>
                                            )}
                                        </div>

                                        {Array.isArray(feedback.perQuestionFeedback) && feedback.perQuestionFeedback.map((item, idx) => (
                                            <div key={`qf-${idx}`} className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
                                                <p className="text-sm font-semibold text-slate-800">Q{idx + 1}. {item.question}</p>
                                                <p className="text-xs text-slate-500 mt-2">Your Answer: {item.userAnswer || 'No answer provided.'}</p>
                                                <p className="text-xs text-cyan-700 mt-2">Rating: {item.rating ?? 'N/A'} / 10</p>
                                                <p className="text-sm text-slate-700 mt-2">Feedback: {item.feedback || 'No feedback provided.'}</p>
                                                <p className="text-sm text-emerald-700 mt-2">Ideal Answer: {item.idealAnswer || 'Not available.'}</p>
                                            </div>
                                        ))}

                                        <StudyMaterialSection
                                            studyMaterial={studyMaterial}
                                            isLoading={isStudyLoading}
                                            errorMsg={studyErrorMsg}
                                            onGenerate={handleGenerateStudyMaterial}
                                            description="Get YouTube videos, articles and practice links based on your interview feedback."
                                        />
                                    </motion.div>
                                )}
                            </AnimatePresence>

                            {errorMsg && (
                                <p className="mt-4 text-sm text-rose-700 font-medium bg-rose-50 border border-rose-200 rounded-lg px-4 py-2">{errorMsg}</p>
                            )}
                        </>
                    )}
                </div>
            </div>
        </DashboardLayout>
    );
};

export default MockInterview;
