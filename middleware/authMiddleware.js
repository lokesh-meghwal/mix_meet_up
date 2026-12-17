const jwt = require("jsonwebtoken");
const User = require("../models/User");

module.exports = async function (req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ message: "No token, authorization denied" });
  }
  const token = authHeader.split(" ")[1];
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    
    // Check if the user is banned/blocked in database
    const user = await User.findById(decoded.id);
    if (user && user.isBlocked) {
      console.log(`[API REJECT] Banned user tried to access endpoint: ${user.email}`);
      return res.status(403).json({ message: "❌ Your account has been banned/blocked by an administrator." });
    }

    req.user = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ message: "Token is not valid" });
  }
};