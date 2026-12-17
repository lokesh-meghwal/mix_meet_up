const User = require('../models/User');
const Reported = require('../models/ReportedUsers');
const BotVideo = require('../models/BotVideo');
const fs = require('fs');
const path = require('path');
const { S3Client, PutObjectCommand, DeleteObjectCommand, ListObjectsV2Command } = require('@aws-sdk/client-s3');
const crypto = require('crypto');

// Helper to dynamically get and trim ADMIN_PASSCODE
const getAdminPasscode = () => {
  return (process.env.ADMIN_PASSCODE || 'mixmeetup_admin_2026').trim();
};

// Middleware to verify admin passcode
exports.verifyAdmin = (req, res, next) => {
  const passcode = req.headers['x-admin-passcode'] || req.query.passcode || req.body?.passcode;
  if (passcode && String(passcode).trim() === getAdminPasscode()) {
    next();
  } else {
    res.status(401).json({ error: 'Unauthorized. Invalid admin passcode.' });
  }
};

// Admin Login
exports.adminLogin = async (req, res) => {
  const passcode = req.body?.passcode || req.headers['x-admin-passcode'];
  if (passcode && String(passcode).trim() === getAdminPasscode()) {
    res.json({ success: true, message: 'Admin authenticated successfully' });
  } else {
    res.status(401).json({ success: false, error: 'Invalid admin passcode' });
  }
};

