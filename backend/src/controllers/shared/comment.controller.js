import { Comment } from "../../models/comment.model.js";
import { Task } from "../../models/task.model.js";
import { Project } from "../../models/project.model.js";
import { Employee } from "../../models/employee.model.js";
import ApiError from "../../utils/ApiError.js";
import asyncHandler from "../../utils/asyncHandler.js";
import { sendSuccess } from "../../utils/ApiResponse.js";
import { assertRequired, assertObjectId } from "../../utils/validators.js";
import { getPagination, buildPaginationMeta } from "../../utils/pagination.js";
import { resolveMentions } from "../../services/task.service.js";
import { recordActivity } from "../../services/activity.service.js";
import { notify, notifyMany } from "../../services/notification.service.js";
import { ACTIVITY_ACTION, NOTIFICATION_TYPE } from "../../config/constant.js";

/**
 * Loads a task the caller may comment on. Admins reach any task in their
 * organization; employees only tasks on projects they belong to.
 */
const loadCommentableTask = async (taskId, actor) => {
  assertObjectId(taskId, "task id");
  const task = await Task.findOne({
    _id: taskId,
    organizationId: actor.organizationId,
    isDeleted: false,
  });
  if (!task) throw new ApiError(404, "Task not found");

  const project = await Project.findById(task.projectId);
  if (!project) throw new ApiError(404, "Project not found");

  if (actor.userType !== "admin" && !project.hasMember(actor._id)) {
    throw new ApiError(403, "You do not have access to this task");
  }
  return { task, project };
};

/**
 * POST /api/v1/:client/tasks/:id/comments
 * Body: `{ content, parentId? }`. `@name` / `@email` in the body notifies the
 * matching project members.
 */
export const addComment = asyncHandler(async (req, res) => {
  const { content, parentId } = req.body;
  assertRequired(req.body, ["content"]);

  const { task, project } = await loadCommentableTask(req.params.id, req.user);

  let parent = null;
  if (parentId) {
    assertObjectId(parentId, "parentId");
    parent = await Comment.findOne({ _id: parentId, taskId: task._id, isDeleted: false });
    if (!parent) throw new ApiError(404, "Parent comment not found");
    if (parent.parentId) {
      throw new ApiError(400, "Replies can only be one level deep");
    }
  }

  const mentions = await resolveMentions(content, project, Employee);

  const comment = await Comment.create({
    organizationId: task.organizationId,
    taskId: task._id,
    parentId: parent?._id || null,
    content,
    authorId: req.user._id,
    authorModel: req.userType === "admin" ? "Admin" : "Employee",
    authorName: req.user.name,
    mentions,
  });

  if (parent) {
    parent.replyCount += 1;
    await parent.save();
  }

  task.commentCount += 1;
  task.addTimelineEntry(
    "commented",
    `${req.user.name} ${parent ? "replied to a comment" : "commented"}`,
    req.user,
    { commentId: comment._id },
  );
  await task.save();

  // Notify the assignee and thread participants, then anyone mentioned.
  const participants = [task.assignee, parent?.authorId].filter(Boolean);
  await notifyMany({
    organizationId: task.organizationId,
    recipientIds: participants,
    exclude: [req.user._id, ...mentions],
    recipientModel: "Employee",
    type: NOTIFICATION_TYPE.TASK_COMMENT,
    title: "New comment",
    message: `${req.user.name} commented on "${task.title}".`,
    entityType: "task",
    entityId: task._id,
  });

  await notifyMany({
    organizationId: task.organizationId,
    recipientIds: mentions,
    exclude: [req.user._id],
    recipientModel: "Employee",
    type: NOTIFICATION_TYPE.MENTION,
    title: "You were mentioned",
    message: `${req.user.name} mentioned you on "${task.title}".`,
    entityType: "task",
    entityId: task._id,
  });

  await recordActivity({
    organizationId: task.organizationId,
    action: ACTIVITY_ACTION.TASK_COMMENTED,
    description: `${req.user.name} commented on "${task.title}"`,
    actor: req.user,
    entityType: "comment",
    entityId: comment._id,
    req,
  });

  return sendSuccess(res, 201, "Comment added successfully", { comment });
});

