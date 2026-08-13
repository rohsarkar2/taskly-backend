import { Task } from "../../models/task.model.js";
import { Employee } from "../../models/employee.model.js";
import ApiError from "../../utils/ApiError.js";
import asyncHandler from "../../utils/asyncHandler.js";
import { sendSuccess } from "../../utils/ApiResponse.js";
import {
  assertRequired,
  assertObjectId,
  assertEnum,
  assertDate,
} from "../../utils/validators.js";
import { getPagination, buildPaginationMeta, buildSort } from "../../utils/pagination.js";
import {
  buildTaskFilter,
  assertStatusTransition,
  applyStatusSideEffects,
} from "../../services/task.service.js";
import {
  getProjectForEmployee,
  getEmployeeProjectIds,
  resolveWorkflow,
  resolveApprovers,
  canManageTask,
} from "../../services/access.service.js";
import { recordActivity } from "../../services/activity.service.js";
import { notify, notifyMany } from "../../services/notification.service.js";
import { saveUploads, deleteUpload } from "../../services/storage.service.js";
import {
  ACTIVITY_ACTION,
  EMPLOYEE_STATUS,
  NOTIFICATION_TYPE,
  TASK_PRIORITIES,
  TASK_STATUS,
} from "../../config/constant.js";

const ASSIGNEE_FIELDS = "name email role avatar";

/**
 * Loads a task the employee is allowed to see: it must live in one of their
 * projects. Returns the task alongside its project so callers can run
 * permission checks without a second fetch.
 */
const loadAccessibleTask = async (taskId, employee) => {
  assertObjectId(taskId, "task id");
  const task = await Task.findOne({
    _id: taskId,
    organizationId: employee.organizationId,
    isDeleted: false,
  });
  if (!task) throw new ApiError(404, "Task not found");

  const project = await getProjectForEmployee(task.projectId, employee);
  return { task, project };
};

/**
 * POST /api/v1/employee/tasks
 */
export const createTask = asyncHandler(async (req, res) => {
  const {
    title,
    description,
    projectId,
    assignee,
    priority,
    dueDate,
    estimatedHours,
    tags,
  } = req.body;

  assertRequired(req.body, ["title", "projectId"]);
  const project = await getProjectForEmployee(projectId, req.user);
  const workflow = await resolveWorkflow(project, req.user.organizationId);

  const isLead = ["manager", "team_lead"].includes(
    projectLeadershipRole(project, req.user._id),
  );
  if (!workflow.allowMemberTaskCreation && !isLead) {
    throw new ApiError(403, "Task creation is disabled for members on this project");
  }

  // Ordinary members may only file tasks for themselves; leads may assign.
  let assigneeId = req.user._id;
  if (assignee !== undefined && assignee !== null && assignee !== "") {
    assertObjectId(assignee, "assignee");
    if (String(assignee) !== String(req.user._id) && !isLead) {
      throw new ApiError(403, "Only managers and team leads can assign tasks to others");
    }
    const target = await Employee.findOne({
      _id: assignee,
      organizationId: req.user.organizationId,
      status: EMPLOYEE_STATUS.ACTIVE,
    }).select("name");
    if (!target || !project.hasMember(target._id)) {
      throw new ApiError(400, "Assignee is not an active member of this project");
    }
    assigneeId = target._id;
  }

  const task = new Task({
    title,
    description: description || null,
    organizationId: req.user.organizationId,
    projectId: project._id,
    assignee: assigneeId,
    // A self-created task is implicitly accepted.
    assignmentAcceptedAt:
      String(assigneeId) === String(req.user._id) ? new Date() : null,
    priority: priority
      ? assertEnum(priority, TASK_PRIORITIES, "priority")
      : workflow.defaultPriority,
    dueDate: dueDate ? assertDate(dueDate, "dueDate") : null,
    estimatedHours: estimatedHours ?? null,
    tags: Array.isArray(tags) ? tags : [],
    requiresApproval: workflow.requireTaskApproval,
    createdBy: req.user._id,
    createdByModel: "Employee",
  });

  task.addTimelineEntry("created", `Task created by ${req.user.name}`, req.user);
  await task.save();

  if (String(assigneeId) !== String(req.user._id)) {
    await notify({
      organizationId: task.organizationId,
      recipientId: assigneeId,
      recipientModel: "Employee",
      type: NOTIFICATION_TYPE.TASK_ASSIGNED,
      title: "New task assigned",
      message: `${req.user.name} assigned you the task "${task.title}".`,
      entityType: "task",
      entityId: task._id,
    });
  }

  await recordActivity({
    organizationId: task.organizationId,
    action: ACTIVITY_ACTION.TASK_CREATED,
    description: `Task "${task.title}" was created`,
    actor: req.user,
    entityType: "task",
    entityId: task._id,
    req,
  });

  await task.populate([
    { path: "assignee", select: ASSIGNEE_FIELDS },
    { path: "projectId", select: "name code" },
  ]);

  return sendSuccess(res, 201, "Task created successfully", { task });
});

