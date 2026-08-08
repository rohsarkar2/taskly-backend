import mongoose from "mongoose";
import bcrypt from "bcrypt";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import {
  JWT_SECRET,
  JWT_EXPIRES_IN,
  REFRESH_TOKEN_SECRET,
  REFRESH_TOKEN_EXPIRES_IN,
  RESET_TOKEN_EXPIRES_MS,
  RESET_OTP_LENGTH,
  RESET_OTP_EXPIRES_MS,
  EMPLOYEE_ROLES,
  EMPLOYEE_STATUS,
  EMPLOYEE_STATUSES,
  ROLES,
} from "../config/constant.js";

const employeeSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      match: [
        /^\w+([.-]?\w+)*@\w+([.-]?\w+)*(\.\w{2,})+$/,
        "Please enter a valid email address",
      ],
    },
    password: {
      type: String,
      required: true,
      minLength: 6,
    },
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
      index: true,
    },
    organizationName: {
      type: String,
      required: true,
    },
    uniqueOrganizationId: {
      type: String,
      required: true,
    },
    phoneNumber: {
      type: String,
      trim: true,
      default: null,
    },
    avatar: {
      type: String,
      default: null,
    },
    designation: {
      type: String,
      trim: true,
      default: null,
    },
    department: {
      type: String,
      trim: true,
      default: null,
    },
    // Every employee joins as a team member and is promoted on approval.
    role: {
      type: String,
      enum: EMPLOYEE_ROLES,
      default: ROLES.TEAM_MEMBER,
      index: true,
    },
    status: {
      type: String,
      enum: EMPLOYEE_STATUSES,
      default: EMPLOYEE_STATUS.PENDING,
      index: true,
    },
    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null,
    },
    approvedAt: { type: Date, default: null },
    rejectedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null,
    },
    rejectedAt: { type: Date, default: null },
    rejectionReason: { type: String, default: null },
    suspendedAt: { type: Date, default: null },
    suspensionReason: { type: String, default: null },
    loggedIn: {
      type: Boolean,
      default: false,
    },
    lastLoginAt: {
      type: Date,
      default: null,
    },
    refreshToken: {
      type: String,
      default: null,
    },
    // Hash of the six-digit code mailed out by forgot-password.
    passwordResetOtp: {
      type: String,
      default: null,
      select: false,
    },
    passwordResetOtpExpires: {
      type: Date,
      default: null,
      select: false,
    },
    passwordResetOtpAttempts: {
      type: Number,
      default: 0,
      select: false,
    },
    // Issued only once the OTP above has been verified.
    passwordResetToken: {
      type: String,
      default: null,
      select: false,
    },
    passwordResetExpires: {
      type: Date,
      default: null,
      select: false,
    },
  },
  {
    timestamps: true,
  },
);

employeeSchema.index({ organizationId: 1, status: 1 });
employeeSchema.index({ organizationId: 1, role: 1 });

// Pre-save hook to hash the password before saving the employee
employeeSchema.pre("save", async function () {
  if (!this.isModified("password")) {
    return;
  }
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
});

// Method to compare the provided password with the hashed password in the database
employeeSchema.methods.comparePassword = async function (password) {
  return await bcrypt.compare(password, this.password);
};

// Method to generate JWT access token
employeeSchema.methods.generateAuthToken = function () {
  return jwt.sign(
    {
      _id: this._id,
      email: this.email,
      userType: "employee",
      role: this.role,
      organizationId: this.organizationId,
    },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN },
  );
};

/**
 * Generates a refresh token.
 *
 * `jti` is random so every issue produces a distinct token string. Without it
 * two refreshes inside the same second would sign an identical payload — `iat`
 * only has second resolution — and rotation would silently be a no-op.
 */
employeeSchema.methods.generateRefreshToken = function () {
  return jwt.sign(
    {
      _id: this._id,
      userType: "employee",
      jti: crypto.randomBytes(16).toString("hex"),
    },
    REFRESH_TOKEN_SECRET,
    { expiresIn: REFRESH_TOKEN_EXPIRES_IN },
  );
};

/**
 * Creates the single-use OTP that starts a password reset. Only the hash is
 * persisted, and the attempt counter is reset so a fresh code always gets a
 * full budget of tries. `randomInt` rather than `Math.random`: the code is a
 * credential, so it has to be unpredictable, not merely spread out.
 */
employeeSchema.methods.createPasswordResetOtp = function () {
  const ceiling = 10 ** RESET_OTP_LENGTH;
  const rawOtp = String(crypto.randomInt(0, ceiling)).padStart(
    RESET_OTP_LENGTH,
    "0",
  );
  this.passwordResetOtp = crypto
    .createHash("sha256")
    .update(rawOtp)
    .digest("hex");
  this.passwordResetOtpExpires = new Date(Date.now() + RESET_OTP_EXPIRES_MS);
  this.passwordResetOtpAttempts = 0;
  return rawOtp;
};

/** Issued only after an OTP has been verified. */
employeeSchema.methods.createPasswordResetToken = function () {
  const rawToken = crypto.randomBytes(32).toString("hex");
  this.passwordResetToken = crypto
    .createHash("sha256")
    .update(rawToken)
    .digest("hex");
  this.passwordResetExpires = new Date(Date.now() + RESET_TOKEN_EXPIRES_MS);
  return rawToken;
};

employeeSchema.methods.toPublicJSON = function () {
  return {
    id: this._id,
    name: this.name,
    email: this.email,
    userType: "employee",
    role: this.role,
    status: this.status,
    phoneNumber: this.phoneNumber,
    avatar: this.avatar,
    designation: this.designation,
    department: this.department,
    organizationId: this.organizationId?._id || this.organizationId,
    organizationName: this.organizationId?.name || this.organizationName,
    uniqueOrganizationId:
      this.organizationId?.uniqueOrganizationId || this.uniqueOrganizationId,
    approvedAt: this.approvedAt,
    lastLoginAt: this.lastLoginAt,
    createdAt: this.createdAt,
  };
};

export const Employee = mongoose.model("Employee", employeeSchema);
export default Employee;
