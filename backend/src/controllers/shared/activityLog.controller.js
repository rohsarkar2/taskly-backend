import { ActivityLog } from "../../models/activityLog.model.js";
import asyncHandler from "../../utils/asyncHandler.js";
import { sendSuccess } from "../../utils/ApiResponse.js";
import { assertObjectId, assertDate, escapeRegex } from "../../utils/validators.js";
import { getPagination, buildPaginationMeta } from "../../utils/pagination.js";
import { ACTIVITY_ACTION } from "../../config/constant.js";

/**
 * GET /api/v1/admin/activity-logs
 * `?action=&entityType=&entityId=&actorId=&from=&to=&search=&page=&limit=`
 */
export const listActivityLogs = asyncHandler(async (req, res) => {
  const { page, limit, skip } = getPagination(req.query);
  const { action, entityType, entityId, actorId, from, to, search } = req.query;

  const filter = { organizationId: req.user.organizationId };
  if (action) filter.action = { $in: String(action).split(",").map((a) => a.trim()) };
  if (entityType) filter.entityType = entityType;
  if (entityId) filter.entityId = assertObjectId(entityId, "entityId");
  if (actorId) filter.actorId = assertObjectId(actorId, "actorId");
  if (search) filter.description = new RegExp(escapeRegex(search), "i");
  if (from || to) {
    filter.createdAt = {};
    if (from) filter.createdAt.$gte = assertDate(from, "from");
    if (to) filter.createdAt.$lte = assertDate(to, "to");
  }

  const [logs, total] = await Promise.all([
    ActivityLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    ActivityLog.countDocuments(filter),
  ]);

  return sendSuccess(
    res,
    200,
    "Activity logs retrieved successfully",
    { logs },
    { pagination: buildPaginationMeta(total, page, limit) },
  );
});

/** GET /api/v1/admin/activity-logs/actions — the filterable action vocabulary. */
export const listActivityActions = asyncHandler(async (_req, res) =>
  sendSuccess(res, 200, "Activity actions retrieved successfully", {
    actions: Object.values(ACTIVITY_ACTION),
  }),
);

/** GET /api/v1/admin/activity-logs/recent — compact feed for the dashboard. */
export const getRecentActivity = asyncHandler(async (req, res) => {
  const limit = Math.min(parseInt(req.query.limit, 10) || 20, 100);
  const logs = await ActivityLog.find({ organizationId: req.user.organizationId })
    .select("action description actorName createdAt entityType entityId")
    .sort({ createdAt: -1 })
    .limit(limit);

  return sendSuccess(res, 200, "Recent activity retrieved successfully", { logs });
});
