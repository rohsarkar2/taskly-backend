import { Admin } from "../../models/admin.model.js";
import { Organization } from "../../models/organization.model.js";
import ApiError from "../../utils/ApiError.js";
import asyncHandler from "../../utils/asyncHandler.js";
import { sendSuccess } from "../../utils/ApiResponse.js";
import {
  assertRequired,
  assertEmail,
  assertPasswordPolicy,
} from "../../utils/validators.js";
import {
  issueTokens,
  verifyRefreshToken,
  extractToken,
  hashResetToken,
  secretsMatch,
  clearPasswordReset,
} from "../../services/auth.service.js";
import { recordActivity } from "../../services/activity.service.js";
import { sendPasswordResetOtp } from "../../services/email.service.js";
import { ACTIVITY_ACTION, RESET_OTP_MAX_ATTEMPTS } from "../../config/constant.js";

/**
 * Builds a human-friendly organization id such as `ACME-482913`.
 */
const generateUniqueOrgId = (organizationName) => {
  const firstWord = organizationName.trim().split(/\s+/)[0];
  const prefix =
    firstWord.replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(0, 10) || "ORG";
  const randomDigits = Math.floor(100000 + Math.random() * 900000);
  return `${prefix}-${randomDigits}`;
};

/**
 * POST /api/v1/admin/auth/register
 * Creates the organization and its first admin, then logs the admin straight in.
 */
export const registerAdmin = asyncHandler(async (req, res) => {
  const {
    organizationName,
    name,
    email,
    password,
    phoneNumber,
    organizationSize,
    industry,
    timezone,
  } = req.body;

  assertRequired(req.body, ["organizationName", "name", "email", "password"]);
  const normalizedEmail = assertEmail(email);
  assertPasswordPolicy(password, { minLength: 6 });

  const existingAdmin = await Admin.findOne({ email: normalizedEmail });
  if (existingAdmin) {
    throw new ApiError(409, "An account with this email already exists");
  }

  // Retry until the generated id does not collide.
  let uniqueOrgId;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    uniqueOrgId = generateUniqueOrgId(organizationName);
    const clash = await Organization.findOne({
      uniqueOrganizationId: uniqueOrgId,
    });
    if (!clash) break;
    uniqueOrgId = null;
  }
  if (!uniqueOrgId) {
    throw new ApiError(500, "Could not allocate a unique organization ID");
  }

  const organization = new Organization({
    name: organizationName,
    uniqueOrganizationId: uniqueOrgId,
    organizationSize: organizationSize || "Small-Team",
    industry: industry || null,
    timezone: timezone || "UTC",
    adminId: null,
  });
  await organization.save();

  const admin = new Admin({
    name,
    email: normalizedEmail,
    password,
    phoneNumber: phoneNumber || null,
    organizationId: organization._id,
    organizationName: organization.name,
    uniqueOrganizationId: organization.uniqueOrganizationId,
  });
  await admin.save();

  organization.adminId = admin._id;
  await organization.save();

  const tokens = await issueTokens(admin);

  await recordActivity({
    organizationId: organization._id,
    action: ACTIVITY_ACTION.ORGANIZATION_UPDATED,
    description: `Organization "${organization.name}" was created`,
    actor: { ...admin.toObject(), userType: "admin" },
    entityType: "organization",
    entityId: organization._id,
    req,
  });

  return sendSuccess(res, 201, "Admin registered successfully", {
    user: admin.toPublicJSON(),
    organization: {
      id: organization._id,
      name: organization.name,
      uniqueOrganizationId: organization.uniqueOrganizationId,
      organizationSize: organization.organizationSize,
    },
    ...tokens,
  });
});

/**
 * POST /api/v1/admin/auth/login
 */