// Admin Stats
exports.getStats = async (req, res) => {
  try {
    const totalUsers = await User.countDocuments();
    const guestUsers = await User.countDocuments({ email: /@mixmeetup\.local$/ });
    const googleUsers = totalUsers - guestUsers;
    const onlineUsers = await User.countDocuments({ isOnline: true });
    const bannedUsers = await User.countDocuments({ isBlocked: true });
    const plusUsers = await User.countDocuments({ plusMembership: true });
    
    // Only count active reports that are against real users
    const reports = await Reported.find();
    let realReportsCount = 0;
    for (const report of reports) {
      const reporter = await User.findOne({ googleId: report.reporterUid }) || await User.findOne({ uid: report.reporterUid });
      const reported = await User.findOne({ googleId: report.reportedUid }) || await User.findOne({ uid: report.reportedUid });
      if (reporter && reported) {
        realReportsCount++;
      }
    }

    res.json({
      success: true,
      stats: {
        totalUsers,
        guestUsers,
        googleUsers,
        onlineUsers,
        bannedUsers,
        plusUsers,
        totalReports: realReportsCount
      }
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Get Users List with filtering and pagination
exports.getUsers = async (req, res) => {
  try {
    const { search, filter, page = 1, limit = 50 } = req.query;
    let query = {};

    // Apply Search
    if (search) {
      query.$or = [
        { name: { $regex: search, $options: 'i' } },
        { email: { $regex: search, $options: 'i' } },
        { googleId: { $regex: search, $options: 'i' } }
      ];
    }

    // Apply Filters
    if (filter === 'guests') {
      query.email = /@mixmeetup\.local$/;
    } else if (filter === 'google') {
      query.email = { $not: /@mixmeetup\.local$/ };
    } else if (filter === 'blocked') {
      query.isBlocked = true;
    } else if (filter === 'vip') {
      query.plusMembership = true;
    } else if (filter === 'online') {
      query.isOnline = true;
    }

    const total = await User.countDocuments(query);
    const users = await User.find(query)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(Number(limit));

    res.json({
      success: true,
      users,
      pagination: {
        total,
        page: Number(page),
        limit: Number(limit),
        pages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Toggle Block/Unblock
exports.toggleBlockUser = async (req, res) => {
  try {
    const { userId } = req.params;
    const { isBlocked } = req.body;

    const user = await User.findByIdAndUpdate(
      userId,
      { isBlocked: !!isBlocked },
      { new: true }
    );

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    // If user has been blocked, evict their active socket connection instantly
    if (user.isBlocked && user.socketId) {
      const io = req.app.get('socketio') || global.io;
      if (io) {
        const socket = io.sockets.sockets.get(user.socketId);
        if (socket) {
          console.log(`[ADMIN EVIC] Disconnecting socket for blocked user: ${user.uid}`);
          socket.emit('banned', { message: '❌ Your account has been banned/blocked by an administrator.' });
          setTimeout(() => {
            socket.disconnect(true);
          }, 300);
        }
      }
    }

    res.json({
      success: true,
      message: `User ${user.isBlocked ? 'blocked' : 'unblocked'} successfully`,
      user
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Get Reports List with User details
exports.getReports = async (req, res) => {
  try {
    const reports = await Reported.find().sort({ createdAt: -1 });
    
    // We want to fetch information of reporter and reported for each report
    const detailedReports = await Promise.all(reports.map(async (report) => {
      // Find reporter and reported user documents by googleId or uid
      const reporter = await User.findOne({ googleId: report.reporterUid }) || await User.findOne({ uid: report.reporterUid });
      const reported = await User.findOne({ googleId: report.reportedUid }) || await User.findOne({ uid: report.reportedUid });

      return {
        _id: report._id,
        reason: report.reason,
        createdAt: report.createdAt,
        reporter: reporter ? {
          id: reporter._id,
          uid: reporter.uid,
          name: reporter.name,
          email: reporter.email,
          photo: reporter.photo
        } : null,
        reported: reported ? {
          id: reported._id,
          uid: reported.uid,
          name: reported.name,
          email: reported.email,
          photo: reported.photo,
          isBlocked: reported.isBlocked
        } : null
      };
    }));

    // Filter out reports against non-existent/deleted users or bot video recordings
    const realReports = detailedReports.filter(r => r.reporter !== null && r.reported !== null);

    res.json({
      success: true,
      reports: realReports
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Delete Report
exports.deleteReport = async (req, res) => {
  try {
    const { reportId } = req.params;
    await Reported.findByIdAndDelete(reportId);
    res.json({ success: true, message: 'Report dismissed successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// ==================== VIDEO BOT MANAGER CONTROLLERS ====================

// Get All Bot Videos
exports.getVideos = async (req, res) => {
  try {
    const videos = await BotVideo.find().sort({ createdAt: -1 });
    res.json({ success: true, videos });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Upload Bot Video (S3 or Local Fallback)
exports.uploadVideo = async (req, res) => {
  try {
    const { title, gender, age, country } = req.body;
    if (!req.file) {
      return res.status(400).json({ error: 'Please upload a video file' });
    }
    if (!title || !gender) {
      return res.status(400).json({ error: 'Title and gender are required' });
    }

    const fileExtension = path.extname(req.file.originalname) || '.mp4';
    const s3Key = `bot-videos/${crypto.randomBytes(16).toString('hex')}${fileExtension}`;
    let videoUrl = '';

    const hasS3 = process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY;

    if (hasS3) {
      // Configure S3 Client
      const s3Client = new S3Client({
        endpoint: process.env.AWS_ENDPOINT || undefined,
        region: process.env.AWS_REGION || 'us-east-1',
        credentials: {
          accessKeyId: process.env.AWS_ACCESS_KEY_ID,
          secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY
        },
        forcePathStyle: true
      });

      // Upload to S3
      const bucket = process.env.AWS_BUCKET_NAME || 'mixmeetup-bot-videos';
      const uploadParams = {
        Bucket: bucket,
        Key: s3Key,
        Body: req.file.buffer,
        ContentType: req.file.mimetype || 'video/mp4'
      };

      await s3Client.send(new PutObjectCommand(uploadParams));

      if (process.env.AWS_ENDPOINT) {
        const cleanEndpoint = process.env.AWS_ENDPOINT.replace(/\/$/, "");
        if (cleanEndpoint.includes('megas4.com')) {
          const tenant = 'biijszzsfufvateaffbvtjapmculhceod7agr';
          videoUrl = `${cleanEndpoint}/${tenant}/${bucket}/${s3Key}`;
        } else {
          videoUrl = `${cleanEndpoint}/${bucket}/${s3Key}`;
        }
      } else {
        videoUrl = `https://${bucket}.s3.${process.env.AWS_REGION || 'us-east-1'}about:sanitized{s3Key}`;
      }
    } else {
      // Fallback: Save Locally
      const filename = `${Date.now()}-${Math.round(Math.random() * 1E9)}${fileExtension}`;
      const localDir = path.join(__dirname, '../public/videos');
      
      if (!fs.existsSync(localDir)) {
        fs.mkdirSync(localDir, { recursive: true });
      }

      const localPath = path.join(localDir, filename);
      fs.writeFileSync(localPath, req.file.buffer);

      // Build local dev video URL (uses host header like localhost:5500)
      const protocol = req.protocol;
      const host = req.get('host');
      videoUrl = `${protocol}://${host}/videos/${filename}`;
    }

    // Save to Database
    const botVideo = await BotVideo.create({
      title,
      videoUrl,
      gender,
      age: Number(age) || 22,
      country: country || 'Global',
      s3Key: hasS3 ? s3Key : videoUrl
    });

    res.json({
      success: true,
      message: 'Bot video uploaded successfully!',
      video: botVideo
    });
  } catch (error) {
    console.error('Upload Error:', error);
    res.status(500).json({ error: error.message });
  }
};

// Delete Bot Video (S3 or Local Fallback)
exports.deleteVideo = async (req, res) => {
  try {
    const { videoId } = req.params;
    const video = await BotVideo.findById(videoId);
    if (!video) {
      return res.status(404).json({ error: 'Video not found' });
    }
    const hasS3 = process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY;
    if (hasS3 && video.s3Key && video.s3Key.startsWith('bot-videos/')) {
      // Configure S3 Client
      const s3Client = new S3Client({
        endpoint: process.env.AWS_ENDPOINT || undefined,
        region: process.env.AWS_REGION || 'us-east-1',
        credentials: {
          accessKeyId: process.env.AWS_ACCESS_KEY_ID,
          secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY
        },
        forcePathStyle: true
      });
      const bucket = process.env.AWS_BUCKET_NAME || 'mixmeetup-bot-videos';
      await s3Client.send(new DeleteObjectCommand({
        Bucket: bucket,
        Key: video.s3Key
      }));
    } else {
      // Local Delete: extract filename from local URL
      try {
        if (video.videoUrl.includes('/videos/')) {
          const filename = video.videoUrl.split('/videos/')[1];
          const localPath = path.join(__dirname, '../public/videos', filename);
          if (fs.existsSync(localPath)) {
            fs.unlinkSync(localPath);
          }
        }
      } catch (unlinkErr) {
        console.error('Failed to unlink local file:', unlinkErr);
      }
    }
    await BotVideo.findByIdAndDelete(videoId);
    res.json({
      success: true,
      message: 'Bot video deleted successfully!'
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Update Bot Video
exports.updateVideo = async (req, res) => {
  try {
    const { videoId } = req.params;
    const { title, gender, age, country } = req.body;
    const video = await BotVideo.findByIdAndUpdate(
      videoId,
      {
        title,
        gender,
        age: Number(age) || 22,
        country: country || 'Global'
      },
      { new: true }
    );
    if (!video) {
      return res.status(404).json({ error: 'Video not found' });
    }
    res.json({
      success: true,
      message: 'Bot video updated successfully!',
      video
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Public Match API to Fetch a Random Bot Video
exports.getRandomVideo = async (req, res) => {
  try {
    const { gender } = req.query;
    let query = {};
    if (gender && gender !== 'both') {
      // Match specific gender requested by calling user
      query.gender = gender;
    }
    const videos = await BotVideo.find(query);
    if (videos.length === 0) {
      return res.json({
        success: false,
        message: 'No videos found in database. Using static bot defaults.'
      });
    }
    const randomIndex = Math.floor(Math.random() * videos.length);
    const selectedVideo = videos[randomIndex];
    res.json({
      success: true,
      video: selectedVideo
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// List all files directly from S3 video-chat/ prefix
exports.listS3Videos = async (req, res) => {
  try {
    const hasS3 = process.env.AWS_ACCESS_KEY_ID &&
      process.env.AWS_SECRET_ACCESS_KEY &&
      !process.env.AWS_SECRET_ACCESS_KEY.includes('ENTER_YOUR');
    if (hasS3) {
      try {
        const s3Client = new S3Client({
          endpoint: process.env.AWS_ENDPOINT || undefined,
          region: process.env.AWS_REGION || 'us-east-1',
          credentials: {
            accessKeyId: process.env.AWS_ACCESS_KEY_ID,
            secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY
          },
          forcePathStyle: true
        });
        const bucket = process.env.AWS_BUCKET_NAME;
        const endpoint = (process.env.AWS_ENDPOINT || '').replace(/\/$/, '');
        const tenant = 'biijszzsfufvateaffbvtjapmculhceod7agr'; // MegaS4 public namespace
        let videos = [];
        let continuationToken = undefined;
        do {
          const command = new ListObjectsV2Command({
            Bucket: bucket,
            Prefix: '', // Empty prefix to fetch root files (1.mp4, test.mp4, etc.)
            ContinuationToken: continuationToken,
          });
          const response = await s3Client.send(command);
          if (response.Contents) {
            const items = response.Contents
              .filter(obj => obj.Size > 0)
              .map(obj => ({
                key: obj.Key,
                name: obj.Key,
                size: obj.Size,
                lastModified: obj.LastModified,
                url: `${endpoint}/${tenant}/${bucket}/${obj.Key}`
              }));
            videos = videos.concat(items);
          }
          continuationToken = response.IsTruncated ? response.NextContinuationToken : undefined;
        } while (continuationToken);
        // Sort naturally
        videos.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
        return res.json({ success: true, videos, total: videos.length });
      } catch (s3Err) {
        console.error('AWS SDK S3 Listing failed, falling back to backend probe:', s3Err);
      }
    }
    // Server-side probe (No CORS issues since it's executed on Node.js server!)
    console.log('Performing server-side probe of public S3 videos...');
    const BASE = 'https://megas4.com';
    const videos = [];
    let missCount = 0;
    let i = 1;
    while (missCount < 5 && i <= 200) {
      const fileName = `${i}.mp4`;
      const url = `${BASE}/${fileName}`;
      try {
        const response = await fetch(url, { method: 'GET' });
        if (response.ok) {
          const size = parseInt(response.headers.get('content-length') || '0');
          const lastModified = response.headers.get('last-modified');
          videos.push({
            key: `video-chat/${fileName}`,
            name: fileName,
            size,
            lastModified: lastModified ? new Date(lastModified).toISOString() : null,
            url
          });
          missCount = 0; // Reset misses on successful find
        } else {
          missCount++;
        }
      } catch (probeErr) {
        missCount++;
      }
      i++;
    }
    res.json({ success: true, videos, total: videos.length });
  } catch (error) {
    console.error('S3 list error:', error);
    res.status(500).json({ success: false, error: error.message, videos: [] });
  }
};

// Delete video directly from S3 bucket
exports.deleteS3Video = async (req, res) => {
  try {
    const { key } = req.query;
    if (!key) {
      return res.status(400).json({ error: 'Key is required' });
    }
    const hasS3 = process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY;
    if (!hasS3) {
      return res.status(400).json({ error: 'S3 credentials not configured in backend .env' });
    }
    const s3Client = new S3Client({
      endpoint: process.env.AWS_ENDPOINT || undefined,
      region: process.env.AWS_REGION || 'us-east-1',
      credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID,
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY
      },
      forcePathStyle: true
    });
    const bucket = process.env.AWS_BUCKET_NAME;
    await s3Client.send(new DeleteObjectCommand({
      Bucket: bucket,
      Key: key
    }));
    res.json({ success: true, message: `File ${key} deleted from S3 successfully` });
  } catch (error) {
    console.error('S3 Delete Error:', error);
    res.status(500).json({ error: error.message });
  }
};

// Register an existing S3 video file as a matchmaking Bot Profile
exports.registerS3Video = async (req, res) => {
  try {
    const { title, videoUrl, gender, age, country, key } = req.body;
    if (!title || !videoUrl || !gender) {
      return res.status(400).json({ error: 'Title, videoUrl, and gender are required' });
    }
    // Save to Database
    const botVideo = await BotVideo.create({
      title,
      videoUrl,
      gender,
      age: Number(age) || 22,
      country: country || 'Global',
      s3Key: key || videoUrl
    });
    res.json({
      success: true,
      message: 'Bot profile registered successfully!',
      video: botVideo
    });
  } catch (error) {
    console.error('Register S3 Error:', error);
    res.status(500).json({ error: error.message });
  }
};






































