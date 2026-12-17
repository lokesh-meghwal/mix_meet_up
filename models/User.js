// models/User.js
const mongoose = require("mongoose"); 

const userSchema = new mongoose.Schema({
  googleId: { type: String, unique: true, sparse: true },
  uid: String,
  name: String,
  email: String,
  photo: String,
 
  isBlocked: { type: Boolean, default: false },
  
   gender: { type: String, default: null },  
  age: { type: Number, default: null },     
  plusMembership: { type: Boolean, default: false },
  isOnline: { type: Boolean, default: false },
  socketId: { type: String, default: '' },
  country: { type: String, default: '' },
  vipInfo: {
    purchasedAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
    coins: { type: Number, default: 0 },
    planName: { type: String, default: '' }
  },
  
  metadata: {
    ipAddress: { type: String, default: null },
    userAgent: { type: String, default: null },
    deviceType: { type: String, default: null },
    screenResolution: { type: String, default: null },
    hardwareConcurrency: { type: Number, default: null },
    deviceMemory: { type: Number, default: null }
  },

  createdAt: {
    type: Date,
    default: Date.now
  }
});

module.exports = mongoose.model("User", userSchema);
