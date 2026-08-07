import { Employee } from "../../models/employee.model.js";
import { Organization } from "../../models/organization.model.js";
import { Project } from "../../models/project.model.js";
import { Task } from "../../models/task.model.js";
import ApiError from "../../utils/ApiError.js";
import asyncHandler from "../../utils/asyncHandler.js";
import { sendSuccess } from "../../utils/ApiResponse.js";
import {
  assertObjectId,
  assertEnum,
  escapeRegex,
} from "../../utils/validators.js";
import { getPagination, buildPaginationMeta, buildSort } from "../../utils/pagination.js";
import { recordActivity } from "../../services/activity.service.js";
import { notify } from "../../services/notification.service.js";
import {
  ACTIVITY_ACTION,
  EMPLOYEE_ROLES,
  EMPLOYEE_STATUS,
  EMPLOYEE_STATUSES,
  NOTIFICATION_TYPE,
  TASK_STATUS,
} from "../../config/constant.js";

/** Loads an employee, refusing anyone outside the caller's organization. */
const loadEmployee = async (employeeId, organizationId) => {
  assertObjectId(employeeId, "employee id");
  const employee = await Employee.findOne({
    _id: employeeId,
    organizationId,
  });
  if (!employee) throw new ApiError(404, "Employee not found");
  return employee;
};

/* -------------------------------------------------------------------------- */
/*                             Employee approval                              */
/* -------------------------------------------------------------------------- */

/** GET /api/v1/admin/employees/pending */
export const getPendingEmployees = asyncHandler(async (req, res) => {
  const { page, limit, skip } = getPagination(req.query);
  const filter = {
    organizationId: req.user.organizationId,
    status: EMPLOYEE_STATUS.PENDING,
  };

  const [employees, total] = await Promise.all([
    Employee.find(filter)
      .select("-password -refreshToken")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Employee.countDocuments(filter),
  ]);

  return sendSuccess(
    res,
    200,
    "Pending employee registrations retrieved successfully",
    { employees: employees.map((e) => e.toPublicJSON()) },
    { pagination: buildPaginationMeta(total, page, limit) },
  );
});

/**
 * POST /api/v1/admin/employees/:id/approve
 * Body: `{ role?: "manager" | "team_lead" | "team_member" }`
 */
export const approveEmployee = asyncHandler(async (req, res) => {
  const { role } = req.body;
  const employee = await loadEmployee(req.params.id, req.user.organizationId);

  if (employee.status === EMPLOYEE_STATUS.ACTIVE) {
    throw new ApiError(409, "This employee has already been approved");
  }
  if (employee.status !== EMPLOYEE_STATUS.PENDING) {
    throw new ApiError(
      400,
      `Only pending registrations can be approved (current status: ${employee.status})`,
    );
  }

  if (role) assertEnum(role, EMPLOYEE_ROLES, "role");

  employee.status = EMPLOYEE_STATUS.ACTIVE;
  employee.role = role || employee.role;
  employee.approvedBy = req.user._id;
  employee.approvedAt = new Date();
  employee.rejectedBy = null;
  employee.rejectedAt = null;
  employee.rejectionReason = null;
  await employee.save();

  await Organization.findByIdAndUpdate(employee.organizationId, {
    $inc: { employeeCount: 1 },
  });

  await notify({
    organizationId: employee.organizationId,
    recipientId: employee._id,
    recipientModel: "Employee",
    type: NOTIFICATION_TYPE.EMPLOYEE_APPROVED,
    title: "Registration approved",
    message: `Your registration was approved. You have been assigned the role of ${employee.role.replace("_", " ")}.`,
    entityType: "employee",
    entityId: employee._id,
  });

  await recordActivity({
    organizationId: employee.organizationId,
    action: ACTIVITY_ACTION.EMPLOYEE_APPROVED,
    description: `${employee.name} was approved as ${employee.role}`,
    actor: req.user,
    entityType: "employee",
    entityId: employee._id,
    meta: { role: employee.role },
    req,
  });

  return sendSuccess(res, 200, "Employee approved successfully", {
    employee: employee.toPublicJSON(),
  });
});