export const loginAdmin = asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  assertRequired(req.body, ["email", "password"]);

  const admin = await Admin.findOne({ email: assertEmail(email) }).populate(
    "organizationId",
    "name organizationSize uniqueOrganizationId logo isActive",
  );

  // A single message for both branches so the endpoint cannot be used to
  // enumerate registered email addresses.
  if (!admin || !(await admin.comparePassword(password))) {
    throw new ApiError(401, "Invalid email or password");
  }

  if (admin.organizationId && admin.organizationId.isActive === false) {
    throw new ApiError(403, "This organization has been deactivated");
  }

  const tokens = await issueTokens(admin);

  return sendSuccess(res, 200, "Admin logged in successfully", {
    user: admin.toPublicJSON(),
    ...tokens,
  });
});

/**
 * GET /api/v1/admin/auth/me
 */
export const getAdminDetails = asyncHandler(async (req, res) => {
  await req.user.populate(
    "organizationId",
    "name organizationSize uniqueOrganizationId logo timezone",
  );
  return sendSuccess(res, 200, "Admin details retrieved successfully", {
    user: req.user.toPublicJSON(),
  });
});

/**
 * PUT /api/v1/admin/auth/me
 */
export const updateAdminProfile = asyncHandler(async (req, res) => {
  const { name, phoneNumber, designation, avatar } = req.body;
  const admin = req.user;

  if (name !== undefined) admin.name = name;
  if (phoneNumber !== undefined) admin.phoneNumber = phoneNumber;
  if (designation !== undefined) admin.designation = designation;
  if (avatar !== undefined) admin.avatar = avatar;

  await admin.save();
  return sendSuccess(res, 200, "Profile updated successfully", {
    user: admin.toPublicJSON(),
  });
});

/**
 * POST /api/v1/admin/auth/logout
 */
export const logoutAdmin = asyncHandler(async (req, res) => {
  const admin = req.user;
  admin.loggedIn = false;
  admin.refreshToken = null;
  await admin.save();
  return sendSuccess(res, 200, "Admin logged out successfully");
});

/**
 * POST /api/v1/admin/auth/refresh-token
 * Rotates the refresh token so a stolen token has a short useful life.
 */
export const refreshAdminToken = asyncHandler(async (req, res) => {
  const incoming = extractToken(req);
  const decoded = verifyRefreshToken(incoming);

  const admin = await Admin.findById(decoded._id).populate(
    "organizationId",
    "name organizationSize uniqueOrganizationId logo",
  );
  if (!admin || admin.refreshToken !== incoming) {
    throw new ApiError(401, "Invalid refresh token");
  }

  const tokens = await issueTokens(admin, { markLoggedIn: false });

  return sendSuccess(res, 200, "Access token refreshed successfully", {
    user: admin.toPublicJSON(),
    ...tokens,
  });
});

/**
 * POST /api/v1/admin/auth/change-password
 */
export const changeAdminPassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  assertRequired(req.body, ["currentPassword", "newPassword"]);

  const admin = await Admin.findById(req.user._id);
  if (!(await admin.comparePassword(currentPassword))) {
    throw new ApiError(400, "Current password is incorrect");
  }
  if (currentPassword === newPassword) {
    throw new ApiError(400, "New password must differ from the current one");
  }

  const organization = await Organization.findById(admin.organizationId).select(
    "securitySettings",
  );
  assertPasswordPolicy(
    newPassword,
    organization?.securitySettings?.passwordPolicy,
  );

  admin.password = newPassword;
  // Force a re-login everywhere; the old refresh token is now useless.
  admin.refreshToken = null;
  admin.loggedIn = false;
  await admin.save();

  return sendSuccess(res, 200, "Password changed successfully. Please log in again.");
});

/**
 * POST /api/v1/admin/auth/forgot-password
 *
 * Step 1 of 3. Issues a six-digit OTP.
 *
 * Always answers 200 so the endpoint cannot confirm whether an email is
 * registered. In development the raw code is echoed back because there is no
 * mail transport wired up yet.
 */
