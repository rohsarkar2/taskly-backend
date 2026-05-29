import { User } from "../models/user.model.js";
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

// Register a new user (Admin or Employee)
const registerUser = async (req, res) => {
  try {
    const { userType } = req.body;

    // Validate userType
    if (!userType || !["admin", "employee"].includes(userType)) {
      return res.status(400).json({
        message: "Valid userType is required (admin or employee)",
      });
    }

    // Handle Admin Registration
    if (userType === "admin") {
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
      const existingUser = await User.findOne({ email });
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
      const user = new User({
        name,
        email,
        password,
        userType: "admin",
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
          userType: user.userType,
          organizationId: organization._id,
          organizationName: organization.name,
          uniqueOrganizationId: organization.uniqueOrganizationId,
          accessToken: accessToken,
          refreshToken: refreshToken,
        },
      });
    }
    // Handle Employee Registration
    else if (userType === "employee") {
      const { uniqueOrganizationId, name, email, password } = req.body;

      // Validate required fields for employee
      if (!uniqueOrganizationId || !name || !email || !password) {
        return res.status(400).json({
          message:
            "Unique Organization ID, name, email, and password are required for employee registration",
        });
      }

      // Check if user already exists
      const existingUser = await User.findOne({ email });
      if (existingUser) {
        return res.status(400).json({ message: "User already exists" });
      }

      // Verify organization exists by uniqueOrganizationId
      const organization = await Organization.findOne({ uniqueOrganizationId });
      if (!organization) {
        return res.status(404).json({ message: "Organization not found" });
      }

      if (!organization.isActive) {
        return res.status(400).json({ message: "Organization is not active" });
      }

      // Create employee user
      const user = new User({
        name,
        email,
        password,
        userType: "employee",
        organizationId: organization._id,
        organizationName: organization.name,
        uniqueOrganizationId: organization.uniqueOrganizationId,
      });

      await user.save();

      // Update organization employee count
      organization.employeeCount += 1;
      await organization.save();

      // Generate JWT tokens
      const accessToken = user.generateAuthToken();
      const refreshToken = user.generateRefreshToken();

      // Store refresh token in database
      user.refreshToken = refreshToken;
      await user.save();

      res.status(201).json({
        message: "Employee registered successfully",
        user: {
          id: user._id,
          name: user.name,
          email: user.email,
          userType: user.userType,
          organizationId: organization._id,
          organizationName: organization.name,
          uniqueOrganizationId: organization.uniqueOrganizationId,
          accessToken: accessToken,
          refreshToken: refreshToken,
        },
      });
    }
  } catch (err) {
    console.error(`Error registering user: ${err.message}`);
    res.status(500).json({ message: "Server error" });
  }
};

// Login a user
const loginUser = async (req, res) => {
  try {
    const { email, password } = req.body;

    // Find the user by email and populate organization details
    const user = await User.findOne({ email }).populate(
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
      message: "User logged in successfully",
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        userType: user.userType,
        organizationId: user.organizationId._id,
        organizationName: user.organizationId.name,
        uniqueOrganizationId: user.organizationId.uniqueOrganizationId,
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
    const user = await User.findById(decoded._id).populate(
      "organizationId",
      "name organizationSize uniqueOrganizationId",
    );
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
        userType: user.userType,
        organizationId: user.organizationId._id,
        organizationName: user.organizationId.name,
        uniqueOrganizationId: user.organizationId.uniqueOrganizationId,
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

    // Find the user by ID and populate organization details
    const user = await User.findById(decoded._id).populate(
      "organizationId",
      "name organizationSize uniqueOrganizationId",
    );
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
        userType: user.userType,
        organizationId: user.organizationId._id,
        organizationName: user.organizationId.name,
        uniqueOrganizationId: user.organizationId.uniqueOrganizationId,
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
