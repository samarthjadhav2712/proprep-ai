const express = require("express");
const {
	generateInterviewQuestion,
	generateConceptExplanation,
	generateMockTest,
	generateMockInterviewQuestions,
	generateMockInterviewFeedback,
	generateStudyMaterial,
} = require("../controllers/aiController");
const { protect } = require("../middlewares/authMiddleware");

const router = express.Router();

router.post("/generate-questions", protect, generateInterviewQuestion);
router.post("/generate-explanation", protect, generateConceptExplanation);
router.post("/generate-mock-test", protect, generateMockTest);
router.post("/generate-mock-interview-questions", protect, generateMockInterviewQuestions);
router.post("/generate-mock-interview-feedback", protect, generateMockInterviewFeedback);
router.post("/generate-study-material", protect, generateStudyMaterial);

module.exports = router;