import { Task } from "../../models/task.model.js";
import { Project } from "../../models/project.model.js";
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
import { resolveWorkflow, resolveApprovers } from "../../services/access.service.js";
import { recordActivity } from "../../services/activity.service.js";
import { notify } from "../../services/notification.service.js";
import {
  ACTIVITY_ACTION,
  EMPLOYEE_STATUS,
  NOTIFICATION_TYPE,
  ROLES,
  TASK_PRIORITIES,
  TASK_STATUS,
} from "../../config/constant.js";

const ASSIGNEE_FIELDS = "name email role avatar";

const loadTask = async (taskId, organizationId) => {
  assertObjectId(taskId, "task id");
  const task = await Task.findOne({
    _id: taskId,
    organizationId,
    isDeleted: false,
  });
  if (!task) throw new ApiError(404, "Task not found");
  return task;
};

/** Confirms the assignee is an active member of the task's project. */
const assertAssignableTo = async (employeeId, project) => {
  const employee = await Employee.findOne({
    _id: employeeId,
    organizationId: project.organizationId,
    status: EMPLOYEE_STATUS.ACTIVE,
  }).select("name email role");
  if (!employee) throw new ApiError(400, "Assignee is not an active employee");
  if (!project.hasMember(employee._id)) {
    throw new ApiError(400, "Assignee is not a member of this project");
  }
  return employee;
};

/**
 * POST /api/v1/admin/tasks
 * Admins can create a task on any project in their organization.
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
  assertObjectId(projectId, "projectId");

  const project = await Project.findOne({
    _id: projectId,
    organizationId: req.user.organizationId,
  });
  if (!project) throw new ApiError(404, "Project not found");

  const workflow = await resolveWorkflow(project, req.user.organizationId);

  let assigneeDoc = null;
  if (assignee) {
    assertObjectId(assignee, "assignee");
    assigneeDoc = await assertAssignableTo(assignee, project);
  }

  const task = new Task({
    title,
    description: description || null,
    organizationId: req.user.organizationId,
    projectId: project._id,
    assignee: assigneeDoc?._id || null,
    priority: priority
      ? assertEnum(priority, TASK_PRIORITIES, "priority")
      : workflow.defaultPriority,
    dueDate: dueDate ? assertDate(dueDate, "dueDate") : null,
    estimatedHours: estimatedHours ?? null,
    tags: Array.isArray(tags) ? tags : [],
    requiresApproval: workflow.requireTaskApproval,
    createdBy: {
      id: req.user._id,
      name: req.user.name,
      role: ROLES.ADMIN,
    },
    createdByModel: "Admin",
  });

  task.addTimelineEntry("created", `Task created by ${req.user.name}`, req.user);
  if (assigneeDoc) {
    task.addTimelineEntry(
      "assigned",
      `Task assigned to ${assigneeDoc.name}`,
      req.user,
      { assignee: assigneeDoc._id },
    );
  }
  await task.save();

  if (assigneeDoc) {
    await notify({
      organizationId: task.organizationId,
      recipientId: assigneeDoc._id,
      recipientModel: "Employee",
      type: NOTIFICATION_TYPE.TASK_ASSIGNED,
      title: "New task assigned",
      message: `You have been assigned the task "${task.title}".`,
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

/**
 * GET /api/v1/admin/tasks
 * Organization-wide task list with search and filtering.
 */
export const listTasks = asyncHandler(async (req, res) => {
  const { page, limit, skip } = getPagination(req.query);
  const filter = buildTaskFilter(req.query, {
    organizationId: req.user.organizationId,
  });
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
      .populate("projectId", "name code status")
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
    { tasks },
    { pagination: buildPaginationMeta(total, page, limit) },
  );
});

/** GET /api/v1/admin/tasks/:id */
export const getTaskById = asyncHandler(async (req, res) => {
  const task = await loadTask(req.params.id, req.user.organizationId);
  await task.populate([
    { path: "assignee", select: ASSIGNEE_FIELDS },
    { path: "projectId", select: "name code status workflow" },
    { path: "approvers", select: ASSIGNEE_FIELDS },
  ]);
  return sendSuccess(res, 200, "Task retrieved successfully", { task });
});

