import { ActivityLog } from "../models/activityLog.model.js";

/**
 * Writes an organization activity entry.
 *
 * Logging is deliberately best-effort: a failure to record history should never
 * fail the request that triggered it, so errors are swallowed after logging.
 */
export const recordActivity = async ({
  organizationId,
  action,
  description,
  actor = null,
  entityType = null,
  entityId = null,
  meta = {},
  req = null,
}) => {
  try {
    return await ActivityLog.create({
      organizationId,
      action,
      description,
      actorId: actor?._id || null,
      actorModel: actor
        ? actor.userType === "admin"
          ? "Admin"
          : "Employee"
        : "System",
      actorName: actor?.name || "System",
      entityType,
      entityId,
      meta,
      ipAddress: req?.ip || null,
    });
  } catch (err) {
    console.error(`Failed to record activity "${action}": ${err.message}`);
    return null;
  }
};
