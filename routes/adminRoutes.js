const express = require('express');
const router = express.Router();
const multer = require('multer');

// Configure multer for file uploads in memory
const upload = multer({
  limits: { fileSize: 100 * 1024 * 1024 } // 100MB max video size
});

const {
  adminLogin,
  getStats,
  getUsers,
  toggleBlockUser,
  getReports,
  deleteReport,
  verifyAdmin,
  getVideos,
  uploadVideo,
  deleteVideo,
  getRandomVideo,
  listS3Videos,
  deleteS3Video,
  registerS3Video,
  updateVideo
} = require('../controllers/adminController');

// Public Admin Login Route
router.post('/login', adminLogin);

// Public matchmaking video endpoint (accessible by players without admin passcode)
router.get('/videos/random', getRandomVideo);

// Protected Admin Routes (Requires x-admin-passcode header)
router.get('/stats', verifyAdmin, getStats);
router.get('/users', verifyAdmin, getUsers);
router.post('/users/:userId/block', verifyAdmin, toggleBlockUser);
router.get('/reports', verifyAdmin, getReports);
router.delete('/reports/:reportId', verifyAdmin, deleteReport);

// Protected Video Manager Routes
router.get('/videos', verifyAdmin, getVideos);
router.get('/videos/s3-list', verifyAdmin, listS3Videos);
router.delete('/videos/s3-delete', verifyAdmin, deleteS3Video);
router.post('/videos/register', verifyAdmin, registerS3Video);
router.post('/videos/upload', verifyAdmin, upload.single('video'), uploadVideo);
router.put('/videos/:videoId', verifyAdmin, updateVideo);
router.delete('/videos/:videoId', verifyAdmin, deleteVideo);

module.exports = router;
