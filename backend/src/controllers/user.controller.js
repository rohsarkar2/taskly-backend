import { User } from "../models/user.model.js";
import jwt from "jsonwebtoken";
import { REFRESH_TOKEN_SECRET, JWT_SECRET } from "../config/constant.js";

// Register a new user
const registerUser = async (req, res) => {
  try {
    const { name, email, password } = req.body;

    //basic validation
    if (!name || !email || !password) {
      return res.status(400).json({ message: "All fields are required" });
    }

    // Check if the user already exists
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(400).json({ message: "User already exists" });
    }

    // Create a new user
    const user = new User({ name, email, password });
    await user.save();

    // Generate JWT tokens
    const accessToken = user.generateAuthToken();
    const refreshToken = user.generateRefreshToken();

    // Store refresh token in database
    user.refreshToken = refreshToken;
    await user.save();

    res.status(201).json({
      message: "User registered successfully",

      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        accessToken: accessToken,
        refreshToken: refreshToken,
      },
    });
  } catch (err) {
    console.error(`Error registering user: ${err.message}`);
    res.status(500).json({ message: "Server error" });
  }
};

// Login a user
const loginUser = async (req, res) => {
  try {
    const { email, password } = req.body;

    // Find the user by email
    const user = await User.findOne({ email });
    if (!user) {
      return res.status(400).json({ message: "Invalid email or password" });
    }

    // Check if the password is correct
    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(400).json({ message: "Invalid email or password" });
    }

    // Update the user's loggedIn status
    user.loggedIn = true;

    // Generate JWT tokens
    const accessToken = user.generateAuthToken();
    const refreshToken = user.generateRefreshToken();

    // Store refresh token in database
    user.refreshToken = refreshToken;
    await user.save();

    res.status(200).json({
      message: "User logged in successfully",
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        accessToken: accessToken,
        refreshToken: refreshToken,
      },
    });
  } catch (err) {
    console.error(`Error logging in user: ${err.message}`);
    res.status(500).json({ message: "Server error" });
  }
};

// Logout a user
const logoutUser = async (req, res) => {
  try {
    const { email } = req.body;

    // Find the user by email
    const user = await User.findOne({ email });
    if (!user) {
      return res.status(400).json({ message: "User not found" });
    }

    // Update the user's loggedIn   status
    user.loggedIn = false;
    user.refreshToken = null; // Clear refresh token
    await user.save();

    res.status(200).json({ message: "User logged out successfully" });
  } catch (err) {
    console.error(`Error logging out user: ${err.message}`);
    res.status(500).json({ message: "Server error" });
  }
};

// Refresh access token using refresh token (Public endpoint)
const refreshAccessToken = async (req, res) => {
  try {
    const refreshToken = req.headers.authorization?.split(" ")[1]; // Get token from Authorization header

    if (!refreshToken) {
      return res.status(400).json({ message: "Refresh token is required" });
    }

    // Verify the refresh token
    let decoded;
    try {
      decoded = jwt.verify(refreshToken, REFRESH_TOKEN_SECRET);
    } catch (err) {
      return res
        .status(401)
        .json({ message: "Invalid or expired refresh token" });
    }

    // Find the user and check if the refresh token matches
    const user = await User.findById(decoded._id);
    if (!user || user.refreshToken !== refreshToken) {
      return res.status(401).json({ message: "Invalid refresh token" });
    }

    // Generate new access token
    const newAccessToken = user.generateAuthToken();

    res.status(200).json({
      message: "Access token refreshed successfully",
      accessToken: newAccessToken,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
      },
    });
  } catch (err) {
    console.error(`Error refreshing access token: ${err.message}`);
    res.status(500).json({ message: "Server error" });
  }
};

const userInitialize = async (req, res) => {
  try {
    const token = req.headers.authorization?.split(" ")[1]; // Get token from Authorization header

    if (!token) {
      return res.status(400).json({ message: "Access token is required" });
    }

    // Verify the access token
    let decoded;
    try {
      decoded = jwt.verify(token, JWT_SECRET);
    } catch (err) {
      return res
        .status(401)
        .json({ message: "Invalid or expired access token" });
    }

    // Find the user by ID
    const user = await User.findById(decoded._id);
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    // Update the user's loggedIn status
    user.loggedIn = true;

    // Generate JWT tokens
    const accessToken = user.generateAuthToken();
    const refreshToken = user.generateRefreshToken();

    // Store refresh token in database
    user.refreshToken = refreshToken;
    await user.save();

    res.status(200).json({
      message: "User initialized successfully",
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        accessToken: accessToken,
        refreshToken: refreshToken,
      },
    });
  } catch (err) {
    console.error(`Error initializing user: ${err.message}`);
    res.status(500).json({ message: "Server error" });
  }
};

export {
  registerUser,
  loginUser,
  logoutUser,
  refreshAccessToken,
  userInitialize,
};