/** PUT /api/v1/admin/tasks/:id */
export const updateTask = asyncHandler(async (req, res) => {
  const task = await loadTask(req.params.id, req.user.organizationId);
  const { title, description, priority, dueDate, estimatedHours, actualHours, tags, status } =
    req.body;

  const changes = [];
  if (title !== undefined && title !== task.title) {
    changes.push(`title → "${title}"`);
    task.title = title;
  }
  if (description !== undefined) task.description = description;
  if (tags !== undefined) task.tags = Array.isArray(tags) ? tags : [];
  if (estimatedHours !== undefined) task.estimatedHours = estimatedHours;
  if (actualHours !== undefined) task.actualHours = actualHours;
  if (priority !== undefined) {
    assertEnum(priority, TASK_PRIORITIES, "priority");
    if (priority !== task.priority) changes.push(`priority → ${priority}`);
    task.priority = priority;
  }
  if (dueDate !== undefined) {
    task.dueDate = dueDate ? assertDate(dueDate, "dueDate") : null;
    changes.push(`due date → ${task.dueDate ? task.dueDate.toISOString() : "none"}`);
  }
  if (status !== undefined) {
    assertStatusTransition(task, status, req.user);
    changes.push(`status → ${status}`);
    applyStatusSideEffects(task, status);
  }

  if (!changes.length && description === undefined && tags === undefined) {
    throw new ApiError(400, "No updatable fields supplied");
  }

  task.addTimelineEntry(
    "updated",
    `Task updated by ${req.user.name}${changes.length ? `: ${changes.join(", ")}` : ""}`,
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
    meta: { changes },
    req,
  });

  await task.populate([
    { path: "assignee", select: ASSIGNEE_FIELDS },
    { path: "projectId", select: "name code" },
  ]);

  return sendSuccess(res, 200, "Task updated successfully", { task });
});

/** PUT /api/v1/admin/tasks/:id/priority */
export const updateTaskPriority = asyncHandler(async (req, res) => {
  const { priority } = req.body;
  assertRequired(req.body, ["priority"]);
  assertEnum(priority, TASK_PRIORITIES, "priority");

  const task = await loadTask(req.params.id, req.user.organizationId);
  const previous = task.priority;
  task.priority = priority;
  task.addTimelineEntry(
    "priority_changed",
    `Priority changed from ${previous} to ${priority}`,
    req.user,
  );
  await task.save();

  return sendSuccess(res, 200, "Task priority updated successfully", { task });
});

/** PUT /api/v1/admin/tasks/:id/due-date */
export const updateTaskDueDate = asyncHandler(async (req, res) => {
  const { dueDate } = req.body;
  const task = await loadTask(req.params.id, req.user.organizationId);

  task.dueDate = dueDate ? assertDate(dueDate, "dueDate") : null;
  task.addTimelineEntry(
    "due_date_changed",
    `Due date set to ${task.dueDate ? task.dueDate.toISOString() : "none"}`,
    req.user,
  );
  await task.save();

  if (task.assignee) {
    await notify({
      organizationId: task.organizationId,
      recipientId: task.assignee,
      recipientModel: "Employee",
      type: NOTIFICATION_TYPE.DEADLINE_APPROACHING,
      title: "Task due date changed",
      message: `The due date for "${task.title}" was updated.`,
      entityType: "task",
      entityId: task._id,
    });
  }

  return sendSuccess(res, 200, "Task due date updated successfully", { task });
});

/** PUT /api/v1/admin/tasks/:id/reassign  Body: `{ assignee }` */
export const reassignTask = asyncHandler(async (req, res) => {
  const { assignee } = req.body;
  const task = await loadTask(req.params.id, req.user.organizationId);
  const project = await Project.findById(task.projectId);
  if (!project) throw new ApiError(404, "Project not found");

  const previousAssignee = task.assignee;

  if (assignee === null || assignee === "") {
    task.assignee = null;
    task.assignmentAcceptedAt = null;
    task.addTimelineEntry("unassigned", "Task unassigned", req.user);
  } else {
    assertObjectId(assignee, "assignee");
    const employee = await assertAssignableTo(assignee, project);
    if (String(previousAssignee) === String(employee._id)) {
      throw new ApiError(400, "Task is already assigned to this employee");
    }
    task.assignee = employee._id;
    task.assignmentAcceptedAt = null;
    task.addTimelineEntry(
      "reassigned",
      `Task reassigned to ${employee.name}`,
      req.user,
      { from: previousAssignee, to: employee._id },
    );

    await notify({
      organizationId: task.organizationId,
      recipientId: employee._id,
      recipientModel: "Employee",
      type: NOTIFICATION_TYPE.TASK_ASSIGNED,
      title: "New task assigned",
      message: `You have been assigned the task "${task.title}".`,
      entityType: "task",
      entityId: task._id,
    });
  }

  await task.save();

  await recordActivity({
    organizationId: task.organizationId,
    action: ACTIVITY_ACTION.TASK_REASSIGNED,
    description: `Task "${task.title}" was reassigned`,
    actor: req.user,
    entityType: "task",
    entityId: task._id,
    meta: { from: previousAssignee, to: task.assignee },
    req,
  });

  await task.populate({ path: "assignee", select: ASSIGNEE_FIELDS });
  return sendSuccess(res, 200, "Task reassigned successfully", { task });
});

