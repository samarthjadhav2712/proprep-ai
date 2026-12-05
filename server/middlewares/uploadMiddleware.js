/**
 * File upload configuration (multer).
 *
 * Phase 1 fixes (still here): size limits, server-generated filenames, allow-listed types.
 *
 * Phase 3 changes:
 *  - Files are held in MEMORY (max 2 MB) and handed to services/storage.js,
 *    which writes them to local disk or S3-compatible storage. Multer no longer decides where
 *    files live.
 *  - MAGIC-BYTE CHECK: `file.mimetype` comes from the CLIENT, so an attacker can
 *    upload malware.exe labelled "image/png". Every file format starts with
 *    a known byte signature (PNG starts with 89 50 4E 47...). We check the
 *    ACTUAL bytes and reject files whose content doesn't match an allowed image type.
 */
const multer = require("multer");
const AppError = require("../utils/AppError");

const IMAGE_TYPES = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/gif": ".gif",
    "image/webp": ".webp",
};

// File signatures ("magic numbers") of the formats we accept.
const detectImageType = (buf) => {
    if (!buf || buf.length < 12) return null;
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
    if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
        return "image/png";
    if (
        buf.subarray(0, 6).toString("ascii") === "GIF87a" ||
        buf.subarray(0, 6).toString("ascii") === "GIF89a"
    )
        return "image/gif";
    if (buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP")
        return "image/webp";
    return null;
};

const imageUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 2 * 1024 * 1024, files: 1 }, // 2 MB, one file
    fileFilter: (req, file, cb) => {
        if (IMAGE_TYPES[file.mimetype]) return cb(null, true);
        cb(AppError.badRequest("Only .jpeg, .jpg, .png, .gif and .webp images are allowed"));
    },
});

// Audio for speech-to-text: kept in memory (forwarded to Sarvam, never stored).
const audioUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024, files: 1 }, // 10 MB
    fileFilter: (req, file, cb) => {
        // Browsers label MediaRecorder output as audio/webm or sometimes video/webm.
        if (file.mimetype.startsWith("audio/") || file.mimetype === "video/webm") {
            return cb(null, true);
        }
        cb(AppError.badRequest("Only audio files are allowed"));
    },
});

module.exports = { imageUpload, audioUpload, detectImageType, IMAGE_TYPES };
