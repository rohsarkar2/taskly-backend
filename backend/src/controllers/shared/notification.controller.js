import { Notification } from "../../models/notification.model.js";
import ApiError from "../../utils/ApiError.js";
import asyncHandler from "../../utils/asyncHandler.js";
import { sendSuccess } from "../../utils/ApiResponse.js";
import { assertObjectId, assertEnum } from "../../utils/validators.js";
import { getPagination, buildPaginationMeta } from "../../utils/pagination.js";
import { NOTIFICATION_TYPES } from "../../config/constant.js";

/**
 * GET /api/v1/:client/notifications
 * `?isRead=false&type=task_assigned&page=&limit=`
 */
export const listNotifications = asyncHandler(async (req, res) => {
  const { page, limit, skip } = getPagination(req.query);
  const { isRead, type } = req.query;

  const filter = { recipientId: req.user._id };
  if (isRead !== undefined) filter.isRead = String(isRead) === "true";
  if (type) filter.type = assertEnum(type, NOTIFICATION_TYPES, "type");

  const [notifications, total, unreadCount] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    Notification.countDocuments(filter),
    Notification.countDocuments({ recipientId: req.user._id, isRead: false }),
  ]);

  return sendSuccess(
    res,
    200,
    "Notifications retrieved successfully",
    { notifications, unreadCount },
    { pagination: buildPaginationMeta(total, page, limit) },
  );
});

/** GET /api/v1/:client/notifications/unread-count */
export const getUnreadCount = asyncHandler(async (req, res) => {
  const unreadCount = await Notification.countDocuments({
    recipientId: req.user._id,
    isRead: false,
  });
  return sendSuccess(res, 200, "Unread count retrieved successfully", {
    unreadCount,
  });
});

/** PUT /api/v1/:client/notifications/:id/read */
export const markAsRead = asyncHandler(async (req, res) => {
  assertObjectId(req.params.id, "notification id");

  const notification = await Notification.findOneAndUpdate(
    { _id: req.params.id, recipientId: req.user._id },
    { $set: { isRead: true, readAt: new Date() } },
    { new: true },
  );
  if (!notification) throw new ApiError(404, "Notification not found");

  return sendSuccess(res, 200, "Notification marked as read", { notification });
});

/** PUT /api/v1/:client/notifications/read-all */
export const markAllAsRead = asyncHandler(async (req, res) => {
  const result = await Notification.updateMany(
    { recipientId: req.user._id, isRead: false },
    { $set: { isRead: true, readAt: new Date() } },
  );

  return sendSuccess(res, 200, "All notifications marked as read", {
    updated: result.modifiedCount,
  });
});

/** DELETE /api/v1/:client/notifications/:id */
export const deleteNotification = asyncHandler(async (req, res) => {
  assertObjectId(req.params.id, "notification id");

  const notification = await Notification.findOneAndDelete({
    _id: req.params.id,
    recipientId: req.user._id,
  });
  if (!notification) throw new ApiError(404, "Notification not found");

  return sendSuccess(res, 200, "Notification deleted successfully");
});

/** DELETE /api/v1/:client/notifications/read — clears the read backlog. */
export const clearReadNotifications = asyncHandler(async (req, res) => {
  const result = await Notification.deleteMany({
    recipientId: req.user._id,
    isRead: true,
  });
  return sendSuccess(res, 200, "Read notifications cleared", {
    deleted: result.deletedCount,
  });
});
