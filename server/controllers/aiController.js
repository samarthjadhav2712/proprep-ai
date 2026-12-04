const axios = require("axios");
const {
    conceptExplainPrompt,
    questionsAnswerPrompt,
    mockTestPrompt,
    mockInterviewQuestionsPrompt,
    mockInterviewFeedbackPrompt,
    studyMaterialPrompt,
} = require("../utils/prompts");
const mongoose = require("mongoose");
const MockInterview = require("../models/mockInterview");
const MockTest = require("../models/mockTest");

const GROQ_API_URL = process.env.GROQ_API_BASE_URL || process.env.GROK_API_BASE_URL || "https://api.groq.com/openai/v1/chat/completions";
const GROQ_MODEL = process.env.GROQ_MODEL || process.env.GROK_MODEL || "llama-3.3-70b-versatile";

const createHttpError = (status, message) => {
    const error = new Error(message);
    error.status = status;
    return error;
};

const safelyStringify = (value) => {
    try {
        return JSON.stringify(value, null, 2);
    } catch {
        return String(value);
    }
};

const sanitizeJSONText = (value) =>
    value
        .replace(/^```json\s*/i, "")
        .replace(/^```\s*/i, "")
        .replace(/```$/i, "")
        .replace(/,\s*([}\]])/g, "$1")
        .trim();

const extractFirstJSONObjectOrArray = (text) => {
    const startIndex = text.search(/[\[{]/);

    if (startIndex === -1) {
        return null;
    }

    let inString = false;
    let escapeNext = false;
    let stack = [];

    for (let i = startIndex; i < text.length; i += 1) {
        const char = text[i];

        if (inString) {
            if (escapeNext) {
                escapeNext = false;
            } else if (char === "\\") {
                escapeNext = true;
            } else if (char === '"') {
                inString = false;
            }
            continue;
        }

        if (char === '"') {
            inString = true;
            continue;
        }

        if (char === "{") {
            stack.push("}");
            continue;
        }

        if (char === "[") {
            stack.push("]");
            continue;
        }

        if ((char === "}" || char === "]") && stack.length > 0) {
            const expected = stack.pop();
            if (char !== expected) {
                return null;
            }

            if (stack.length === 0) {
                return text.slice(startIndex, i + 1);
            }
        }
    }

    return null;
};

const tryParseJSONResponse = (rawText) => {
    const cleanedText = sanitizeJSONText(rawText);
    const extracted = extractFirstJSONObjectOrArray(cleanedText);

    const candidates = [cleanedText];
    if (extracted && extracted !== cleanedText) {
        candidates.push(sanitizeJSONText(extracted));
    }

    for (const candidate of candidates) {
        try {
            return JSON.parse(candidate);
        } catch {
            // Try next candidate.
        }
    }

    return null;
};

const repairJSONWithGroq = async ({ apiKey, rawText, expectedType }) => {
    const targetDescription = expectedType === "array"
        ? "a valid JSON array"
        : "a valid JSON object";

    const repairPrompt = `Convert the following content into ${targetDescription}. Return ONLY strict JSON with no markdown and no extra text.\n\nCONTENT:\n${rawText}`;

    const response = await axios.post(
        GROQ_API_URL,
        {
            model: GROQ_MODEL,
            messages: [
                {
                    role: "system",
                    content: "You are a JSON repair tool. Output only strict valid JSON.",
                },
                {
                    role: "user",
                    content: repairPrompt,
                },
            ],
            temperature: 0,
        },
        {
            headers: {
                Authorization: `Bearer ${apiKey}`,
                "Content-Type": "application/json",
            },
            timeout: 30000,
        }
    );

    return response?.data?.choices?.[0]?.message?.content;
};

const parseJSONResponse = async ({ apiKey, rawText, expectedType }) => {
    const directParsed = tryParseJSONResponse(rawText);
    if (directParsed !== null) {
        return directParsed;
    }

    try {
        const repairedText = await repairJSONWithGroq({ apiKey, rawText, expectedType });

        if (!repairedText) {
            throw createHttpError(502, "Groq API returned an invalid JSON response.");
        }

        const repairedParsed = tryParseJSONResponse(repairedText);
        if (repairedParsed !== null) {
            return repairedParsed;
        }
    } catch (error) {
        if (error?.status) {
            throw error;
        }

        if (axios.isAxiosError(error)) {
            const providerMessage =
                error.response?.data?.error ||
                error.response?.data?.code ||
                error.message ||
                "Unknown provider error";

            throw createHttpError(502, `Groq JSON repair failed: ${providerMessage}`);
        }

        throw createHttpError(502, `Groq JSON repair failed: ${safelyStringify(error?.message || error)}`);
    }

    throw createHttpError(502, "Groq API returned an invalid JSON response.");
};

const generateFromGroq = async (prompt, expectedType) => {
    const apiKey = process.env.GROQ_API_KEY?.trim() || process.env.GROK_API_KEY?.trim();

    if (!apiKey) {
        throw createHttpError(500, "GROQ_API_KEY is not set.");
    }

    try {
        const response = await axios.post(
            GROQ_API_URL,
            {
                model: GROQ_MODEL,
                messages: [
                    {
                        role: "system",
                        content: "You are a precise assistant that follows formatting instructions exactly.",
                    },
                    {
                        role: "user",
                        content: prompt,
                    },
                ],
                temperature: 0.3,
            },
            {
                headers: {
                    Authorization: `Bearer ${apiKey}`,
                    "Content-Type": "application/json",
                },
                timeout: 30000,
            }
        );

        const rawText = response?.data?.choices?.[0]?.message?.content;

        if (!rawText) {
            throw createHttpError(502, "No content returned from Groq API.");
        }

        return parseJSONResponse({ apiKey, rawText, expectedType });
    } catch (error) {
        if (error?.status) {
            throw error;
        }

        if (axios.isAxiosError(error)) {
            const providerMessage =
                error.response?.data?.error ||
                error.response?.data?.code ||
                error.message ||
                "Unknown provider error";

            throw createHttpError(502, `Groq API request failed: ${providerMessage}`);
        }

        throw createHttpError(500, "Unexpected error while calling Groq API.");
    }
};

// @desc Generate interview questions based on a topic
// @route POST /api/ai/generate-questions
// @access Private

const generateInterviewQuestion = async (req, res) => {
    try{
        const {role , experience , topicsToFocus , numberOfQuestions} = req.body;

        if(!role || !experience || !topicsToFocus || !numberOfQuestions){
            return res.status(400).json({message: "Please provide all required fields"});
        }

        const prompt = questionsAnswerPrompt(role, experience, topicsToFocus, numberOfQuestions);

        const data = await generateFromGroq(prompt, "array");

        if (!Array.isArray(data)) {
            throw createHttpError(502, "Groq API response format is invalid. Expected a JSON array of questions.");
        }

        res.status(200).json(data);
    }
    catch(error){
        console.error("Error generating interview questions:", error);
        res.status(error.status || 500).json({message: error.message || "Server Error"});
    }
};

// @desc Generate concept explanation
// @route POST /api/ai/generate-explanation
// @access Private
const generateConceptExplanation = async (req, res) => {
    try{
        const {question} = req.body;

        if(!question){
            return res.status(400).json({message: "Please provide the interview question"});
        }

        const prompt = conceptExplainPrompt(question);

        const data = await generateFromGroq(prompt, "object");

        if (!data || typeof data !== "object" || Array.isArray(data)) {
            throw createHttpError(502, "Groq API response format is invalid. Expected a JSON object.");
        }

        res.status(200).json(data);
    }
    catch(error){
        console.error("Error generating concept explanation:", error);
        res.status(error.status || 500).json({message: error.message || "Server Error"});
    }
};

// @desc Generate mock test MCQs based on role/topic/experience
// @route POST /api/ai/generate-mock-test
// @access Private
const generateMockTest = async (req, res) => {
    try {
        const { role, experience, topicsToFocus, note, numberOfQuestions } = req.body;

        if (!role || !experience || !topicsToFocus || !numberOfQuestions) {
            return res.status(400).json({ message: "Please provide all required fields" });
        }

        const prompt = mockTestPrompt(role, experience, topicsToFocus, note, numberOfQuestions);
        const data = await generateFromGroq(prompt, "array");

        if (!Array.isArray(data)) {
            throw createHttpError(502, "Groq API response format is invalid. Expected a JSON array of MCQs.");
        }

        const normalizedQuestions = data
            .map((item) => {
                const question = typeof item?.question === "string" ? item.question.trim() : "";
                const options = Array.isArray(item?.options)
                    ? item.options.filter((option) => typeof option === "string").map((option) => option.trim())
                    : [];
                const correctOptionIndex = Number(item?.correctOptionIndex);
                const explanation = typeof item?.explanation === "string" ? item.explanation.trim() : "";

                if (!question || options.length !== 4 || Number.isNaN(correctOptionIndex) || correctOptionIndex < 0 || correctOptionIndex > 3) {
                    return null;
                }

                return {
                    question,
                    options,
                    correctOptionIndex,
                    explanation,
                };
            })
            .filter(Boolean);

        if (normalizedQuestions.length === 0) {
            throw createHttpError(502, "Groq API returned malformed mock test questions.");
        }

        res.status(200).json(normalizedQuestions);
    } catch (error) {
        console.error("Error generating mock test questions:", error);
        res.status(error.status || 500).json({ message: error.message || "Server Error" });
    }
};

// @desc Generate AI mock interview questions
// @route POST /api/ai/generate-mock-interview-questions
// @access Private
const generateMockInterviewQuestions = async (req, res) => {
    try {
        const { role, experience, topicsToFocus, note, numberOfQuestions } = req.body;

        if (!role || !experience || !topicsToFocus) {
            return res.status(400).json({ message: "Please provide all required fields" });
        }

        const safeCount = Math.max(5, Math.min(8, Number(numberOfQuestions) || 6));
        const prompt = mockInterviewQuestionsPrompt(role, experience, topicsToFocus, note, safeCount);

        const data = await generateFromGroq(prompt, "array");

        if (!Array.isArray(data)) {
            throw createHttpError(502, "Groq API response format is invalid. Expected a JSON array of interview questions.");
        }

        const questions = data
            .map((item) => ({
                question: typeof item?.question === "string" ? item.question.trim() : "",
            }))
            .filter((item) => item.question);

        if (questions.length < 5) {
            throw createHttpError(502, "Groq API returned too few interview questions.");
        }

        res.status(200).json(questions.slice(0, safeCount));
    } catch (error) {
        console.error("Error generating mock interview questions:", error);
        res.status(error.status || 500).json({ message: error.message || "Server Error" });
    }
};

// @desc Generate consolidated AI mock interview feedback
// @route POST /api/ai/generate-mock-interview-feedback
// @access Private
const generateMockInterviewFeedback = async (req, res) => {
    try {
        const { interviewId, qaPairs } = req.body;

        if (!interviewId || !Array.isArray(qaPairs) || qaPairs.length === 0) {
            return res.status(400).json({ message: "Please provide interviewId and qaPairs." });
        }

        const interview = await MockInterview.findById(interviewId);

        if (!interview) {
            return res.status(404).json({ message: "Interview session not found." });
        }

        if (interview.user.toString() !== req.user.id) {
            return res.status(401).json({ message: "Not authorized" });
        }

        const normalizedPairs = qaPairs
            .map((pair) => ({
                question: typeof pair?.question === "string" ? pair.question.trim() : "",
                userAnswer: typeof pair?.userAnswer === "string" ? pair.userAnswer.trim() : "",
            }))
            .filter((pair) => pair.question);

        if (normalizedPairs.length === 0) {
            return res.status(400).json({ message: "No valid question-answer pairs found." });
        }

        const prompt = mockInterviewFeedbackPrompt({
            role: interview.role,
            experience: interview.experience,
            topicsToFocus: interview.topicsToFocus,
            note: interview.note,
            qaPairs: normalizedPairs,
        });

        const feedback = await generateFromGroq(prompt, "object");

        if (!feedback || typeof feedback !== "object" || Array.isArray(feedback)) {
            throw createHttpError(502, "Groq API response format is invalid. Expected a JSON object for feedback.");
        }

        interview.feedback = feedback;
        interview.status = "completed";
        interview.completedAt = new Date();
        await interview.save();

        res.status(200).json({ success: true, feedback });
    } catch (error) {
        console.error("Error generating mock interview feedback:", error);
        res.status(error.status || 500).json({ message: error.message || "Server Error" });
    }
};

// ---------- Personalized study material ----------

const STUDY_RESOURCE_TYPES = ["youtube", "article", "documentation", "practice"];

const truncateText = (value, maxLength = 300) => {
    const text = typeof value === "string" ? value.trim() : "";
    return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text;
};

const buildYouTubeSearchUrl = (query) =>
    `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;

const buildWebSearchUrl = (query) =>
    `https://www.google.com/search?q=${encodeURIComponent(query)}`;

const toSafeHttpUrl = (value) => {
    if (typeof value !== "string" || !value.trim()) return "";

    try {
        const parsed = new URL(value.trim());
        return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : "";
    } catch {
        return "";
    }
};

// Normalizes the AI output and guarantees every resource has a working link.
// YouTube links are always search links (AI-generated video URLs are unreliable).
const normalizeStudyMaterial = (raw, performanceSummary) => {
    const focusAreas = (Array.isArray(raw?.focusAreas) ? raw.focusAreas : [])
        .slice(0, 6)
        .map((area) => {
            const topic = truncateText(area?.topic, 120);
            if (!topic) return null;

            const resources = (Array.isArray(area?.resources) ? area.resources : [])
                .slice(0, 5)
                .map((resource) => {
                    const title = truncateText(resource?.title, 150);
                    const searchQuery = truncateText(resource?.searchQuery, 150) || title || topic;
                    if (!title && !searchQuery) return null;

                    const type = STUDY_RESOURCE_TYPES.includes(resource?.type) ? resource.type : "article";
                    const searchUrl = type === "youtube"
                        ? buildYouTubeSearchUrl(searchQuery)
                        : buildWebSearchUrl(searchQuery);
                    const directUrl = type === "youtube" ? "" : toSafeHttpUrl(resource?.url);

                    return {
                        type,
                        title: title || searchQuery,
                        description: truncateText(resource?.description, 250),
                        searchQuery,
                        url: directUrl || searchUrl,
                        searchUrl,
                        isDirectLink: Boolean(directUrl),
                    };
                })
                .filter(Boolean);

            if (resources.length === 0) return null;

            return {
                topic,
                reason: truncateText(area?.reason, 300),
                resources,
            };
        })
        .filter(Boolean);

    return {
        summary: truncateText(raw?.summary, 600),
        performanceSummary,
        focusAreas,
        generatedAt: new Date().toISOString(),
    };
};

const buildMockTestStudyContext = (mockTest, answers) => {
    const safeAnswers = answers && typeof answers === "object" ? answers : {};
    const questions = Array.isArray(mockTest.questions) ? mockTest.questions : [];

    let correctCount = 0;
    const incorrectQuestions = [];

    questions.forEach((item, index) => {
        const rawSelected = safeAnswers[index];
        const selected = rawSelected === undefined || rawSelected === null || rawSelected === ""
            ? null
            : Number(rawSelected);

        if (selected === item.correctOptionIndex) {
            correctCount += 1;
            return;
        }

        incorrectQuestions.push({
            question: truncateText(item.question),
            correctAnswer: truncateText(item.options?.[item.correctOptionIndex], 200),
            candidateAnswer: selected !== null && Number.isInteger(selected) && item.options?.[selected]
                ? truncateText(item.options[selected], 200)
                : "Not attempted",
        });
    });

    return {
        sourceLabel: "multiple-choice mock test",
        performanceSummary: `Scored ${correctCount} out of ${questions.length} in the mock test.`,
        weakAreas: { incorrectQuestions: incorrectQuestions.slice(0, 15) },
    };
};

const buildMockInterviewStudyContext = (interview) => {
    const feedback = interview.feedback || {};
    const perQuestion = Array.isArray(feedback.perQuestionFeedback) ? feedback.perQuestionFeedback : [];

    const weakAnswers = perQuestion
        .filter((item) => {
            const rating = Number(item?.rating);
            return Number.isNaN(rating) || rating < 7;
        })
        .slice(0, 10)
        .map((item) => ({
            question: truncateText(item?.question),
            rating: item?.rating ?? "N/A",
            feedback: truncateText(item?.feedback),
        }));

    const improvements = (Array.isArray(feedback.improvements) ? feedback.improvements : [])
        .filter((item) => typeof item === "string")
        .slice(0, 8)
        .map((item) => truncateText(item, 200));

    const rating = feedback.overallRating ?? "N/A";

    return {
        sourceLabel: "AI mock interview",
        performanceSummary: `Overall interview rating ${rating}/10.`,
        weakAreas: { improvementsSuggested: improvements, weakAnswers },
    };
};

// @desc Generate personalized study material after a mock test or mock interview
// @route POST /api/ai/generate-study-material
// @access Private
const generateStudyMaterial = async (req, res) => {
    try {
        const { sourceType, sourceId, answers } = req.body;

        if (!["mock-test", "mock-interview"].includes(sourceType) || !sourceId) {
            return res.status(400).json({ message: "Please provide a valid sourceType and sourceId." });
        }

        if (!mongoose.isValidObjectId(sourceId)) {
            return res.status(400).json({ message: "Invalid sourceId." });
        }

        const Model = sourceType === "mock-test" ? MockTest : MockInterview;
        const record = await Model.findById(sourceId);

        if (!record) {
            return res.status(404).json({ message: "Session not found." });
        }

        if (record.user.toString() !== req.user.id) {
            return res.status(401).json({ message: "Not authorized" });
        }

        let context;
        if (sourceType === "mock-test") {
            context = buildMockTestStudyContext(record, answers);
        } else {
            if (!record.feedback) {
                return res.status(400).json({ message: "Please finish the interview to get feedback before generating study material." });
            }
            context = buildMockInterviewStudyContext(record);
        }

        const prompt = studyMaterialPrompt({
            sourceLabel: context.sourceLabel,
            role: record.role,
            experience: record.experience,
            topicsToFocus: record.topicsToFocus,
            performanceSummary: context.performanceSummary,
            weakAreas: context.weakAreas,
        });

        const data = await generateFromGroq(prompt, "object");

        if (!data || typeof data !== "object" || Array.isArray(data)) {
            throw createHttpError(502, "Groq API response format is invalid. Expected a JSON object for study material.");
        }

        const studyMaterial = normalizeStudyMaterial(data, context.performanceSummary);

        if (studyMaterial.focusAreas.length === 0) {
            throw createHttpError(502, "Groq API returned no usable study material. Please try again.");
        }

        // updateOne avoids re-validating unrelated fields on older documents.
        await Model.updateOne({ _id: record._id }, { $set: { studyMaterial } });

        res.status(200).json({ success: true, studyMaterial });
    } catch (error) {
        console.error("Error generating study material:", error);
        res.status(error.status || 500).json({ message: error.message || "Server Error" });
    }
};

module.exports = {
    generateInterviewQuestion,
    generateConceptExplanation,
    generateMockTest,
    generateMockInterviewQuestions,
    generateMockInterviewFeedback,
    generateStudyMaterial,
};