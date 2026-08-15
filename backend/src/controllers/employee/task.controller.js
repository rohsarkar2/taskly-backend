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
import {
  getPagination,
  buildPaginationMeta,
  buildSort,
} from "../../utils/pagination.js";
import {
  buildTaskFilter,
  assertStatusTransition,
  applyStatusSideEffects,
} from "../../services/task.service.js";
import {
  getProjectForEmployee,
  getEmployeeProjectIds,
  isProjectLead,
  projectRoleFor,
  canAssignTaskTo,
  resolveWorkflow,
  resolveApprovers,
  canManageTask,
} from "../../services/access.service.js";
import { recordActivity } from "../../services/activity.service.js";
import { notify, notifyMany } from "../../services/notification.service.js";
import { saveUploads, deleteUpload } from "../../services/storage.service.js";
import {
  ACTIVITY_ACTION,
  APPROVAL_STAGE,
  APPROVAL_STAGES,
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

  const isLead = isProjectLead(project, req.user);
  if (!workflow.allowMemberTaskCreation && !isLead) {
    throw new ApiError(
      403,
      "Task creation is disabled for members on this project",
    );
  }

  // Ordinary members may only file tasks for themselves; leads may assign, but
  // only downhill — see `canAssignTaskTo`.
  let assigneeId = req.user._id;
  if (assignee !== undefined && assignee !== null && assignee !== "") {
    assertObjectId(assignee, "assignee");
    const isSelf = String(assignee) === String(req.user._id);
    if (!isSelf && !isLead) {
      throw new ApiError(
        403,
        "Only managers and team leads can assign tasks to others",
      );
    }
    // `role` is required: the seniority check below ranks the target by it.
    const target = await Employee.findOne({
      _id: assignee,
      organizationId: req.user.organizationId,
      status: EMPLOYEE_STATUS.ACTIVE,
    }).select("name role");
    if (!target || !project.hasMember(target._id)) {
      throw new ApiError(
        400,
        "Assignee is not an active member of this project",
      );
    }
    if (!isSelf && !canAssignTaskTo(project, req.user, target)) {
      const targetRole = projectRoleFor(project, target).replace("_", " ");
      throw new ApiError(
        403,
        `You cannot assign tasks to a ${targetRole} on this project — a ${projectRoleFor(project, req.user).replace("_", " ")} can only assign to people below them.`,
      );
    }
    assigneeId = target._id;
  }

  const isSelfAssigned = String(assigneeId) === String(req.user._id);

  // A task someone files for themselves on an approval-gated project is only a
  // proposal until an approver signs off. Two escapes: a creator who is
  // themselves an approver would just be approving their own work, and a
  // project with nobody to ask has no approval to wait for. Work a lead hands
  // to someone else is not covered — assigning it is already an act of
  // authority.
  const creationApprovers = [];
  if (workflow.requireTaskApproval && isSelfAssigned) {
    const approvers = await resolveApprovers(project, workflow);
    const creatorApproves = approvers.some(
      (a) => String(a) === String(req.user._id),
    );
    if (!creatorApproves) creationApprovers.push(...approvers);
  }
  const needsCreationApproval = creationApprovers.length > 0;

  const task = new Task({
    title,
    description: description || null,
    organizationId: req.user.organizationId,
    projectId: project._id,
    assignee: assigneeId,
    status: needsCreationApproval
      ? TASK_STATUS.PENDING_APPROVAL
      : TASK_STATUS.PENDING,
    approvalStage: needsCreationApproval ? APPROVAL_STAGE.CREATION : null,
    // A self-created task is implicitly accepted.
    assignmentAcceptedAt: isSelfAssigned ? new Date() : null,
    priority: priority
      ? assertEnum(priority, TASK_PRIORITIES, "priority")
      : workflow.defaultPriority,
    dueDate: dueDate ? assertDate(dueDate, "dueDate") : null,
    estimatedHours: estimatedHours ?? null,
    tags: Array.isArray(tags) ? tags : [],
    requiresApproval: workflow.requireTaskApproval,
    approvers: creationApprovers,
    submittedAt: needsCreationApproval ? new Date() : null,
    createdBy: {
      id: req.user._id,
      name: req.user.name,
      role: req.user.role,
    },
    createdByModel: "Employee",
  });

  task.addTimelineEntry(
    needsCreationApproval ? "creation_requested" : "created",
    needsCreationApproval
      ? `${req.user.name} proposed this task and sent it for approval`
      : `Task created by ${req.user.name}`,
    req.user,
  );
  await task.save();

  if (needsCreationApproval) {
    await notifyMany({
      organizationId: task.organizationId,
      recipientIds: creationApprovers,
      exclude: [req.user._id],
      recipientModel: "Employee",
      type: NOTIFICATION_TYPE.TASK_CREATION_REQUESTED,
      title: "Task awaiting your approval",
      message: `${req.user.name} proposed the task "${task.title}" and needs your approval before it can start.`,
      entityType: "task",
      entityId: task._id,
    });
  } else if (!isSelfAssigned) {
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

  // The task only counts as created once it actually exists as work; until
  // then the activity log records the request.
  await recordActivity({
    organizationId: task.organizationId,
    action: needsCreationApproval
      ? ACTIVITY_ACTION.TASK_CREATION_REQUESTED
      : ACTIVITY_ACTION.TASK_CREATED,
    description: needsCreationApproval
      ? `Task "${task.title}" was proposed and is awaiting approval`
      : `Task "${task.title}" was created`,
    actor: req.user,
    entityType: "task",
    entityId: task._id,
    meta: needsCreationApproval ? { approvers: creationApprovers } : undefined,
    req,
  });

  await task.populate([
    { path: "assignee", select: ASSIGNEE_FIELDS },
    { path: "projectId", select: "name code" },
  ]);

  return sendSuccess(
    res,
    201,
    needsCreationApproval
      ? "Task submitted for approval before it starts"
      : "Task created successfully",
    { task, requiresCreationApproval: needsCreationApproval },
  );
});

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
  else if (scope === "created") base["createdBy.id"] = req.user._id;
  else if (scope === "team") {
    // Everything on their projects except their own assignments.
    base.assignee = { $ne: req.user._id };
  }

  const filter = buildTaskFilter(req.query, base);
  // Someone else's proposal is not work yet, so it stays off the board. Your
  // own always shows: having a task vanish right after you filed it reads as
  // the save having failed. Approvers additionally see everyone's through the
  // pending-approvals endpoint.
  if (req.query.approvalStage) {
    filter.approvalStage = assertEnum(
      req.query.approvalStage,
      APPROVAL_STAGES,
      "approvalStage",
    );
  } else {
    // $and, so this composes with the $or that `search` may already have set.
    filter.$and = [
      ...(filter.$and || []),
      {
        $or: [
          { approvalStage: { $ne: APPROVAL_STAGE.CREATION } },
          { "createdBy.id": req.user._id },
        ],
      },
    ];
  }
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
      canUpdateStatus:
        String(task.assignee?._id || task.assignee) === String(req.user._id),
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

  const {
    title,
    description,
    priority,
    dueDate,
    estimatedHours,
    actualHours,
    tags,
  } = req.body;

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

  const isLead = isProjectLead(project, req.user);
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
  const isLead = isProjectLead(project, req.user);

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
  if (task.approvalStage === APPROVAL_STAGE.CREATION) {
    throw new ApiError(
      400,
      "This task is still awaiting approval and cannot be started yet",
    );
  }
  if (
    [TASK_STATUS.COMPLETED, TASK_STATUS.PENDING_APPROVAL].includes(task.status)
  ) {
    throw new ApiError(400, `A ${task.status} task cannot be started`);
  }

  applyStatusSideEffects(task, TASK_STATUS.IN_PROGRESS);
  if (!task.assignmentAcceptedAt) task.assignmentAcceptedAt = new Date();
  task.addTimelineEntry(
    "started",
    `${req.user.name} started the task`,
    req.user,
  );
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
  if (task.approvalStage === APPROVAL_STAGE.CREATION) {
    throw new ApiError(
      400,
      "This task is still awaiting approval and has not started yet",
    );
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
  task.approvalStage = APPROVAL_STAGE.COMPLETION;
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

  return sendSuccess(res, 200, "Task submitted for approval", {
    task,
    approverCount: approvers.length,
  });
});

