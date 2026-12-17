const mongoose = require('mongoose');

const botVideoSchema = new mongoose.Schema({
  title: { type: String, required: true },
  videoUrl: { type: String, required: true },
  gender: { type: String, enum: ['Male', 'Female', 'Other', 'both'], required: true },
  age: { type: Number, default: 22 },
  country: { type: String, default: 'Global' },
  s3Key: { type: String, required: true },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

module.exports = mongoose.model('BotVideo', botVideoSchema);