/** Returns "manager" | "team_lead" | "member" for the employee on a project. */
const projectLeadershipRole = (project, employeeId) => {
  const id = String(employeeId);
  if (project.managers.some((m) => String(m._id || m) === id)) return "manager";
  if (project.teamLeads.some((t) => String(t._id || t) === id)) return "team_lead";
  return "member";
};

/**
 * GET /api/v1/employee/tasks
 * Scoped to the employee's projects. `?scope=assigned|created|team` narrows it
 * further; the default is every task in their projects.
 */
export const listTasks = asyncHandler(async (req, res) => {
  const { page, limit, skip } = getPagination(req.query);
  const projectIds = await getEmployeeProjectIds(req.user);

  const base = {
    organizationId: req.user.organizationId,
    projectId: { $in: projectIds },
  };

  const scope = req.query.scope;
  if (scope === "assigned") base.assignee = req.user._id;
  else if (scope === "created") base.createdBy = req.user._id;
  else if (scope === "team") {
    // Everything on their projects except their own assignments.
    base.assignee = { $ne: req.user._id };
  }

  const filter = buildTaskFilter(req.query, base);
  const sort = buildSort(req.query, [
    "createdAt",
    "dueDate",
    "priority",
    "status",
    "title",
    "updatedAt",
  ]);

  const [tasks, total] = await Promise.all([
    Task.find(filter)
      .populate("assignee", ASSIGNEE_FIELDS)
      .populate("projectId", "name code")
      .select("-timeline")
      .sort(sort)
      .skip(skip)
      .limit(limit),
    Task.countDocuments(filter),
  ]);

  return sendSuccess(
    res,
    200,
    "Tasks retrieved successfully",
    { tasks, scope: scope || "all" },
    { pagination: buildPaginationMeta(total, page, limit) },
  );
});

/** GET /api/v1/employee/tasks/assigned */
export const listAssignedTasks = asyncHandler(async (req, res) => {
  req.query.scope = "assigned";
  return listTasks(req, res);
});

/** GET /api/v1/employee/tasks/created */
export const listCreatedTasks = asyncHandler(async (req, res) => {
  req.query.scope = "created";
  return listTasks(req, res);
});

/** GET /api/v1/employee/tasks/team */
export const listTeamTasks = asyncHandler(async (req, res) => {
  req.query.scope = "team";
  return listTasks(req, res);
});

/** GET /api/v1/employee/tasks/:id */
export const getTaskById = asyncHandler(async (req, res) => {
  const { task, project } = await loadAccessibleTask(req.params.id, req.user);
  await task.populate([
    { path: "assignee", select: ASSIGNEE_FIELDS },
    { path: "projectId", select: "name code status" },
    { path: "approvers", select: ASSIGNEE_FIELDS },
  ]);

  return sendSuccess(res, 200, "Task retrieved successfully", {
    task,
    permissions: {
      canEdit: canManageTask(task, req.user, project),
      canDelete: canManageTask(task, req.user, project),
      canUpdateStatus: String(task.assignee?._id || task.assignee) === String(req.user._id),
    },
  });
});

