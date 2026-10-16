const express = require('express');
const multer = require('multer');
const { protect } = require('../middlewares/authMiddleware');
const { textToSpeech, speechToText } = require('../controllers/sarvamController');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage() });

router.post('/tts', protect, textToSpeech);
router.post('/stt', protect, upload.single('audio'), speechToText);

module.exports = router;
