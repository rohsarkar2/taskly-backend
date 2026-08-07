import jwt from "jsonwebtoken";
import { Admin } from "../models/admin.model.js";
import { Employee } from "../models/employee.model.js";
import { JWT_SECRET, EMPLOYEE_STATUS } from "../config/constant.js";
import ApiError from "../utils/ApiError.js";
import asyncHandler from "../utils/asyncHandler.js";

/**
 * Verifies the bearer access token and attaches the caller to `req.user`.
 * `req.userType` is "admin" or "employee"; `req.user.userType` mirrors it so
 * downstream helpers can branch off a single object.
 */
export const verifyToken = asyncHandler(async (req, _res, next) => {
  const token = req.headers.authorization?.startsWith("Bearer ")
    ? req.headers.authorization.split(" ")[1]
    : null;

  if (!token) throw new ApiError(401, "Access token is required");

  let decoded;
  try {
    decoded = jwt.verify(token, JWT_SECRET);
  } catch (err) {
    if (err.name === "TokenExpiredError") {
      throw new ApiError(401, "Access token expired");
    }
    throw new ApiError(401, "Invalid access token");
  }

  const Model = decoded.userType === "admin" ? Admin : Employee;
  const user = await Model.findById(decoded._id).select("-password -refreshToken");

  if (!user) throw new ApiError(401, "Invalid access token");

  user.userType = decoded.userType;
  req.user = user;
  req.userType = decoded.userType;
  req.organizationId = user.organizationId;
  next();
});

/** Restricts a route to organization admins. */
export const verifyAdmin = (req, _res, next) => {
  if (!req.user) throw new ApiError(401, "Authentication required");
  if (req.userType !== "admin") throw new ApiError(403, "Admin access required");
  next();
};

/** Restricts a route to employees (any role). */
export const verifyEmployee = (req, _res, next) => {
  if (!req.user) throw new ApiError(401, "Authentication required");
  if (req.userType !== "employee") {
    throw new ApiError(403, "Employee access required");
  }
  next();
};

/**
 * Blocks employees whose account has not been approved yet, or that has been
 * suspended / removed. Admins always pass.
 */
export const requireApprovedEmployee = (req, _res, next) => {
  if (!req.user) throw new ApiError(401, "Authentication required");
  if (req.userType === "admin") return next();

  const { status } = req.user;
  if (status === EMPLOYEE_STATUS.PENDING) {
    throw new ApiError(
      403,
      "Your account is awaiting admin approval. You cannot access organization resources yet.",
    );
  }
  if (status === EMPLOYEE_STATUS.REJECTED) {
    throw new ApiError(403, "Your registration request was rejected");
  }
  if (status === EMPLOYEE_STATUS.SUSPENDED) {
    throw new ApiError(403, "Your account has been suspended");
  }
  if (status === EMPLOYEE_STATUS.REMOVED) {
    throw new ApiError(403, "Your account has been removed from the organization");
  }
  next();
};

/**
 * Role gate usable by both clients, e.g. `requireRole("admin", "manager")`.
 */
export const requireRole =
  (...allowedRoles) =>
  (req, _res, next) => {
    if (!req.user) throw new ApiError(401, "Authentication required");
    const role = req.userType === "admin" ? "admin" : req.user.role;
    if (!allowedRoles.includes(role)) {
      throw new ApiError(
        403,
        `This action requires one of the following roles: ${allowedRoles.join(", ")}`,
      );
    }
    next();
  };

/** Convenience alias used by routes that both clients share. */
export const verifyAnyUser = verifyToken;