/** PUT /api/v1/employee/tasks/:id */
export const updateTask = asyncHandler(async (req, res) => {
  const { task, project } = await loadAccessibleTask(req.params.id, req.user);

  if (!canManageTask(task, req.user, project)) {
    throw new ApiError(403, "You can only edit tasks you created");
  }
  if (task.status === TASK_STATUS.PENDING_APPROVAL) {
    throw new ApiError(400, "This task is under review and cannot be edited");
  }

  const { title, description, priority, dueDate, estimatedHours, actualHours, tags } =
    req.body;

  const changes = [];
  if (title !== undefined) {
    task.title = title;
    changes.push("title");
  }
  if (description !== undefined) {
    task.description = description;
    changes.push("description");
  }
  if (tags !== undefined) task.tags = Array.isArray(tags) ? tags : [];
  if (estimatedHours !== undefined) task.estimatedHours = estimatedHours;
  if (actualHours !== undefined) task.actualHours = actualHours;
  if (priority !== undefined) {
    task.priority = assertEnum(priority, TASK_PRIORITIES, "priority");
    changes.push(`priority → ${priority}`);
  }
  if (dueDate !== undefined) {
    task.dueDate = dueDate ? assertDate(dueDate, "dueDate") : null;
    changes.push("due date");
  }

  if (!changes.length) throw new ApiError(400, "No updatable fields supplied");

  task.addTimelineEntry(
    "updated",
    `Task updated by ${req.user.name}: ${changes.join(", ")}`,
    req.user,
  );
  await task.save();

  await recordActivity({
    organizationId: task.organizationId,
    action: ACTIVITY_ACTION.TASK_UPDATED,
    description: `Task "${task.title}" was updated`,
    actor: req.user,
    entityType: "task",
    entityId: task._id,
    req,
  });

  await task.populate({ path: "assignee", select: ASSIGNEE_FIELDS });
  return sendSuccess(res, 200, "Task updated successfully", { task });
});

/**
 * DELETE /api/v1/employee/tasks/:id
 * Allowed only when the workflow permits member deletion, and only for tasks
 * the employee created (project leads may delete any task on their project).
 */
export const deleteTask = asyncHandler(async (req, res) => {
  const { task, project } = await loadAccessibleTask(req.params.id, req.user);
  const workflow = await resolveWorkflow(project, req.user.organizationId);

  const isLead = ["manager", "team_lead"].includes(
    projectLeadershipRole(project, req.user._id),
  );
  if (!isLead && !workflow.allowMemberTaskDeletion) {
    throw new ApiError(403, "Task deletion is not permitted on this project");
  }
  if (!canManageTask(task, req.user, project)) {
    throw new ApiError(403, "You can only delete tasks you created");
  }

  task.isDeleted = true;
  await task.save();

  await recordActivity({
    organizationId: task.organizationId,
    action: ACTIVITY_ACTION.TASK_DELETED,
    description: `Task "${task.title}" was deleted`,
    actor: req.user,
    entityType: "task",
    entityId: task._id,
    req,
  });

  return sendSuccess(res, 200, "Task deleted successfully");
});

/**
 * PUT /api/v1/employee/tasks/:id/status
 * Body: `{ status }`. Only the assignee (or a project lead) can move a task.
 */
