import jwt from "jsonwebtoken";
import { User } from "../models/user.model.js";
import { JWT_SECRET } from "../config/constant.js";

export const verifyToken = async (req, res, next) => {
  try {
    // Extract token from Authorization header
    const token = req.headers.authorization?.split(" ")[1];

    if (!token) {
      return res.status(401).json({ message: "Access token is required" });
    }

    // Verify the token
    const decoded = jwt.verify(token, JWT_SECRET);

    // Find the user by ID from the decoded token
    const user = await User.findById(decoded._id).select(
      "-password -refreshToken --createdAt -updatedAt",
    );

    if (!user) {
      return res.status(401).json({ message: "Invalid access token" });
    }

    // Attach user to request object
    req.user = user;
    next();
  } catch (err) {
    if (err.name === "TokenExpiredError") {
      return res.status(401).json({ message: "Access token expired" });
    }
    if (err.name === "JsonWebTokenError") {
      return res.status(401).json({ message: "Invalid access token" });
    }
    console.error(`Error verifying token: ${err.message}`);
    return res.status(500).json({ message: "Server error" });
  }
};
