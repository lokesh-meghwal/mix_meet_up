const jwt = require('jsonwebtoken');
const User = require('../models/User');
const admin = require('../config/firebase');
const { OAuth2Client } = require('google-auth-library');
const client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

exports.googleLogin = async (req, res) => {
  try {
    const { idToken, deviceId, metadata, guestName } = req.body;
    console.log("Received ID Token:", idToken, "Device ID:", deviceId, "Guest Name:", guestName);

    if (!idToken || typeof idToken !== 'string') {
      console.log("Invalid token format:", idToken);
      return res.status(400).json({ message: "Invalid token format" });
    }

    // --- DEV BYPASS (GUEST FLOW WITH FINGERPRINT) ---
    if (idToken === 'mock_token_123') {
      let mockUid;
      let shortId;

      if (deviceId) {
        mockUid = `mock_uid_${deviceId}`;
        shortId = deviceId.substring(0, 6);
      } else {
        const randomNum = Math.floor(Math.random() * 100000);
        mockUid = `mock_uid_${randomNum}`;
        shortId = randomNum.toString();
      }
      
      const ipAddress = req.headers['x-forwarded-for'] || req.connection?.remoteAddress || req.ip || null;
      const finalMetadata = metadata ? { ...metadata, ipAddress } : { ipAddress };
      
      let user = await User.findOne({ googleId: mockUid });
      
      if (!user) {
        user = new User({
          googleId: mockUid,
          uid: mockUid,
          email: `guest${shortId}@mixmeetup.local`,
          name: guestName || `Guest ${shortId}`,
          photo: `https://api.dicebear.com/7.x/avataaars/svg?seed=${mockUid}`,
          metadata: finalMetadata
        });
        await user.save();
        console.log("Created brand new guest user:", user.email);
      } else {
        console.log("Found existing returning guest user:", user.email);
        
        user.metadata = finalMetadata;
        await user.save();

        if (user.isBlocked) {
          console.log("[LOGIN REJECT] Blocked guest user tried to login:", user.email);
          return res.status(403).json({ message: "❌ Your account has been banned/blocked by an administrator." });
        }
      }

      const token = jwt.sign(
        { id: user._id, email: user.email },
        process.env.JWT_SECRET,
        { expiresIn: '7d' }
      );

      return res.json({
        token,
        user: {
          id: user._id,
          uid: user.uid,
          email: user.email,
          name: user.name,
          photo: user.photo,
          gender: user.gender,
          age: user.age,
          country: user.country,
        },
      });
    }
    // -------------------

    if (idToken.split('.').length !== 3) {
      console.log("Invalid token format:", idToken);
      return res.status(400).json({ message: "Invalid token format" });
    }

    const ticket = await client.verifyIdToken({
      idToken: idToken,
      audience: process.env.GOOGLE_CLIENT_ID,
    });
    const payload = ticket.getPayload();
    console.log("Decoded Token:", payload);

    const uid = payload['sub'];
    const email = payload['email'];
    const name = payload['name'];
    const picture = payload['picture'];

    
    const ipAddress = req.headers['x-forwarded-for'] || req.connection?.remoteAddress || req.ip || null;
    const finalMetadata = metadata ? { ...metadata, ipAddress } : { ipAddress };
    
    let user = await User.findOne({ googleId: uid });

    if (!user) {
      user = new User({
        googleId: uid,
        uid: uid,  
        email: email,
        name: name || "No Name",
        photo: picture,
        metadata: finalMetadata
      });
      await user.save();
    } else {
      user.metadata = finalMetadata;
      await user.save();

      if (user.isBlocked) {
        console.log("[LOGIN REJECT] Blocked user tried to login:", user.email);
        return res.status(403).json({ message: "❌ Your account has been banned/blocked by an administrator." });
      }
    }

    const token = jwt.sign(
      { id: user._id, email: user.email },
      process.env.JWT_SECRET,
      { expiresIn: '7d' }
    );

    return res.json({
      token,
      user: {
        id: user._id,
        uid: user.uid,
        email: user.email,
        name: user.name,
        photo: user.photo,
        gender: user.gender,
        age: user.age,
        country: user.country,
      },
    });
  } catch (error) {
    console.error(error);
    return res.status(401).json({ message: "Invalid Token", error });
  }
};

exports.updateGenderAgeCountry = async (req, res) => {
  try {
    const { gender, age,country } = req.body;
    const userId = req.user.id;  

    if (!gender || !age) {
      return res.status(400).json({ message: "gender and age are required" });
    }

    const user = await User.findByIdAndUpdate(
      userId,
      { gender, age,country },
      { new: true }
    );

    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    return res.json({
      message: "User updated successfully",
      user: {
        id: user._id,
        gender: user.gender,
        age: user.age,
        country: user.country,

        plusMembership: user.plusMembership
      }
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Server error", error });
  }
};

exports.getProfile = async (req, res) => {
  try {
    const userId = req.user.id; 

    const user = await User.findById(userId).select('-password');  

    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    return res.json({
      user: {
        id: user._id,
        uid: user.uid,
        email: user.email,
        name: user.name,
        photo: user.photo,
        age: user.age,
        gender: user.gender,
        country:user.country,
      
        isBlocked: user.isBlocked,
        plusMembership: user.plusMembership,
        
       
      }
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Server error", error });
  }


};
 

const PLAN_DURATIONS = {
  weekly_plan: 7,
  fifteen_day_plan: 15,
  monthly_plan: 30
};

 
exports.updateVipInfo = async (req, res) => {
  try {
    const userId = req.user.id;
    const { purchasedAt, planName } = req.body;

    const duration = PLAN_DURATIONS[planName];
    if (!duration) {
      return res.status(400).json({ message: "Invalid plan name" });
    }

    const purchasedDate = new Date(purchasedAt);
    const expiresAt = new Date(purchasedDate);
    expiresAt.setDate(expiresAt.getDate() + duration);

    const updatedUser = await User.findByIdAndUpdate(
      userId,
      {
        vipInfo: {
          purchasedAt: purchasedDate,
          expiresAt,
          
          planName
        },
        plusMembership: true
      },
      { new: true }
    );

    res.json({
      success: true,
      vipInfo: updatedUser.vipInfo,
      plusMembership: updatedUser.plusMembership
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

 
exports.getVipInfo = async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select("vipInfo plusMembership");

    if (!user) return res.status(404).json({ message: "User not found" });

    res.json({ success: true, vipInfo: user.vipInfo, plusMembership: user.plusMembership });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};


 