export const updateTaskStatus = asyncHandler(async (req, res) => {
  const { status } = req.body;
  assertRequired(req.body, ["status"]);

  const { task, project } = await loadAccessibleTask(req.params.id, req.user);
  const isAssignee = String(task.assignee) === String(req.user._id);
  const isLead = ["manager", "team_lead"].includes(
    projectLeadershipRole(project, req.user._id),
  );

  if (!isAssignee && !isLead) {
    throw new ApiError(403, "Only the assignee can update this task's status");
  }

  assertStatusTransition(task, status, req.user);
  const previous = task.status;
  applyStatusSideEffects(task, status);

  task.addTimelineEntry(
    "status_changed",
    `Status changed from ${previous} to ${status} by ${req.user.name}`,
    req.user,
    { from: previous, to: status },
  );
  await task.save();

  await recordActivity({
    organizationId: task.organizationId,
    action: ACTIVITY_ACTION.TASK_STATUS_CHANGED,
    description: `Task "${task.title}" moved from ${previous} to ${status}`,
    actor: req.user,
    entityType: "task",
    entityId: task._id,
    req,
  });

  return sendSuccess(res, 200, "Task status updated successfully", { task });
});

/** POST /api/v1/employee/tasks/:id/accept */
export const acceptAssignment = asyncHandler(async (req, res) => {
  const { task } = await loadAccessibleTask(req.params.id, req.user);

  if (String(task.assignee) !== String(req.user._id)) {
    throw new ApiError(403, "This task is not assigned to you");
  }
  if (task.assignmentAcceptedAt) {
    throw new ApiError(400, "You have already accepted this assignment");
  }

  task.assignmentAcceptedAt = new Date();
  task.addTimelineEntry(
    "assignment_accepted",
    `${req.user.name} accepted the assignment`,
    req.user,
  );
  await task.save();

  return sendSuccess(res, 200, "Assignment accepted successfully", { task });
});

/** POST /api/v1/employee/tasks/:id/start */
export const startTask = asyncHandler(async (req, res) => {
  const { task } = await loadAccessibleTask(req.params.id, req.user);

  if (String(task.assignee) !== String(req.user._id)) {
    throw new ApiError(403, "This task is not assigned to you");
  }
  if (task.status === TASK_STATUS.IN_PROGRESS) {
    throw new ApiError(400, "Task is already in progress");
  }
  if ([TASK_STATUS.COMPLETED, TASK_STATUS.PENDING_APPROVAL].includes(task.status)) {
    throw new ApiError(400, `A ${task.status} task cannot be started`);
  }

  applyStatusSideEffects(task, TASK_STATUS.IN_PROGRESS);
  if (!task.assignmentAcceptedAt) task.assignmentAcceptedAt = new Date();
  task.addTimelineEntry("started", `${req.user.name} started the task`, req.user);
  await task.save();

  return sendSuccess(res, 200, "Task started successfully", { task });
});

/**
 * POST /api/v1/employee/tasks/:id/complete
 *
 * When the project's workflow requires approval the task moves to
 * `pending_approval` and its approvers are notified; otherwise it completes
 * immediately.
 */