/** POST /api/v1/admin/employees/:id/reject */
export const rejectEmployee = asyncHandler(async (req, res) => {
  const { reason } = req.body;
  const employee = await loadEmployee(req.params.id, req.user.organizationId);

  if (employee.status !== EMPLOYEE_STATUS.PENDING) {
    throw new ApiError(
      400,
      `Only pending registrations can be rejected (current status: ${employee.status})`,
    );
  }

  employee.status = EMPLOYEE_STATUS.REJECTED;
  employee.rejectedBy = req.user._id;
  employee.rejectedAt = new Date();
  employee.rejectionReason = reason || null;
  // Revoke any session the pending account may already hold.
  employee.refreshToken = null;
  employee.loggedIn = false;
  await employee.save();

  await notify({
    organizationId: employee.organizationId,
    recipientId: employee._id,
    recipientModel: "Employee",
    type: NOTIFICATION_TYPE.EMPLOYEE_REJECTED,
    title: "Registration rejected",
    message: reason
      ? `Your registration request was rejected. Reason: ${reason}`
      : "Your registration request was rejected.",
    entityType: "employee",
    entityId: employee._id,
  });

  await recordActivity({
    organizationId: employee.organizationId,
    action: ACTIVITY_ACTION.EMPLOYEE_REJECTED,
    description: `${employee.name}'s registration was rejected`,
    actor: req.user,
    entityType: "employee",
    entityId: employee._id,
    meta: { reason: reason || null },
    req,
  });

  return sendSuccess(res, 200, "Employee registration rejected", {
    employee: employee.toPublicJSON(),
  });
});

/* -------------------------------------------------------------------------- */
/*                            Employee management                             */
/* -------------------------------------------------------------------------- */

/**
 * GET /api/v1/admin/employees
 * Supports `?search=&status=&role=&department=&page=&limit=&sortBy=&sortOrder=`.
 */
export const listEmployees = asyncHandler(async (req, res) => {
  const { search, status, role, department } = req.query;
  const { page, limit, skip } = getPagination(req.query);

  const filter = { organizationId: req.user.organizationId };
  if (status) filter.status = assertEnum(status, EMPLOYEE_STATUSES, "status");
  if (role) filter.role = assertEnum(role, EMPLOYEE_ROLES, "role");
  if (department) filter.department = department;
  if (search) {
    const rx = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ name: rx }, { email: rx }, { designation: rx }];
  }

  const sort = buildSort(req.query, ["name", "createdAt", "role", "status", "lastLoginAt"]);

  const [employees, total] = await Promise.all([
    Employee.find(filter)
      .select("-password -refreshToken")
      .sort(sort)
      .skip(skip)
      .limit(limit),
    Employee.countDocuments(filter),
  ]);

  return sendSuccess(
    res,
    200,
    "Employees retrieved successfully",
    { employees: employees.map((e) => e.toPublicJSON()) },
    { pagination: buildPaginationMeta(total, page, limit) },
  );
});

