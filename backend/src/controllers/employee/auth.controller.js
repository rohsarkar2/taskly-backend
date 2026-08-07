import { Employee } from "../../models/employee.model.js";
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
} from "../../services/auth.service.js";
import { recordActivity } from "../../services/activity.service.js";
import { notify } from "../../services/notification.service.js";
import {
  ACTIVITY_ACTION,
  EMPLOYEE_STATUS,
  NOTIFICATION_TYPE,
  ROLES,
} from "../../config/constant.js";

/**
 * POST /api/v1/employee/auth/register
 *
 * The employee supplies the organization's public id. The account is created as
 * a pending team member and stays locked out of every organization resource
 * until an admin approves it.
 */
export const registerEmployee = asyncHandler(async (req, res) => {
  const { uniqueOrganizationId, name, email, password, phoneNumber } = req.body;
  assertRequired(req.body, ["uniqueOrganizationId", "name", "email", "password"]);

  const normalizedEmail = assertEmail(email);

  const organization = await Organization.findOne({
    uniqueOrganizationId: String(uniqueOrganizationId).toUpperCase().trim(),
  });
  if (!organization) {
    throw new ApiError(404, "No organization found for that Organization ID");
  }
  if (!organization.isActive) {
    throw new ApiError(403, "This organization is not accepting registrations");
  }

  assertPasswordPolicy(password, organization.securitySettings?.passwordPolicy);

  const existing = await Employee.findOne({ email: normalizedEmail });
  if (existing) {
    throw new ApiError(409, "An account with this email already exists");
  }

  const autoApprove =
    organization.workflowSettings?.autoApproveEmployeeRegistration === true;

  const employee = new Employee({
    name,
    email: normalizedEmail,
    password,
    phoneNumber: phoneNumber || null,
    organizationId: organization._id,
    organizationName: organization.name,
    uniqueOrganizationId: organization.uniqueOrganizationId,
    role: ROLES.TEAM_MEMBER,
    status: autoApprove ? EMPLOYEE_STATUS.ACTIVE : EMPLOYEE_STATUS.PENDING,
    approvedAt: autoApprove ? new Date() : null,
  });
  await employee.save();

  if (autoApprove) {
    await Organization.findByIdAndUpdate(organization._id, {
      $inc: { employeeCount: 1 },
    });
  }

  // A token is issued immediately so the app can poll approval status, but the
  // `requireApprovedEmployee` guard still blocks every organization resource.
  const tokens = await issueTokens(employee, { markLoggedIn: false });

  if (!autoApprove && organization.notificationSettings?.employeeRegistration !== false) {
    const admins = await Admin.find({ organizationId: organization._id }).select("_id");
    await Promise.all(
      admins.map((admin) =>
        notify({
          organizationId: organization._id,
          recipientId: admin._id,
          recipientModel: "Admin",
          type: NOTIFICATION_TYPE.EMPLOYEE_REGISTERED,
          title: "New employee registration",
          message: `${employee.name} (${employee.email}) requested to join your organization.`,
          entityType: "employee",
          entityId: employee._id,
        }),
      ),
    );
  }

  await recordActivity({
    organizationId: organization._id,
    action: ACTIVITY_ACTION.EMPLOYEE_REGISTERED,
    description: `${employee.name} registered and is awaiting approval`,
    actor: { ...employee.toObject(), userType: "employee" },
    entityType: "employee",
    entityId: employee._id,
    req,
  });

  return sendSuccess(
    res,
    201,
    autoApprove
      ? "Registration successful. Your account is active."
      : "Registration successful. Your account is pending admin approval.",
    {
      user: employee.toPublicJSON(),
      organization: {
        id: organization._id,
        name: organization.name,
        uniqueOrganizationId: organization.uniqueOrganizationId,
      },
      ...tokens,
    },
  );
});

/** POST /api/v1/employee/auth/login */
export const loginEmployee = asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  assertRequired(req.body, ["email", "password"]);

  const employee = await Employee.findOne({ email: assertEmail(email) }).populate(
    "organizationId",
    "name organizationSize uniqueOrganizationId logo isActive",
  );

  if (!employee || !(await employee.comparePassword(password))) {
    throw new ApiError(401, "Invalid email or password");
  }

  if (employee.status === EMPLOYEE_STATUS.REJECTED) {
    throw new ApiError(403, "Your registration request was rejected");
  }
  if (employee.status === EMPLOYEE_STATUS.SUSPENDED) {
    throw new ApiError(403, "Your account has been suspended. Contact your admin.");
  }
  if (employee.status === EMPLOYEE_STATUS.REMOVED) {
    throw new ApiError(403, "Your account has been removed from the organization");
  }
  if (employee.organizationId && employee.organizationId.isActive === false) {
    throw new ApiError(403, "This organization has been deactivated");
  }

  const tokens = await issueTokens(employee);

  return sendSuccess(
    res,
    200,
    employee.status === EMPLOYEE_STATUS.PENDING
      ? "Logged in. Your account is still pending admin approval."
      : "Employee logged in successfully",
    {
      user: employee.toPublicJSON(),
      approvalPending: employee.status === EMPLOYEE_STATUS.PENDING,
      ...tokens,
    },
  );
});