export const completeTask = asyncHandler(async (req, res) => {
  const { note } = req.body;
  const { task, project } = await loadAccessibleTask(req.params.id, req.user);

  if (String(task.assignee) !== String(req.user._id)) {
    throw new ApiError(403, "This task is not assigned to you");
  }
  if (task.status === TASK_STATUS.COMPLETED) {
    throw new ApiError(400, "Task is already completed");
  }
  if (task.status === TASK_STATUS.PENDING_APPROVAL) {
    throw new ApiError(400, "Task has already been submitted for approval");
  }

  const workflow = await resolveWorkflow(project, req.user.organizationId);

  if (!workflow.requireTaskApproval) {
    applyStatusSideEffects(task, TASK_STATUS.COMPLETED);
    task.requiresApproval = false;
    task.addTimelineEntry(
      "completed",
      `${req.user.name} marked the task as completed${note ? `: ${note}` : ""}`,
      req.user,
    );
    await task.save();

    await recordActivity({
      organizationId: task.organizationId,
      action: ACTIVITY_ACTION.TASK_STATUS_CHANGED,
      description: `Task "${task.title}" was completed`,
      actor: req.user,
      entityType: "task",
      entityId: task._id,
      req,
    });

    return sendSuccess(res, 200, "Task completed successfully", { task });
  }

  // Approval required: route it to the configured reviewers.
  const approvers = await resolveApprovers(project, workflow);

  applyStatusSideEffects(task, TASK_STATUS.PENDING_APPROVAL);
  task.requiresApproval = true;
  task.submittedAt = new Date();
  task.approvers = approvers;
  task.reviewedBy = null;
  task.reviewedAt = null;
  task.reviewComments = null;
  task.addTimelineEntry(
    "submitted",
    `${req.user.name} submitted the task for approval${note ? `: ${note}` : ""}`,
    req.user,
  );
  await task.save();

  await notifyMany({
    organizationId: task.organizationId,
    recipientIds: approvers,
    exclude: [req.user._id],
    recipientModel: "Employee",
    type: NOTIFICATION_TYPE.TASK_SUBMITTED,
    title: "Task awaiting your approval",
    message: `${req.user.name} submitted "${task.title}" for approval.`,
    entityType: "task",
    entityId: task._id,
  });

  await recordActivity({
    organizationId: task.organizationId,
    action: ACTIVITY_ACTION.TASK_SUBMITTED,
    description: `Task "${task.title}" was submitted for approval`,
    actor: req.user,
    entityType: "task",
    entityId: task._id,
    meta: { approvers },
    req,
  });

  return sendSuccess(
    res,
    200,
    "Task submitted for approval",
    { task, approverCount: approvers.length },
  );
});

/** POST /api/v1/employee/tasks/:id/attachments (multipart: `files`) */
export const uploadTaskAttachments = asyncHandler(async (req, res) => {
  if (!req.files?.length) throw new ApiError(400, "At least one file is required");
  const { task } = await loadAccessibleTask(req.params.id, req.user);

  const records = await saveUploads(req.files, req.user, "attachment");
  task.attachments.push(...records);
  task.addTimelineEntry(
    "attachment_added",
    `${req.user.name} uploaded ${records.length} attachment(s)`,
    req.user,
  );
  await task.save();

  await recordActivity({
    organizationId: task.organizationId,
    action: ACTIVITY_ACTION.TASK_ATTACHMENT_ADDED,
    description: `${records.length} attachment(s) added to "${task.title}"`,
    actor: req.user,
    entityType: "task",
    entityId: task._id,
    req,
  });

  return sendSuccess(res, 201, "Attachments uploaded successfully", {
    attachments: task.attachments.slice(-records.length),
  });
});

/** DELETE /api/v1/employee/tasks/:id/attachments/:attachmentId */
export const deleteTaskAttachment = asyncHandler(async (req, res) => {
  const { task, project } = await loadAccessibleTask(req.params.id, req.user);
  const attachment = task.attachments.id(req.params.attachmentId);
  if (!attachment) throw new ApiError(404, "Attachment not found");

  const isUploader = String(attachment.uploadedBy) === String(req.user._id);
  if (!isUploader && !canManageTask(task, req.user, project)) {
    throw new ApiError(403, "You can only delete attachments you uploaded");
  }

  // Captured before deleteOne() detaches the subdocument. Awaited but
  // non-throwing, so a Cloudinary hiccup cannot block the record removal.
  const { publicId, mimeType } = attachment;
  attachment.deleteOne();
  await task.save();
  await deleteUpload({ publicId, mimeType });

  return sendSuccess(res, 200, "Attachment deleted successfully");
});

/** GET /api/v1/employee/tasks/:id/timeline */
export const getTaskTimeline = asyncHandler(async (req, res) => {
  const { task } = await loadAccessibleTask(req.params.id, req.user);
  const timeline = [...task.timeline].sort(
    (a, b) => new Date(b.createdAt) - new Date(a.createdAt),
  );
  return sendSuccess(res, 200, "Task timeline retrieved successfully", { timeline });
});

/* -------------------------------------------------------------------------- */
/*                     Approvals handled by leads on mobile                   */
/* -------------------------------------------------------------------------- */