/** DELETE /api/v1/admin/tasks/:id — soft delete, keeping history intact. */
export const deleteTask = asyncHandler(async (req, res) => {
  const task = await loadTask(req.params.id, req.user.organizationId);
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

/** GET /api/v1/admin/tasks/:id/timeline */
export const getTaskTimeline = asyncHandler(async (req, res) => {
  const task = await loadTask(req.params.id, req.user.organizationId);
  const timeline = [...task.timeline].sort(
    (a, b) => new Date(b.createdAt) - new Date(a.createdAt),
  );
  return sendSuccess(res, 200, "Task timeline retrieved successfully", {
    timeline,
  });
});

/* -------------------------------------------------------------------------- */
/*                            Task approval center                            */
/* -------------------------------------------------------------------------- */

/** GET /api/v1/admin/tasks/approvals/pending */
export const getPendingApprovals = asyncHandler(async (req, res) => {
  const { page, limit, skip } = getPagination(req.query);
  const filter = {
    organizationId: req.user.organizationId,
    status: TASK_STATUS.PENDING_APPROVAL,
    isDeleted: false,
  };
  if (req.query.projectId) {
    filter.projectId = assertObjectId(req.query.projectId, "projectId");
  }

  const [tasks, total] = await Promise.all([
    Task.find(filter)
      .populate("assignee", ASSIGNEE_FIELDS)
      .populate("projectId", "name code")
      .populate("approvers", ASSIGNEE_FIELDS)
      .select("-timeline")
      .sort({ submittedAt: 1 })
      .skip(skip)
      .limit(limit),
    Task.countDocuments(filter),
  ]);

  return sendSuccess(
    res,
    200,
    "Pending approvals retrieved successfully",
    { tasks },
    { pagination: buildPaginationMeta(total, page, limit) },
  );
});

/**
 * Shared handler for the three review outcomes.
 * `outcome` is "approve" | "reject" | "return".
 */
const reviewTask = (outcome) =>
  asyncHandler(async (req, res) => {
    const { comments } = req.body;
    const task = await loadTask(req.params.id, req.user.organizationId);

    if (task.status !== TASK_STATUS.PENDING_APPROVAL) {
      throw new ApiError(
        400,
        `Only tasks pending approval can be reviewed (current status: ${task.status})`,
      );
    }

    if (outcome !== "approve" && !comments) {
      throw new ApiError(
        400,
        `Review comments are required when you ${outcome} a task`,
      );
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
    task.reviewedByModel = req.userType === "admin" ? "Admin" : "Employee";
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
      meta: { comments: comments || null },
    });

    await recordActivity({
      organizationId: task.organizationId,
      action: config.action,
      description: `Task "${task.title}" was ${config.verb}`,
      actor: req.user,
      entityType: "task",
      entityId: task._id,
      meta: { comments: comments || null },
      req,
    });

    await task.populate({ path: "assignee", select: ASSIGNEE_FIELDS });
    return sendSuccess(res, 200, `Task ${config.verb} successfully`, { task });
  });

/** POST /api/v1/admin/tasks/:id/approve */
export const approveTask = reviewTask("approve");

/** POST /api/v1/admin/tasks/:id/reject */
export const rejectTask = reviewTask("reject");

/** POST /api/v1/admin/tasks/:id/return */
export const returnTask = reviewTask("return");

/**
 * POST /api/v1/admin/tasks/:id/reassign-approvers
 * Recomputes the approver list from the project's current workflow.
 */
export const refreshTaskApprovers = asyncHandler(async (req, res) => {
  const task = await loadTask(req.params.id, req.user.organizationId);
  const project = await Project.findById(task.projectId);
  if (!project) throw new ApiError(404, "Project not found");

  const workflow = await resolveWorkflow(project, task.organizationId);
  task.approvers = await resolveApprovers(project, workflow);
  task.requiresApproval = workflow.requireTaskApproval;
  await task.save();

  await task.populate({ path: "approvers", select: ASSIGNEE_FIELDS });
  return sendSuccess(res, 200, "Task approvers refreshed successfully", {
    approvers: task.approvers,
    requiresApproval: task.requiresApproval,
  });
});