export const forgotAdminPassword = asyncHandler(async (req, res) => {
  const { email } = req.body;
  assertRequired(req.body, ["email"]);

  const admin = await Admin.findOne({ email: assertEmail(email) });
  const genericMessage =
    "If an account exists for that email, a verification code has been sent.";

  if (!admin) return sendSuccess(res, 200, genericMessage);

  const rawOtp = admin.createPasswordResetOtp();
  // Requesting a new code cancels any token an earlier verification handed out.
  admin.passwordResetToken = null;
  admin.passwordResetExpires = null;
  await admin.save();

  // Not awaited: see the note on sendPasswordResetOtp. Waiting on SMTP here
  // would make this endpoint slower for real accounts than for made-up ones.
  sendPasswordResetOtp({
    to: admin.email,
    name: admin.name,
    otp: rawOtp,
    organizationName: admin.organizationName,
  });

  return sendSuccess(res, 200, genericMessage, {
    ...(process.env.NODE_ENV !== "production"
      ? { otp: rawOtp, expiresAt: admin.passwordResetOtpExpires }
      : {}),
  });
});

/**
 * POST /api/v1/admin/auth/verify-reset-otp
 *
 * Step 2 of 3. Trades a correct OTP for the short-lived token that step 3
 * consumes, and burns the OTP either way — on success, or once the attempt
 * budget is spent.
 *
 * Unlike the token lookup below, this has to find the account by email before
 * it can check anything, so every failure path answers with the same message to
 * avoid confirming which addresses are registered.
 */
export const verifyAdminResetOtp = asyncHandler(async (req, res) => {
  const { email, otp } = req.body;
  assertRequired(req.body, ["email", "otp"]);

  const admin = await Admin.findOne({ email: assertEmail(email) }).select(
    "+passwordResetOtp +passwordResetOtpExpires +passwordResetOtpAttempts",
  );

  const rejection = new ApiError(
    400,
    "The verification code is invalid or has expired",
  );

  if (
    !admin?.passwordResetOtp ||
    !admin.passwordResetOtpExpires ||
    admin.passwordResetOtpExpires <= new Date()
  ) {
    throw rejection;
  }

  if (!secretsMatch(hashResetToken(otp), admin.passwordResetOtp)) {
    admin.passwordResetOtpAttempts += 1;
    const exhausted = admin.passwordResetOtpAttempts >= RESET_OTP_MAX_ATTEMPTS;
    if (exhausted) clearPasswordReset(admin);
    await admin.save();

    throw exhausted
      ? new ApiError(
          400,
          "Too many incorrect attempts. Please request a new verification code.",
        )
      : rejection;
  }

  clearPasswordReset(admin);
  const rawToken = admin.createPasswordResetToken();
  await admin.save();

  return sendSuccess(res, 200, "Verification code accepted", {
    resetToken: rawToken,
    expiresAt: admin.passwordResetExpires,
  });
});

/**
 * POST /api/v1/admin/auth/reset-password
 *
 * Step 3 of 3. Takes the token minted by `verify-reset-otp`, never the OTP —
 * the code alone cannot change a password.
 */
export const resetAdminPassword = asyncHandler(async (req, res) => {
  const { token, newPassword } = req.body;
  assertRequired(req.body, ["token", "newPassword"]);

  const admin = await Admin.findOne({
    passwordResetToken: hashResetToken(token),
    passwordResetExpires: { $gt: new Date() },
  }).select("+passwordResetToken +passwordResetExpires");

  if (!admin) throw new ApiError(400, "Password reset token is invalid or has expired");

  const organization = await Organization.findById(admin.organizationId).select(
    "securitySettings",
  );
  assertPasswordPolicy(
    newPassword,
    organization?.securitySettings?.passwordPolicy,
  );

  admin.password = newPassword;
  clearPasswordReset(admin);
  admin.refreshToken = null;
  admin.loggedIn = false;
  await admin.save();

  return sendSuccess(res, 200, "Password reset successfully. Please log in.");
});