/** GET /api/v1/employee/tasks/approvals/pending */
export const getMyPendingApprovals = asyncHandler(async (req, res) => {
  const { page, limit, skip } = getPagination(req.query);
  const filter = {
    organizationId: req.user.organizationId,
    status: TASK_STATUS.PENDING_APPROVAL,
    approvers: req.user._id,
    isDeleted: false,
  };

  const [tasks, total] = await Promise.all([
    Task.find(filter)
      .populate("assignee", ASSIGNEE_FIELDS)
      .populate("projectId", "name code")
      .select("-timeline")
      .sort({ submittedAt: 1 })
      .skip(skip)
      .limit(limit),
    Task.countDocuments(filter),
  ]);

  return sendSuccess(
    res,
    200,
    "Tasks awaiting your approval retrieved successfully",
    { tasks },
    { pagination: buildPaginationMeta(total, page, limit) },
  );
});

/** Shared review handler for managers and team leads acting as approvers. */
const reviewAsApprover = (outcome) =>
  asyncHandler(async (req, res) => {
    const { comments } = req.body;
    const { task } = await loadAccessibleTask(req.params.id, req.user);

    if (task.status !== TASK_STATUS.PENDING_APPROVAL) {
      throw new ApiError(400, "This task is not pending approval");
    }
    const isApprover = task.approvers.some(
      (a) => String(a._id || a) === String(req.user._id),
    );
    if (!isApprover) {
      throw new ApiError(403, "You are not an approver for this task");
    }
    if (outcome !== "approve" && !comments) {
      throw new ApiError(400, `Review comments are required when you ${outcome} a task`);
    }

    const config = {
      approve: {
        status: TASK_STATUS.COMPLETED,
        action: ACTIVITY_ACTION.TASK_APPROVED,
        notificationType: NOTIFICATION_TYPE.TASK_APPROVED,
        title: "Task approved",
        verb: "approved",
      },
      reject: {
        status: TASK_STATUS.REJECTED,
        action: ACTIVITY_ACTION.TASK_REJECTED,
        notificationType: NOTIFICATION_TYPE.TASK_REJECTED,
        title: "Task rejected",
        verb: "rejected",
      },
      return: {
        status: TASK_STATUS.RETURNED,
        action: ACTIVITY_ACTION.TASK_RETURNED,
        notificationType: NOTIFICATION_TYPE.TASK_RETURNED,
        title: "Task returned for modification",
        verb: "returned for modification",
      },
    }[outcome];

    applyStatusSideEffects(task, config.status);
    task.reviewedBy = req.user._id;
    task.reviewedByModel = "Employee";
    task.reviewedAt = new Date();
    task.reviewComments = comments || null;
    task.addTimelineEntry(
      `review_${outcome}`,
      `Task ${config.verb} by ${req.user.name}${comments ? `: ${comments}` : ""}`,
      req.user,
    );
    await task.save();

    await notify({
      organizationId: task.organizationId,
      recipientId: task.assignee,
      recipientModel: "Employee",
      type: config.notificationType,
      title: config.title,
      message: `Your task "${task.title}" was ${config.verb}.${comments ? ` Review comments: ${comments}` : ""}`,
      entityType: "task",
      entityId: task._id,
    });

    await recordActivity({
      organizationId: task.organizationId,
      action: config.action,
      description: `Task "${task.title}" was ${config.verb}`,
      actor: req.user,
      entityType: "task",
      entityId: task._id,
      req,
    });

    return sendSuccess(res, 200, `Task ${config.verb} successfully`, { task });
  });

/** POST /api/v1/employee/tasks/:id/approve */
export const approveTaskAsApprover = reviewAsApprover("approve");

/** POST /api/v1/employee/tasks/:id/reject */
export const rejectTaskAsApprover = reviewAsApprover("reject");

/** POST /api/v1/employee/tasks/:id/return */
export const returnTaskAsApprover = reviewAsApprover("return");
