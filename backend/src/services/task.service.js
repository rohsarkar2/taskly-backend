import ApiError from "../utils/ApiError.js";
import {
  assertObjectId,
  assertEnum,
  assertDate,
  escapeRegex,
} from "../utils/validators.js";
import {
  APPROVAL_STAGE,
  TASK_STATUS,
  TASK_STATUSES,
  TASK_PRIORITIES,
} from "../config/constant.js";

/** Statuses a task can no longer move out of by ordinary work actions. */
export const TERMINAL_STATUSES = [TASK_STATUS.COMPLETED, TASK_STATUS.CANCELLED];

/** Statuses that count as "open work" for workload calculations. */
export const OPEN_STATUSES = [
  TASK_STATUS.PENDING,
  TASK_STATUS.IN_PROGRESS,
  TASK_STATUS.BLOCKED,
  TASK_STATUS.RETURNED,
];

/**
 * Translates the shared search/filter query string into a mongoose filter.
 *
 * `base` carries the caller's isolation scope (organization, and for employees
 * the set of projects they can see) and is never overridden by query params.
 */
export const buildTaskFilter = (query = {}, base = {}) => {
  const filter = { isDeleted: false, ...base };

  const {
    search,
    status,
    priority,
    projectId,
    assignee,
    createdBy,
    tag,
    dueBefore,
    dueAfter,
    overdue,
    unassigned,
  } = query;

  if (status) {
    const statuses = String(status)
      .split(",")
      .map((s) => s.trim());
    statuses.forEach((s) => assertEnum(s, TASK_STATUSES, "status"));
    filter.status = statuses.length > 1 ? { $in: statuses } : statuses[0];
  }

  if (priority) {
    const priorities = String(priority)
      .split(",")
      .map((p) => p.trim());
    priorities.forEach((p) => assertEnum(p, TASK_PRIORITIES, "priority"));
    filter.priority =
      priorities.length > 1 ? { $in: priorities } : priorities[0];
  }

  if (projectId) {
    assertObjectId(projectId, "projectId");
    // Intersect rather than replace, so an employee cannot widen their scope.
    if (base.projectId?.$in) {
      const allowed = base.projectId.$in.map((id) => String(id));
      if (!allowed.includes(String(projectId))) {
        throw new ApiError(403, "You do not have access to this project");
      }
    }
    filter.projectId = projectId;
  }

  if (assignee) {
    if (assignee === "none") filter.assignee = null;
    else filter.assignee = assertObjectId(assignee, "assignee");
  }
  if (unassigned === "true") filter.assignee = null;

  if (createdBy) {
    filter["createdBy.id"] = assertObjectId(createdBy, "createdBy");
  }
  if (tag) filter.tags = tag;

  if (dueBefore || dueAfter) {
    filter.dueDate = {};
    if (dueAfter) filter.dueDate.$gte = assertDate(dueAfter, "dueAfter");
    if (dueBefore) filter.dueDate.$lte = assertDate(dueBefore, "dueBefore");
  }

  if (overdue === "true") {
    filter.dueDate = { ...(filter.dueDate || {}), $lt: new Date() };
    filter.status = {
      $nin: [...TERMINAL_STATUSES, TASK_STATUS.REJECTED],
    };
    // A proposal that has not been approved into existence is not late work.
    filter.approvalStage = { $ne: APPROVAL_STAGE.CREATION };
  }

  if (search) {
    const rx = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ title: rx }, { description: rx }];
  }

  return filter;
};

/**
 * Guards status transitions that must go through the approval workflow instead
 * of being set directly.
 */
export const assertStatusTransition = (task, nextStatus, actor) => {
  assertEnum(nextStatus, TASK_STATUSES, "status");

  if (task.status === nextStatus) {
    throw new ApiError(400, `Task is already "${nextStatus}"`);
  }

  const isAdmin = actor.userType === "admin";

  // Employees must submit for review rather than self-approving.
  if (
    !isAdmin &&
    task.requiresApproval &&
    [TASK_STATUS.COMPLETED, TASK_STATUS.REJECTED].includes(nextStatus)
  ) {
    throw new ApiError(
      400,
      "This task requires approval. Submit it for review instead of completing it directly.",
    );
  }

  if (!isAdmin && nextStatus === TASK_STATUS.PENDING_APPROVAL) {
    throw new ApiError(
      400,
      "Use the submit endpoint to send a task for approval",
    );
  }

  if (task.status === TASK_STATUS.PENDING_APPROVAL && !isAdmin) {
    throw new ApiError(
      400,
      task.approvalStage === APPROVAL_STAGE.CREATION
        ? "This task is awaiting approval before it starts and cannot be changed until an approver accepts or rejects it."
        : "This task is under review and cannot be changed until it is approved, rejected, or returned.",
    );
  }

  return nextStatus;
};

/** Applies the timestamp side-effects that accompany a status change. */
export const applyStatusSideEffects = (task, nextStatus) => {
  if (nextStatus === TASK_STATUS.IN_PROGRESS && !task.startedAt) {
    task.startedAt = new Date();
  }
  if (nextStatus === TASK_STATUS.COMPLETED) {
    task.completedAt = new Date();
  } else if (task.status === TASK_STATUS.COMPLETED) {
    // Moving back out of completed clears the timestamp.
    task.completedAt = null;
  }
  task.status = nextStatus;
  return task;
};

/** Extracts `@mentions` and resolves them against the project's members. */
export const resolveMentions = async (content, project, EmployeeModel) => {
  const handles = [...String(content).matchAll(/@([\w.+-]+)/g)].map(
    (m) => m[1],
  );
  if (!handles.length) return [];

  const patterns = handles.map((h) => new RegExp(`^${escapeRegex(h)}`, "i"));
  const employees = await EmployeeModel.find({
    _id: { $in: project.members },
    $or: [{ email: { $in: patterns } }, { name: { $in: patterns } }],
  }).select("_id");

  return employees.map((e) => e._id);
};
