const express = require("express");
const cors = require("cors");
const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, ".env") });
const connectDB = require("./config/db");
const authRoutes = require("./routes/authRoutes");
const sessionRoutes = require("./routes/sessionRoutes");
const questionRoutes = require("./routes/questionRoutes");
const aiRoutes = require("./routes/aiRoutes");
const mockTestRoutes = require("./routes/mockTestRoutes");
const mockInterviewRoutes = require("./routes/mockInterviewRoutes");
const sarvamRoutes = require("./routes/sarvamRoutes");

const app = express();

// middleware to handle cors 
app.use(cors({
    origin: "*",
    methods: ["GET", "POST", "PUT", "DELETE"],
    allowedHeaders: ["Content-Type", "Authorization"],
}));

connectDB();

// middleware to parse json request body
app.use(express.json());

// Routes
app.use("/api/auth", authRoutes);
app.use("/api/sessions", sessionRoutes);
app.use("/api/questions" , questionRoutes);

app.use("/api/ai/",aiRoutes);
app.use("/api/mock-tests", mockTestRoutes);
app.use("/api/mock-interviews", mockInterviewRoutes);
app.use("/api/sarvam", sarvamRoutes);

// serve static files from the "uploads" directory
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

app.get("/", (req, res) => {
    res.send("API Server is running successfully!");
});

// static server
const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});