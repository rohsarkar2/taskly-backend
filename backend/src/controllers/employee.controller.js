import { Employee } from "../models/employee.model.js";
import { Organization } from "../models/organization.model.js";
import jwt from "jsonwebtoken";
import { REFRESH_TOKEN_SECRET, JWT_SECRET } from "../config/constant.js";

// Register Employee
const registerEmployee = async (req, res) => {
  try {
    const { uniqueOrganizationId, name, email, password } = req.body;

    // Validate required fields for employee
    if (!uniqueOrganizationId || !name || !email || !password) {
      return res.status(400).json({
        message:
          "Unique Organization ID, name, email, and password are required for employee registration",
      });
    }

    // Check if user already exists
    const existingUser = await Employee.findOne({ email });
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
    const user = new Employee({
      name,
      email,
      password,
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
        userType: "employee",
        organizationId: organization._id,
        organizationName: organization.name,
        uniqueOrganizationId: organization.uniqueOrganizationId,
        accessToken: accessToken,
        refreshToken: refreshToken,
      },
    });
  } catch (err) {
    console.error(`Error registering employee: ${err.message}`);
    res.status(500).json({ message: "Server error" });
  }
};

// Employee Login
const loginEmployee = async (req, res) => {
  try {
    const { email, password } = req.body;

    // Find the employee user by email and populate organization details
    const user = await Employee.findOne({ email }).populate(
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
      message: "Employee logged in successfully",
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        userType: "employee",
        organizationId: user.organizationId._id,
        organizationName: user.organizationId.name,
        uniqueOrganizationId: user.organizationId.uniqueOrganizationId,
        accessToken: accessToken,
        refreshToken: refreshToken,
      },
    });
  } catch (err) {
    console.error(`Error logging in employee: ${err.message}`);
    res.status(500).json({ message: "Server error" });
  }
};

// Employee Logout
const logoutEmployee = async (req, res) => {
  try {
    // User is already attached to req by verifyToken middleware
    const user = req.user;

    // Employee model doesn't have userType field, middleware already verified it's employee

    // Update the user's loggedIn status
    user.loggedIn = false;
    user.refreshToken = null; // Clear refresh token
    await user.save();

    res.status(200).json({ message: "Employee logged out successfully" });
  } catch (err) {
    console.error(`Error logging out employee: ${err.message}`);
    res.status(500).json({ message: "Server error" });
  }
};

// Refresh Employee Access Token
const refreshEmployeeToken = async (req, res) => {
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

    // Find the employee user and check if the refresh token matches
    const user = await Employee.findOne({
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
        userType: "employee",
        organizationId: user.organizationId._id,
        organizationName: user.organizationId.name,
        uniqueOrganizationId: user.organizationId.uniqueOrganizationId,
      },
    });
  } catch (err) {
    console.error(`Error refreshing employee token: ${err.message}`);
    res.status(500).json({ message: "Server error" });
  }
};

// Employee Initialize
const employeeInitialize = async (req, res) => {
  try {
    const token = req.headers.authorization?.split(" ")[1];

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

    // Find the employee user by ID and populate organization details
    const user = await Employee.findOne({
      _id: decoded._id,
    }).populate("organizationId", "name organizationSize uniqueOrganizationId");

    if (!user) {
      return res.status(404).json({ message: "Employee not found" });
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
      message: "Employee initialized successfully",
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        userType: "employee",
        organizationId: user.organizationId._id,
        organizationName: user.organizationId.name,
        uniqueOrganizationId: user.organizationId.uniqueOrganizationId,
        accessToken: accessToken,
        refreshToken: refreshToken,
      },
    });
  } catch (err) {
    console.error(`Error initializing employee: ${err.message}`);
    res.status(500).json({ message: "Server error" });
  }
};

export {
  registerEmployee,
  loginEmployee,
  logoutEmployee,
  refreshEmployeeToken,
  employeeInitialize,
};