/** POST /api/v1/employee/tasks/:id/attachments (multipart: `files`) */
export const uploadTaskAttachments = asyncHandler(async (req, res) => {
  if (!req.files?.length)
    throw new ApiError(400, "At least one file is required");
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
  return sendSuccess(res, 200, "Task timeline retrieved successfully", {
    timeline,
  });
});

/* -------------------------------------------------------------------------- */
/*                     Approvals handled by leads on mobile                   */
/* -------------------------------------------------------------------------- */

/** GET /api/v1/employee/tasks/approvals/pending */
export const getMyPendingApprovals = asyncHandler(async (req, res) => {
  const { page, limit, skip } = getPagination(req.query);
  // Both queues land here: tasks proposed but not yet started, and finished
  // work submitted for sign-off. `approvalStage` on each task says which.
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

/** Outcomes for a task submitted once the work is finished. */
const COMPLETION_REVIEW = {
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
};

/**
 * Outcomes for a task still awaiting approval to exist. Approving starts the
 * ordinary lifecycle rather than finishing it; there is no "return" here,
 * because a proposal has no work to send back.
 */
const CREATION_REVIEW = {
  approve: {
    status: TASK_STATUS.PENDING,
    action: ACTIVITY_ACTION.TASK_CREATED,
    notificationType: NOTIFICATION_TYPE.TASK_APPROVED,
    title: "Task approved",
    verb: "approved",
    suffix: " It is now active and assigned to you.",
  },
  reject: {
    status: TASK_STATUS.REJECTED,
    action: ACTIVITY_ACTION.TASK_REJECTED,
    notificationType: NOTIFICATION_TYPE.TASK_REJECTED,
    title: "Task rejected",
    verb: "rejected",
  },
};

/**
 * GET /api/v1/employee/tasks/approvals/submitted
 *
 * The mirror of the pending-approvals queue: instead of what the caller must
 * review, this is what the caller is waiting on someone else to review. Covers
 * both gates — tasks proposed but not yet approved to start, and finished work
 * submitted for sign-off — with `approvalStage` on each saying which.
 * `?approvalStage=creation` narrows it to proposals alone.
 */
export const getMySubmittedForApproval = asyncHandler(async (req, res) => {
  const { page, limit, skip } = getPagination(req.query);

  const filter = {
    organizationId: req.user.organizationId,
    status: TASK_STATUS.PENDING_APPROVAL,
    "createdBy.id": req.user._id,
    createdByModel: "Employee",
    isDeleted: false,
  };
  if (req.query.approvalStage) {
    filter.approvalStage = assertEnum(
      req.query.approvalStage,
      APPROVAL_STAGES,
      "approvalStage",
    );
  }

  const [tasks, total] = await Promise.all([
    Task.find(filter)
      .populate("assignee", ASSIGNEE_FIELDS)
      .populate("projectId", "name code")
      // Who they are waiting on.
      .populate("approvers", ASSIGNEE_FIELDS)
      .select("-timeline")
      .sort({ submittedAt: -1 })
      .skip(skip)
      .limit(limit),
    Task.countDocuments(filter),
  ]);

  return sendSuccess(
    res,
    200,
    "Your tasks awaiting approval retrieved successfully",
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
    // Both gates share the status, so the stage is what says which review this
    // is. Anything not explicitly a proposal is a completion review.
    const isCreationReview = task.approvalStage === APPROVAL_STAGE.CREATION;
    const isApprover = task.approvers.some(
      (a) => String(a._id || a) === String(req.user._id),
    );
    if (!isApprover) {
      throw new ApiError(403, "You are not an approver for this task");
    }
    if (outcome !== "approve" && !comments) {
      throw new ApiError(
        400,
        `Review comments are required when you ${outcome} a task`,
      );
    }

    const noun = isCreationReview ? "proposed task" : "task";
    const config = (isCreationReview ? CREATION_REVIEW : COMPLETION_REVIEW)[
      outcome
    ];
    if (!config) {
      throw new ApiError(
        400,
        "A task awaiting approval to start can only be approved or rejected",
      );
    }

    applyStatusSideEffects(task, config.status);
    task.reviewedBy = req.user._id;
    task.reviewedByModel = "Employee";
    task.reviewedAt = new Date();
    task.reviewComments = comments || null;
    // The review is settled either way, so no gate is outstanding.
    task.approvalStage = null;
    if (isCreationReview) {
      // Clear the creation submission so the completion flow can submit its
      // own review later with a fresh timestamp.
      task.submittedAt = null;
    }
    task.addTimelineEntry(
      isCreationReview ? `creation_${outcome}` : `review_${outcome}`,
      `${isCreationReview ? "Proposed task" : "Task"} ${config.verb} by ${req.user.name}${comments ? `: ${comments}` : ""}`,
      req.user,
    );
    await task.save();

    await notify({
      organizationId: task.organizationId,
      recipientId: task.assignee,
      recipientModel: "Employee",
      type: config.notificationType,
      title: config.title,
      message: `Your ${noun} "${task.title}" was ${config.verb}.${config.suffix || ""}${comments ? ` Review comments: ${comments}` : ""}`,
      entityType: "task",
      entityId: task._id,
    });

    await recordActivity({
      organizationId: task.organizationId,
      action: config.action,
      description:
        isCreationReview && outcome === "approve"
          ? `Task "${task.title}" was approved and created`
          : `${isCreationReview ? "Proposed task" : "Task"} "${task.title}" was ${config.verb}`,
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
