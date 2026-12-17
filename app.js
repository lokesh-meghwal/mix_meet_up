const express = require("express");
const mongoose = require("mongoose");
const http = require("http");
const dotenv = require("dotenv");
const socketIO = require("socket.io");
const fs = require("fs");
const path = require("path");

// Load environment variables
dotenv.config();

// Import routes and handlers
const authRoutes = require("./routes/authRoutes");
const { googleLogin } = require("./controllers/authController");
const socketHandler = require("./socketHandler");
const connectDB = require("./config/db");
const reportRoutes = require("./routes/reportRoute");
const adminRoutes = require("./routes/adminRoutes");
const avatarProxy = require("./routes/avatarProxy");

// Initialize Express
const app = express();
const server = http.createServer(app);

// CORS Configuration
const allowedOrigins = [
  "https://mixmeetup.com",
  "https://mixmeetup.com",
  "http://localhost:3000",
  "http://localhost:5173"
];

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (allowedOrigins.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
  }
  res.setHeader(
    "Access-Control-Allow-Methods",
    "GET, POST, PUT, DELETE, OPTIONS, PATCH"
  );
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization, X-Requested-With, x-admin-passcode"
  );
  res.setHeader("Access-Control-Allow-Credentials", "true");

  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }
  next();
});

// Socket.IO Configuration
const io = socketIO(server, {
  cors: {
    origin: allowedOrigins,
    methods: ["GET", "POST"],
    credentials: true
  }
});

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Make Socket.IO available in routes
app.set("socketio", io);
global.io = io;

// Serve local static videos
app.use(
  "/videos",
  express.static(path.join(__dirname, "public", "videos"))
);

// Base API Route
app.get("/", (req, res) => {
  res.status(200).send(
    "API is running... Welcome to MixMeetup!"
  );
});

// Direct Login Route (/api/auth/login)
app.post("/api/auth/login", googleLogin);

// Authentication Routes
app.use("/api/auth", authRoutes);

// Report Routes
app.use("/api/report", reportRoutes);

// Admin Routes
app.use("/api/admin", adminRoutes);

// Avatar Proxy Routes
app.use("/api/avatar", avatarProxy);

// Video Content API
app.get("/api/videos/content", (req, res) => {
  const jsonPath = path.join(
    __dirname,
    "video",
    "video_content.json"
  );

  fs.readFile(jsonPath, "utf8", (err, jsonData) => {
    if (err) {
      console.error("Video content read error:", err.message);

      return res.status(500).json({
        error: "File read error"
      });
    }

    res.setHeader("Content-Type", "application/json");
    res.send(jsonData);
  });
});

// 404 Handler (No wildcard route required)
app.use((req, res) => {
  res.status(404).json({
    status: "failure",
    message: "Route not found"
  });
});

// Global Error Handler
app.use((err, req, res, next) => {
  console.error("Server Error:", err);

  res.status(err.status || 500).json({
    status: "failure",
    message: err.message || "Internal Server Error"
  });
});

// Connect MongoDB
connectDB();

// Initialize VIP Cron Job
require("./controllers/vipCron");

// Initialize Socket Handler
socketHandler(io);

// Catalyst PORT Configuration
const PORT =
  process.env.X_ZOHO_CATALYST_LISTEN_PORT ||
  process.env.PORT ||
  5500;

// Start Server
server.listen(PORT, "0.0.0.0", () => {
  console.log(`Server running on port ${PORT}`);
});