/** POST /api/v1/employee/auth/logout */
export const logoutEmployee = asyncHandler(async (req, res) => {
  const employee = req.user;
  employee.loggedIn = false;
  employee.refreshToken = null;
  await employee.save();
  return sendSuccess(res, 200, "Employee logged out successfully");
});

/** POST /api/v1/employee/auth/refresh-token */
export const refreshEmployeeToken = asyncHandler(async (req, res) => {
  const incoming = extractToken(req);
  const decoded = verifyRefreshToken(incoming);

  const employee = await Employee.findById(decoded._id).populate(
    "organizationId",
    "name organizationSize uniqueOrganizationId logo",
  );
  if (!employee || employee.refreshToken !== incoming) {
    throw new ApiError(401, "Invalid refresh token");
  }
  if (
    [EMPLOYEE_STATUS.REJECTED, EMPLOYEE_STATUS.REMOVED, EMPLOYEE_STATUS.SUSPENDED].includes(
      employee.status,
    )
  ) {
    throw new ApiError(403, "This account is no longer active");
  }

  const tokens = await issueTokens(employee, { markLoggedIn: false });

  return sendSuccess(res, 200, "Access token refreshed successfully", {
    user: employee.toPublicJSON(),
    ...tokens,
  });
});

/**
 * GET /api/v1/employee/auth/initialize
 * App bootstrap: returns the caller plus their organization and approval state.
 */
export const initializeEmployee = asyncHandler(async (req, res) => {
  const employee = await Employee.findById(req.user._id).populate(
    "organizationId",
    "name uniqueOrganizationId logo timezone workingDays workingHours workflowSettings",
  );
  if (!employee) throw new ApiError(404, "Employee not found");

  return sendSuccess(res, 200, "Employee initialized successfully", {
    user: employee.toPublicJSON(),
    organization: employee.organizationId,
    approvalPending: employee.status === EMPLOYEE_STATUS.PENDING,
  });
});

/** POST /api/v1/employee/auth/change-password */
export const changeEmployeePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  assertRequired(req.body, ["currentPassword", "newPassword"]);

  const employee = await Employee.findById(req.user._id);
  if (!(await employee.comparePassword(currentPassword))) {
    throw new ApiError(400, "Current password is incorrect");
  }
  if (currentPassword === newPassword) {
    throw new ApiError(400, "New password must differ from the current one");
  }

  const organization = await Organization.findById(employee.organizationId).select(
    "securitySettings",
  );
  assertPasswordPolicy(newPassword, organization?.securitySettings?.passwordPolicy);

  employee.password = newPassword;
  employee.refreshToken = null;
  employee.loggedIn = false;
  await employee.save();

  return sendSuccess(res, 200, "Password changed successfully. Please log in again.");
});

/** POST /api/v1/employee/auth/forgot-password */
export const forgotEmployeePassword = asyncHandler(async (req, res) => {
  const { email } = req.body;
  assertRequired(req.body, ["email"]);

  const employee = await Employee.findOne({ email: assertEmail(email) });
  const genericMessage =
    "If an account exists for that email, a password reset link has been sent.";

  if (!employee) return sendSuccess(res, 200, genericMessage);

  const rawToken = employee.createPasswordResetToken();
  await employee.save();

  return sendSuccess(res, 200, genericMessage, {
    ...(process.env.NODE_ENV !== "production"
      ? { resetToken: rawToken, expiresAt: employee.passwordResetExpires }
      : {}),
  });
});

/** POST /api/v1/employee/auth/reset-password */
export const resetEmployeePassword = asyncHandler(async (req, res) => {
  const { token, newPassword } = req.body;
  assertRequired(req.body, ["token", "newPassword"]);

  const employee = await Employee.findOne({
    passwordResetToken: hashResetToken(token),
    passwordResetExpires: { $gt: new Date() },
  }).select("+passwordResetToken +passwordResetExpires");

  if (!employee) {
    throw new ApiError(400, "Password reset token is invalid or has expired");
  }

  const organization = await Organization.findById(employee.organizationId).select(
    "securitySettings",
  );
  assertPasswordPolicy(newPassword, organization?.securitySettings?.passwordPolicy);

  employee.password = newPassword;
  employee.passwordResetToken = null;
  employee.passwordResetExpires = null;
  employee.refreshToken = null;
  employee.loggedIn = false;
  await employee.save();

  return sendSuccess(res, 200, "Password reset successfully. Please log in.");
});