/** GET /api/v1/admin/employees/:id */
export const getEmployeeById = asyncHandler(async (req, res) => {
  const employee = await loadEmployee(req.params.id, req.user.organizationId);

  const [projectCount, taskStats] = await Promise.all([
    Project.countDocuments({
      organizationId: employee.organizationId,
      members: employee._id,
    }),
    Task.aggregate([
      { $match: { assignee: employee._id, isDeleted: false } },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
  ]);

  const tasksByStatus = Object.fromEntries(
    taskStats.map((s) => [s._id, s.count]),
  );

  return sendSuccess(res, 200, "Employee retrieved successfully", {
    employee: employee.toPublicJSON(),
    summary: {
      projectCount,
      totalTasks: taskStats.reduce((sum, s) => sum + s.count, 0),
      tasksByStatus,
    },
  });
});

/** PUT /api/v1/admin/employees/:id/role */
export const updateEmployeeRole = asyncHandler(async (req, res) => {
  const { role } = req.body;
  if (!role) throw new ApiError(400, "role is required");
  assertEnum(role, EMPLOYEE_ROLES, "role");

  const employee = await loadEmployee(req.params.id, req.user.organizationId);
  if (employee.role === role) {
    throw new ApiError(400, `Employee already has the role "${role}"`);
  }

  const previousRole = employee.role;
  employee.role = role;
  await employee.save();

  await notify({
    organizationId: employee.organizationId,
    recipientId: employee._id,
    recipientModel: "Employee",
    type: NOTIFICATION_TYPE.ROLE_CHANGED,
    title: "Role updated",
    message: `Your role changed from ${previousRole.replace("_", " ")} to ${role.replace("_", " ")}.`,
    entityType: "employee",
    entityId: employee._id,
  });

  await recordActivity({
    organizationId: employee.organizationId,
    action: ACTIVITY_ACTION.ROLE_CHANGED,
    description: `${employee.name}'s role changed from ${previousRole} to ${role}`,
    actor: req.user,
    entityType: "employee",
    entityId: employee._id,
    meta: { previousRole, role },
    req,
  });

  return sendSuccess(res, 200, "Employee role updated successfully", {
    employee: employee.toPublicJSON(),
  });
});

/** PUT /api/v1/admin/employees/:id/suspend */
export const suspendEmployee = asyncHandler(async (req, res) => {
  const { reason } = req.body;
  const employee = await loadEmployee(req.params.id, req.user.organizationId);

  if (employee.status !== EMPLOYEE_STATUS.ACTIVE) {
    throw new ApiError(400, "Only active employees can be suspended");
  }

  employee.status = EMPLOYEE_STATUS.SUSPENDED;
  employee.suspendedAt = new Date();
  employee.suspensionReason = reason || null;
  employee.refreshToken = null;
  employee.loggedIn = false;
  await employee.save();

  await recordActivity({
    organizationId: employee.organizationId,
    action: ACTIVITY_ACTION.EMPLOYEE_SUSPENDED,
    description: `${employee.name} was suspended`,
    actor: req.user,
    entityType: "employee",
    entityId: employee._id,
    meta: { reason: reason || null },
    req,
  });

  return sendSuccess(res, 200, "Employee suspended successfully", {
    employee: employee.toPublicJSON(),
  });
});

/** PUT /api/v1/admin/employees/:id/activate */
export const activateEmployee = asyncHandler(async (req, res) => {
  const employee = await loadEmployee(req.params.id, req.user.organizationId);

  if (employee.status === EMPLOYEE_STATUS.ACTIVE) {
    throw new ApiError(400, "Employee is already active");
  }
  if (employee.status === EMPLOYEE_STATUS.PENDING) {
    throw new ApiError(
      400,
      "This registration is still pending — use the approve endpoint instead",
    );
  }

  employee.status = EMPLOYEE_STATUS.ACTIVE;
  employee.suspendedAt = null;
  employee.suspensionReason = null;
  await employee.save();

  await recordActivity({
    organizationId: employee.organizationId,
    action: ACTIVITY_ACTION.EMPLOYEE_ACTIVATED,
    description: `${employee.name} was reactivated`,
    actor: req.user,
    entityType: "employee",
    entityId: employee._id,
    req,
  });

  return sendSuccess(res, 200, "Employee activated successfully", {
    employee: employee.toPublicJSON(),
  });
});

/**
 * DELETE /api/v1/admin/employees/:id
 *
 * Soft-removes the employee: the record is retained so historical tasks and
 * comments keep resolving, but the account loses all access and is detached
 * from every project.
 */
export const removeEmployee = asyncHandler(async (req, res) => {
  const employee = await loadEmployee(req.params.id, req.user.organizationId);

  if (employee.status === EMPLOYEE_STATUS.REMOVED) {
    throw new ApiError(400, "Employee has already been removed");
  }

  const wasCounted = employee.status === EMPLOYEE_STATUS.ACTIVE;

  employee.status = EMPLOYEE_STATUS.REMOVED;
  employee.refreshToken = null;
  employee.loggedIn = false;
  await employee.save();

  await Project.updateMany(
    { organizationId: employee.organizationId },
    {
      $pull: {
        members: employee._id,
        managers: employee._id,
        teamLeads: employee._id,
        "workflow.approvers": employee._id,
      },
    },
  );

  // Leave finished work attributed; only unfinished assignments are released.
  await Task.updateMany(
    {
      organizationId: employee.organizationId,
      assignee: employee._id,
      status: { $nin: [TASK_STATUS.COMPLETED, TASK_STATUS.CANCELLED] },
    },
    { $set: { assignee: null, assignmentAcceptedAt: null } },
  );

  if (wasCounted) {
    await Organization.findByIdAndUpdate(employee.organizationId, {
      $inc: { employeeCount: -1 },
    });
  }

  await recordActivity({
    organizationId: employee.organizationId,
    action: ACTIVITY_ACTION.EMPLOYEE_REMOVED,
    description: `${employee.name} was removed from the organization`,
    actor: req.user,
    entityType: "employee",
    entityId: employee._id,
    req,
  });

  return sendSuccess(res, 200, "Employee removed successfully");
});

/** GET /api/v1/admin/employees/:id/stats */
export const getEmployeeStats = asyncHandler(async (req, res) => {
  const employee = await loadEmployee(req.params.id, req.user.organizationId);

  const [statusCounts, completion] = await Promise.all([
    Task.aggregate([
      { $match: { assignee: employee._id, isDeleted: false } },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
    Task.aggregate([
      {
        $match: {
          assignee: employee._id,
          isDeleted: false,
          status: TASK_STATUS.COMPLETED,
          completedAt: { $ne: null },
          startedAt: { $ne: null },
        },
      },
      {
        $group: {
          _id: null,
          avgMs: { $avg: { $subtract: ["$completedAt", "$startedAt"] } },
          count: { $sum: 1 },
        },
      },
    ]),
  ]);

  const byStatus = Object.fromEntries(statusCounts.map((s) => [s._id, s.count]));
  const total = statusCounts.reduce((sum, s) => sum + s.count, 0);
  const completed = byStatus[TASK_STATUS.COMPLETED] || 0;

  const overdue = await Task.countDocuments({
    assignee: employee._id,
    isDeleted: false,
    dueDate: { $lt: new Date() },
    status: {
      $nin: [TASK_STATUS.COMPLETED, TASK_STATUS.CANCELLED, TASK_STATUS.REJECTED],
    },
  });

  const avgMs = completion[0]?.avgMs || 0;

  return sendSuccess(res, 200, "Employee statistics retrieved successfully", {
    employee: {
      id: employee._id,
      name: employee.name,
      role: employee.role,
      status: employee.status,
    },
    stats: {
      totalTasks: total,
      tasksByStatus: byStatus,
      completedTasks: completed,
      overdueTasks: overdue,
      completionRate: total ? Number(((completed / total) * 100).toFixed(2)) : 0,
      averageCompletionHours: avgMs
        ? Number((avgMs / (1000 * 60 * 60)).toFixed(2))
        : 0,
      activeWorkload:
        (byStatus[TASK_STATUS.PENDING] || 0) +
        (byStatus[TASK_STATUS.IN_PROGRESS] || 0) +
        (byStatus[TASK_STATUS.BLOCKED] || 0),
    },
  });
});

/** GET /api/v1/admin/employees/:id/projects */
export const getEmployeeProjects = asyncHandler(async (req, res) => {
  const employee = await loadEmployee(req.params.id, req.user.organizationId);

  const projects = await Project.find({
    organizationId: employee.organizationId,
    members: employee._id,
  }).select("name code status priority startDate endDate managers teamLeads");

  const employeeId = String(employee._id);
  const withRole = projects.map((p) => ({
    ...p.toObject(),
    projectRole: p.managers.some((m) => String(m) === employeeId)
      ? "manager"
      : p.teamLeads.some((t) => String(t) === employeeId)
        ? "team_lead"
        : "member",
  }));

  return sendSuccess(res, 200, "Employee projects retrieved successfully", {
    projects: withRole,
  });
});

/** GET /api/v1/admin/employees/:id/tasks */
export const getEmployeeTasks = asyncHandler(async (req, res) => {
  const employee = await loadEmployee(req.params.id, req.user.organizationId);
  const { page, limit, skip } = getPagination(req.query);
  const { status } = req.query;

  const filter = { assignee: employee._id, isDeleted: false };
  if (status) filter.status = status;

  const [tasks, total] = await Promise.all([
    Task.find(filter)
      .populate("projectId", "name code")
      .select("-timeline")
      .sort({ dueDate: 1, createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Task.countDocuments(filter),
  ]);

  return sendSuccess(
    res,
    200,
    "Employee tasks retrieved successfully",
    { tasks },
    { pagination: buildPaginationMeta(total, page, limit) },
  );
});
