import { Admin } from "../models/admin.model.js";
import { Organization } from "../models/organization.model.js";
import jwt from "jsonwebtoken";
import { REFRESH_TOKEN_SECRET, JWT_SECRET } from "../config/constant.js";

// Helper function to generate unique organization ID
const generateUniqueOrgId = (organizationName) => {
  // Extract first word from organization name (alphanumeric only)
  const firstWord = organizationName.split(/\s+/)[0]; // Split by whitespace and take first word
  const prefix = firstWord.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();

  // Generate 6 random digits
  const randomDigits = Math.floor(100000 + Math.random() * 900000);

  return `${prefix}-${randomDigits}`;
};

// Register Admin
const registerAdmin = async (req, res) => {
  try {
    const {
      organizationName,
      name,
      email,
      password,
      phoneNumber,
      organizationSize,
    } = req.body;

    // Validate required fields for admin
    if (!organizationName || !name || !email || !password) {
      return res.status(400).json({
        message:
          "Organization name, name, email, and password are required for admin registration",
      });
    }

    // Check if user already exists
    const existingUser = await Admin.findOne({ email });
    if (existingUser) {
      return res.status(400).json({ message: "User already exists" });
    }

    // Generate unique organization ID
    let uniqueOrgId;
    let isUnique = false;
    while (!isUnique) {
      uniqueOrgId = generateUniqueOrgId(organizationName);
      const existingOrg = await Organization.findOne({
        uniqueOrganizationId: uniqueOrgId,
      });
      if (!existingOrg) {
        isUnique = true;
      }
    }

    // Create organization first (temporarily without adminId)
    const organization = new Organization({
      name: organizationName,
      uniqueOrganizationId: uniqueOrgId,
      organizationSize: organizationSize || "Small-Team",
      adminId: null, // Will be updated after user creation
    });

    // Create admin user
    const user = new Admin({
      name,
      email,
      password,
      phoneNumber: phoneNumber || null,
      organizationId: organization._id,
      organizationName: organization.name,
      uniqueOrganizationId: organization.uniqueOrganizationId,
    });

    await user.save();

    // Update organization with admin ID
    organization.adminId = user._id;
    await organization.save();

    // Generate JWT tokens
    const accessToken = user.generateAuthToken();
    const refreshToken = user.generateRefreshToken();

    // Store refresh token in database
    user.refreshToken = refreshToken;
    await user.save();

    res.status(201).json({
      message: "Admin registered successfully",
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        userType: "admin",
        organizationId: organization._id,
        organizationName: organization.name,
        uniqueOrganizationId: organization.uniqueOrganizationId,
        accessToken: accessToken,
        refreshToken: refreshToken,
      },
    });
  } catch (err) {
    console.error(`Error registering admin: ${err.message}`);
    res.status(500).json({ message: "Server error" });
  }
};

// Admin Login
const loginAdmin = async (req, res) => {
  try {
    const { email, password } = req.body;

    // Find the admin user by email and populate organization details
    const user = await Admin.findOne({ email }).populate(
      "organizationId",
      "name organizationSize uniqueOrganizationId",
    );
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
      message: "Admin logged in successfully",
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        userType: "admin",
        organizationId: user.organizationId._id,
        organizationName: user.organizationId.name,
        uniqueOrganizationId: user.organizationId.uniqueOrganizationId,
        accessToken: accessToken,
        refreshToken: refreshToken,
      },
    });
  } catch (err) {
    console.error(`Error logging in admin: ${err.message}`);
    res.status(500).json({ message: "Server error" });
  }
};

//Admin Details
const getAdminDetails = async (req, res) => {
  try {
    const user = req.user; // User is already attached to req by verifyToken middleware

    // Populate organization details
    await user.populate(
      "organizationId",
      "name organizationSize uniqueOrganizationId",
    );

    res.status(200).json({
      message: "Admin details retrieved successfully",
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        userType: "admin",
        organizationId: user.organizationId._id,
        organizationName: user.organizationId.name,
        uniqueOrganizationId: user.organizationId.uniqueOrganizationId,
      },
    });
  } catch (err) {
    console.error(`Error retrieving admin details: ${err.message}`);
    res.status(500).json({ message: "Server error" });
  }
};

//Organization Details (for admin)
const getOrganizationDetails = async (req, res) => {
  try {
    const user = req.user; // User is already attached to req by verifyToken middleware

    // Populate organization details
    const organization = await Organization.findById(
      user.organizationId,
    ).select("-adminId -createdAt -updatedAt");

    if (!organization) {
      return res.status(404).json({ message: "Organization not found" });
    }

    res.status(200).json({
      message: "Organization details retrieved successfully",
      organization: {
        id: organization._id,
        name: organization.name,
        uniqueOrganizationId: organization.uniqueOrganizationId,
        organizationSize: organization.organizationSize,
      },
    });
  } catch (err) {
    console.error(`Error retrieving organization details: ${err.message}`);
    res.status(500).json({ message: "Server error" });
  }
};

// Admin Logout
const logoutAdmin = async (req, res) => {
  try {
    // User is already attached to req by verifyToken middleware
    const user = req.user;

    // Admin model doesn't have userType field, middleware already verified it's admin

    // Update the user's loggedIn status
    user.loggedIn = false;
    user.refreshToken = null; // Clear refresh token
    await user.save();

    res.status(200).json({ message: "Admin logged out successfully" });
  } catch (err) {
    console.error(`Error logging out admin: ${err.message}`);
    res.status(500).json({ message: "Server error" });
  }
};

// Refresh Admin Access Token
const refreshAdminToken = async (req, res) => {
  try {
    const refreshToken = req.headers.authorization?.split(" ")[1];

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

    // Find the admin user and check if the refresh token matches
    const user = await Admin.findOne({
      _id: decoded._id,
    }).populate("organizationId", "name organizationSize uniqueOrganizationId");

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
        userType: "admin",
        organizationId: user.organizationId._id,
        organizationName: user.organizationId.name,
        uniqueOrganizationId: user.organizationId.uniqueOrganizationId,
      },
    });
  } catch (err) {
    console.error(`Error refreshing admin token: ${err.message}`);
    res.status(500).json({ message: "Server error" });
  }
};

export {
  registerAdmin,
  loginAdmin,
  getAdminDetails,
  getOrganizationDetails,
  logoutAdmin,
  refreshAdminToken,
};