/**
 * GET /api/v1/:client/tasks/:id/comments
 * Returns top-level comments with their replies nested one level deep.
 */
export const listComments = asyncHandler(async (req, res) => {
  const { task } = await loadCommentableTask(req.params.id, req.user);
  const { page, limit, skip } = getPagination(req.query);

  const filter = { taskId: task._id, parentId: null, isDeleted: false };

  const [roots, total] = await Promise.all([
    Comment.find(filter)
      .populate("mentions", "name email avatar")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Comment.countDocuments(filter),
  ]);

  const replies = await Comment.find({
    parentId: { $in: roots.map((r) => r._id) },
    isDeleted: false,
  })
    .populate("mentions", "name email avatar")
    .sort({ createdAt: 1 });

  const repliesByParent = {};
  replies.forEach((reply) => {
    const key = String(reply.parentId);
    (repliesByParent[key] = repliesByParent[key] || []).push(reply);
  });

  const comments = roots.map((root) => ({
    ...root.toObject(),
    replies: repliesByParent[String(root._id)] || [],
  }));

  return sendSuccess(
    res,
    200,
    "Comments retrieved successfully",
    { comments },
    { pagination: buildPaginationMeta(total, page, limit) },
  );
});

/** GET /api/v1/:client/comments/:commentId/replies */
export const listReplies = asyncHandler(async (req, res) => {
  assertObjectId(req.params.commentId, "comment id");
  const parent = await Comment.findOne({
    _id: req.params.commentId,
    organizationId: req.user.organizationId,
    isDeleted: false,
  });
  if (!parent) throw new ApiError(404, "Comment not found");

  await loadCommentableTask(parent.taskId, req.user);

  const replies = await Comment.find({ parentId: parent._id, isDeleted: false })
    .populate("mentions", "name email avatar")
    .sort({ createdAt: 1 });

  return sendSuccess(res, 200, "Replies retrieved successfully", { replies });
});

/** PUT /api/v1/:client/comments/:commentId */
export const updateComment = asyncHandler(async (req, res) => {
  const { content } = req.body;
  assertRequired(req.body, ["content"]);
  assertObjectId(req.params.commentId, "comment id");

  const comment = await Comment.findOne({
    _id: req.params.commentId,
    organizationId: req.user.organizationId,
    isDeleted: false,
  });
  if (!comment) throw new ApiError(404, "Comment not found");

  if (String(comment.authorId) !== String(req.user._id)) {
    throw new ApiError(403, "You can only edit your own comments");
  }

  comment.content = content;
  comment.isEdited = true;
  await comment.save();

  return sendSuccess(res, 200, "Comment updated successfully", { comment });
});

/**
 * DELETE /api/v1/:client/comments/:commentId
 * Authors delete their own comments; admins may delete any.
 */
export const deleteComment = asyncHandler(async (req, res) => {
  assertObjectId(req.params.commentId, "comment id");

  const comment = await Comment.findOne({
    _id: req.params.commentId,
    organizationId: req.user.organizationId,
    isDeleted: false,
  });
  if (!comment) throw new ApiError(404, "Comment not found");

  const isAuthor = String(comment.authorId) === String(req.user._id);
  if (!isAuthor && req.userType !== "admin") {
    throw new ApiError(403, "You can only delete your own comments");
  }

  comment.isDeleted = true;
  await comment.save();

  if (comment.parentId) {
    await Comment.findByIdAndUpdate(comment.parentId, { $inc: { replyCount: -1 } });
  }
  await Task.findByIdAndUpdate(comment.taskId, { $inc: { commentCount: -1 } });

  return sendSuccess(res, 200, "Comment deleted successfully");
});

/**
 * GET /api/v1/:client/tasks/:id/mentionable
 * Members of the task's project, for the mobile @-mention picker.
 */
export const getMentionableUsers = asyncHandler(async (req, res) => {
  const { project } = await loadCommentableTask(req.params.id, req.user);
  await project.populate({ path: "members", select: "name email avatar role" });

  return sendSuccess(res, 200, "Mentionable users retrieved successfully", {
    users: project.members,
  });
});
