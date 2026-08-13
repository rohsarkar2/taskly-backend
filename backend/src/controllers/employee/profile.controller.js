import { Employee } from "../../models/employee.model.js";
import { Organization } from "../../models/organization.model.js";
import ApiError from "../../utils/ApiError.js";
import asyncHandler from "../../utils/asyncHandler.js";
import { sendSuccess } from "../../utils/ApiResponse.js";
import { saveUpload } from "../../services/storage.service.js";

/** GET /api/v1/employee/profile */
export const getProfile = asyncHandler(async (req, res) => {
  const employee = await Employee.findById(req.user._id);
  if (!employee) throw new ApiError(404, "Employee not found");

  return sendSuccess(res, 200, "Profile retrieved successfully", {
    user: employee.toPublicJSON(),
  });
});

/**
 * PUT /api/v1/employee/profile
 * Role and status are deliberately not editable here — only an admin can
 * change them.
 */
export const updateProfile = asyncHandler(async (req, res) => {
  const { name, phoneNumber, designation, department, avatar } = req.body;
  const employee = await Employee.findById(req.user._id);
  if (!employee) throw new ApiError(404, "Employee not found");

  if (name !== undefined) employee.name = name;
  if (phoneNumber !== undefined) employee.phoneNumber = phoneNumber;
  if (designation !== undefined) employee.designation = designation;
  if (department !== undefined) employee.department = department;
  if (avatar !== undefined) employee.avatar = avatar;

  await employee.save();

  return sendSuccess(res, 200, "Profile updated successfully", {
    user: employee.toPublicJSON(),
  });
});

/** POST /api/v1/employee/profile/avatar (multipart: `avatar`) */
export const uploadProfilePicture = asyncHandler(async (req, res) => {
  if (!req.file) throw new ApiError(400, "An avatar file is required");

  const employee = await Employee.findById(req.user._id);
  if (!employee) throw new ApiError(404, "Employee not found");

  // Keyed to the employee so each re-upload overwrites their previous avatar.
  const record = await saveUpload(
    req.file,
    req.user,
    "avatar",
    `employee-${employee._id}`,
  );
  employee.avatar = record.url;
  await employee.save();

  return sendSuccess(res, 200, "Profile picture updated successfully", {
    avatar: employee.avatar,
    file: record,
  });
});

/** GET /api/v1/employee/profile/role */
export const getAssignedRole = asyncHandler(async (req, res) =>
  sendSuccess(res, 200, "Role retrieved successfully", {
    role: req.user.role,
    status: req.user.status,
  }),
);

/** GET /api/v1/employee/organization */
export const getMyOrganization = asyncHandler(async (req, res) => {
  const organization = await Organization.findById(req.user.organizationId).select(
    "name uniqueOrganizationId logo industry website timezone workingDays workingHours employeeCount workflowSettings",
  );
  if (!organization) throw new ApiError(404, "Organization not found");

  return sendSuccess(res, 200, "Organization retrieved successfully", {
    organization,
  });
});
