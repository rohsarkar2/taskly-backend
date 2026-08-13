import { Organization } from "../../models/organization.model.js";
import ApiError from "../../utils/ApiError.js";
import asyncHandler from "../../utils/asyncHandler.js";
import { sendSuccess } from "../../utils/ApiResponse.js";
import { recordActivity } from "../../services/activity.service.js";
import { saveUpload } from "../../services/storage.service.js";
import { ACTIVITY_ACTION } from "../../config/constant.js";

const loadOrganization = async (organizationId) => {
  const organization = await Organization.findById(organizationId);
  if (!organization) throw new ApiError(404, "Organization not found");
  return organization;
};

/** GET /api/v1/admin/organization */
export const getOrganization = asyncHandler(async (req, res) => {
  const organization = await loadOrganization(req.user.organizationId);
  return sendSuccess(res, 200, "Organization retrieved successfully", {
    organization,
  });
});

/** PUT /api/v1/admin/organization */
export const updateOrganization = asyncHandler(async (req, res) => {
  const organization = await loadOrganization(req.user.organizationId);

  const editable = [
    "name",
    "organizationSize",
    "industry",
    "website",
    "contactEmail",
    "contactPhone",
    "address",
    "description",
    "timezone",
    "workingDays",
    "workingHours",
  ];

  const changed = [];
  editable.forEach((field) => {
    if (req.body[field] !== undefined) {
      organization[field] = req.body[field];
      changed.push(field);
    }
  });

  if (!changed.length) throw new ApiError(400, "No updatable fields supplied");

  await organization.save();

  await recordActivity({
    organizationId: organization._id,
    action: ACTIVITY_ACTION.ORGANIZATION_UPDATED,
    description: `Organization details updated (${changed.join(", ")})`,
    actor: req.user,
    entityType: "organization",
    entityId: organization._id,
    meta: { changed },
    req,
  });

  return sendSuccess(res, 200, "Organization updated successfully", {
    organization,
  });
});

/** POST /api/v1/admin/organization/logo (multipart: `logo`) */
export const uploadOrganizationLogo = asyncHandler(async (req, res) => {
  if (!req.file) throw new ApiError(400, "A logo file is required");

  const organization = await loadOrganization(req.user.organizationId);
  // A stable public ID keyed to the org means re-uploading a logo replaces the
  // old image instead of leaving an unreferenced one behind in Cloudinary.
  const record = await saveUpload(
    req.file,
    req.user,
    "logo",
    `org-${organization._id}`,
  );
  organization.logo = record.url;
  await organization.save();

  await recordActivity({
    organizationId: organization._id,
    action: ACTIVITY_ACTION.ORGANIZATION_UPDATED,
    description: "Organization logo updated",
    actor: req.user,
    entityType: "organization",
    entityId: organization._id,
    req,
  });

  return sendSuccess(res, 200, "Logo uploaded successfully", {
    logo: organization.logo,
    file: record,
  });
});

/** GET /api/v1/admin/organization/settings */
export const getSettings = asyncHandler(async (req, res) => {
  const organization = await Organization.findById(
    req.user.organizationId,
  ).select(
    "workflowSettings securitySettings notificationSettings workingDays workingHours timezone",
  );
  if (!organization) throw new ApiError(404, "Organization not found");

  return sendSuccess(res, 200, "Settings retrieved successfully", {
    settings: {
      workflow: organization.workflowSettings,
      security: organization.securitySettings,
      notifications: organization.notificationSettings,
      workingDays: organization.workingDays,
      workingHours: organization.workingHours,
      timezone: organization.timezone,
    },
  });
});

/**
 * Merges a partial settings payload onto an existing subdocument so callers can
 * PUT a single flag without resending the whole group.
 */
const mergeInto = (target, payload) => {
  Object.entries(payload || {}).forEach(([key, value]) => {
    if (value === undefined) return;
    if (
      value !== null &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      target[key] &&
      typeof target[key] === "object"
    ) {
      mergeInto(target[key], value);
    } else {
      target[key] = value;
    }
  });
  return target;
};

/** PUT /api/v1/admin/organization/settings/workflow */
export const updateWorkflowSettings = asyncHandler(async (req, res) => {
  const organization = await loadOrganization(req.user.organizationId);
  mergeInto(organization.workflowSettings, req.body);
  organization.markModified("workflowSettings");
  await organization.save();

  await recordActivity({
    organizationId: organization._id,
    action: ACTIVITY_ACTION.SETTINGS_CHANGED,
    description: "Workflow settings updated",
    actor: req.user,
    entityType: "organization",
    entityId: organization._id,
    meta: { group: "workflow", changed: Object.keys(req.body || {}) },
    req,
  });

  return sendSuccess(res, 200, "Workflow settings updated successfully", {
    workflow: organization.workflowSettings,
  });
});

/** PUT /api/v1/admin/organization/settings/security */
export const updateSecuritySettings = asyncHandler(async (req, res) => {
  const organization = await loadOrganization(req.user.organizationId);
  mergeInto(organization.securitySettings, req.body);
  organization.markModified("securitySettings");
  await organization.save();

  await recordActivity({
    organizationId: organization._id,
    action: ACTIVITY_ACTION.SETTINGS_CHANGED,
    description: "Security settings updated",
    actor: req.user,
    entityType: "organization",
    entityId: organization._id,
    meta: { group: "security", changed: Object.keys(req.body || {}) },
    req,
  });

  return sendSuccess(res, 200, "Security settings updated successfully", {
    security: organization.securitySettings,
  });
});

/** PUT /api/v1/admin/organization/settings/notifications */
export const updateNotificationSettings = asyncHandler(async (req, res) => {
  const organization = await loadOrganization(req.user.organizationId);
  mergeInto(organization.notificationSettings, req.body);
  organization.markModified("notificationSettings");
  await organization.save();

  await recordActivity({
    organizationId: organization._id,
    action: ACTIVITY_ACTION.SETTINGS_CHANGED,
    description: "Notification preferences updated",
    actor: req.user,
    entityType: "organization",
    entityId: organization._id,
    meta: { group: "notifications", changed: Object.keys(req.body || {}) },
    req,
  });

  return sendSuccess(res, 200, "Notification settings updated successfully", {
    notifications: organization.notificationSettings,
  });
});

/** PUT /api/v1/admin/organization/settings/schedule */
export const updateScheduleSettings = asyncHandler(async (req, res) => {
  const { workingDays, workingHours, timezone } = req.body;
  const organization = await loadOrganization(req.user.organizationId);

  if (workingDays !== undefined) {
    if (!Array.isArray(workingDays)) {
      throw new ApiError(400, "workingDays must be an array of day names");
    }
    organization.workingDays = workingDays.map((d) => String(d).toLowerCase());
  }
  if (workingHours !== undefined) {
    organization.workingHours = {
      start: workingHours.start ?? organization.workingHours.start,
      end: workingHours.end ?? organization.workingHours.end,
    };
  }
  if (timezone !== undefined) organization.timezone = timezone;

  await organization.save();

  await recordActivity({
    organizationId: organization._id,
    action: ACTIVITY_ACTION.SETTINGS_CHANGED,
    description: "Working schedule updated",
    actor: req.user,
    entityType: "organization",
    entityId: organization._id,
    req,
  });

  return sendSuccess(res, 200, "Schedule settings updated successfully", {
    workingDays: organization.workingDays,
    workingHours: organization.workingHours,
    timezone: organization.timezone,
  });
});
