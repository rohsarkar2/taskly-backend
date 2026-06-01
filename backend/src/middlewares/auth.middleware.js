import jwt from "jsonwebtoken";
import { Admin } from "../models/admin.model.js";
import { Employee } from "../models/employee.model.js";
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

    // Determine which model to query based on userType in token
    let user;
    if (decoded.userType === "admin") {
      user = await Admin.findById(decoded._id).select(
        "-password -refreshToken -createdAt -updatedAt",
      );
    } else if (decoded.userType === "employee") {
      user = await Employee.findById(decoded._id).select(
        "-password -refreshToken -createdAt -updatedAt",
      );
    }

    if (!user) {
      return res.status(401).json({ message: "Invalid access token" });
    }

    // Attach user to request object with userType from token
    req.user = user;
    req.userType = decoded.userType;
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

// Middleware to verify admin access
export const verifyAdmin = (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ message: "Authentication required" });
  }

  if (req.userType !== "admin") {
    return res.status(403).json({ message: "Admin access required" });
  }

  next();
};

// Middleware to verify employee access
export const verifyEmployee = (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ message: "Authentication required" });
  }

  if (req.userType !== "employee") {
    return res.status(403).json({ message: "Employee access required" });
  }

  next();
};
