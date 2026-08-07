import mongoose from "mongoose";
import { Employee } from "../models/employee.model.js";
import { Project } from "../models/project.model.js";
import { Task } from "../models/task.model.js";
import {
  EMPLOYEE_STATUS,
  PROJECT_STATUS,
  ROLES,
  TASK_STATUS,
} from "../config/constant.js";

const toObjectId = (id) => new mongoose.Types.ObjectId(String(id));

const pct = (part, whole) =>
  whole ? Number(((part / whole) * 100).toFixed(2)) : 0;

/** Statuses excluded when deciding whether something is still outstanding. */
const CLOSED_STATUSES = [
  TASK_STATUS.COMPLETED,
  TASK_STATUS.CANCELLED,
  TASK_STATUS.REJECTED,
];

/** Employee headcount broken down by status and role. */
export const getEmployeeOverview = async (organizationId) => {
  const orgId = toObjectId(organizationId);

  const [byStatus, byRole] = await Promise.all([
    Employee.aggregate([
      { $match: { organizationId: orgId } },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
    Employee.aggregate([
      {
        $match: { organizationId: orgId, status: EMPLOYEE_STATUS.ACTIVE },
      },
      { $group: { _id: "$role", count: { $sum: 1 } } },
    ]),
  ]);

  const statusMap = Object.fromEntries(byStatus.map((s) => [s._id, s.count]));
  const roleMap = Object.fromEntries(byRole.map((r) => [r._id, r.count]));

  return {
    totalEmployees: byStatus.reduce((sum, s) => sum + s.count, 0),
    activeEmployees: statusMap[EMPLOYEE_STATUS.ACTIVE] || 0,
    pendingEmployees: statusMap[EMPLOYEE_STATUS.PENDING] || 0,
    suspendedEmployees: statusMap[EMPLOYEE_STATUS.SUSPENDED] || 0,
    rejectedEmployees: statusMap[EMPLOYEE_STATUS.REJECTED] || 0,
    removedEmployees: statusMap[EMPLOYEE_STATUS.REMOVED] || 0,
    managers: roleMap[ROLES.MANAGER] || 0,
    teamLeads: roleMap[ROLES.TEAM_LEAD] || 0,
    teamMembers: roleMap[ROLES.TEAM_MEMBER] || 0,
  };
};

/** Project counts by lifecycle state. */
export const getProjectOverview = async (organizationId) => {
  const byStatus = await Project.aggregate([
    { $match: { organizationId: toObjectId(organizationId) } },
    { $group: { _id: "$status", count: { $sum: 1 } } },
  ]);

  const map = Object.fromEntries(byStatus.map((s) => [s._id, s.count]));
  return {
    totalProjects: byStatus.reduce((sum, s) => sum + s.count, 0),
    activeProjects: map[PROJECT_STATUS.ACTIVE] || 0,
    onHoldProjects: map[PROJECT_STATUS.ON_HOLD] || 0,
    completedProjects: map[PROJECT_STATUS.COMPLETED] || 0,
    archivedProjects: map[PROJECT_STATUS.ARCHIVED] || 0,
  };
};

/**
 * Task counts by status plus derived figures (overdue, completion rate).
 * `extraMatch` narrows the scope, e.g. to a single project or assignee.
 */
export const getTaskOverview = async (organizationId, extraMatch = {}) => {
  const match = {
    organizationId: toObjectId(organizationId),
    isDeleted: false,
    ...extraMatch,
  };

  const [byStatus, byPriority, overdue] = await Promise.all([
    Task.aggregate([
      { $match: match },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
    Task.aggregate([
      { $match: match },
      { $group: { _id: "$priority", count: { $sum: 1 } } },
    ]),
    Task.countDocuments({
      ...match,
      dueDate: { $lt: new Date() },
      status: { $nin: CLOSED_STATUSES },
    }),
  ]);

  const map = Object.fromEntries(byStatus.map((s) => [s._id, s.count]));
  const total = byStatus.reduce((sum, s) => sum + s.count, 0);
  const completed = map[TASK_STATUS.COMPLETED] || 0;

  return {
    totalTasks: total,
    pending: map[TASK_STATUS.PENDING] || 0,
    inProgress: map[TASK_STATUS.IN_PROGRESS] || 0,
    blocked: map[TASK_STATUS.BLOCKED] || 0,
    pendingApproval: map[TASK_STATUS.PENDING_APPROVAL] || 0,
    completed,
    rejected: map[TASK_STATUS.REJECTED] || 0,
    returned: map[TASK_STATUS.RETURNED] || 0,
    cancelled: map[TASK_STATUS.CANCELLED] || 0,
    overdue,
    completionRate: pct(completed, total),
    byPriority: Object.fromEntries(byPriority.map((p) => [p._id, p.count])),
  };
};

/**
 * Per-employee productivity: workload, completion rate and average turnaround.
 */
export const getEmployeePerformance = async (organizationId, { limit = 50 } = {}) => {
  const orgId = toObjectId(organizationId);

  const rows = await Task.aggregate([
    { $match: { organizationId: orgId, isDeleted: false, assignee: { $ne: null } } },
    {
      $group: {
        _id: "$assignee",
        totalTasks: { $sum: 1 },
        completedTasks: {
          $sum: { $cond: [{ $eq: ["$status", TASK_STATUS.COMPLETED] }, 1, 0] },
        },
        inProgressTasks: {
          $sum: { $cond: [{ $eq: ["$status", TASK_STATUS.IN_PROGRESS] }, 1, 0] },
        },
        pendingTasks: {
          $sum: { $cond: [{ $eq: ["$status", TASK_STATUS.PENDING] }, 1, 0] },
        },
        pendingApprovalTasks: {
          $sum: {
            $cond: [{ $eq: ["$status", TASK_STATUS.PENDING_APPROVAL] }, 1, 0],
          },
        },
        rejectedTasks: {
          $sum: { $cond: [{ $eq: ["$status", TASK_STATUS.REJECTED] }, 1, 0] },
        },
        overdueTasks: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $ne: ["$dueDate", null] },
                  { $lt: ["$dueDate", new Date()] },
                  { $not: [{ $in: ["$status", CLOSED_STATUSES] }] },
                ],
              },
              1,
              0,
            ],
          },
        },
        avgCompletionMs: {
          $avg: {
            $cond: [
              {
                $and: [
                  { $eq: ["$status", TASK_STATUS.COMPLETED] },
                  { $ne: ["$startedAt", null] },
                  { $ne: ["$completedAt", null] },
                ],
              },
              { $subtract: ["$completedAt", "$startedAt"] },
              null,
            ],
          },
        },
      },
    },
    {
      $lookup: {
        from: "employees",
        localField: "_id",
        foreignField: "_id",
        as: "employee",
      },
    },
    { $unwind: "$employee" },
    { $sort: { completedTasks: -1, totalTasks: -1 } },
    { $limit: limit },
    {
      $project: {
        _id: 0,
        employeeId: "$_id",
        name: "$employee.name",
        email: "$employee.email",
        role: "$employee.role",
        status: "$employee.status",
        totalTasks: 1,
        completedTasks: 1,
        inProgressTasks: 1,
        pendingTasks: 1,
        pendingApprovalTasks: 1,
        rejectedTasks: 1,
        overdueTasks: 1,
        avgCompletionMs: 1,
      },
    },
  ]);

  return rows.map((row) => ({
    ...row,
    assignedWorkload:
      row.pendingTasks + row.inProgressTasks + row.pendingApprovalTasks,
    completionRate: pct(row.completedTasks, row.totalTasks),
    averageCompletionHours: row.avgCompletionMs
      ? Number((row.avgCompletionMs / (1000 * 60 * 60)).toFixed(2))
      : 0,
    // Simple productivity index: completion rate penalised by overdue work.
    productivityScore: Number(
      Math.max(
        0,
        pct(row.completedTasks, row.totalTasks) -
          pct(row.overdueTasks, row.totalTasks) * 0.5,
      ).toFixed(2),
    ),
  }));
};

/**
 * Per-project progress with a naive linear estimate of the completion date.
 */
export const getProjectPerformance = async (organizationId, { limit = 50 } = {}) => {
  const orgId = toObjectId(organizationId);

  const projects = await Project.find({ organizationId: orgId })
    .select("name code status priority startDate endDate members")
    .limit(limit);

  const stats = await Task.aggregate([
    {
      $match: {
        organizationId: orgId,
        isDeleted: false,
        projectId: { $in: projects.map((p) => p._id) },
      },
    },
    {
      $group: {
        _id: "$projectId",
        totalTasks: { $sum: 1 },
        completedTasks: {
          $sum: { $cond: [{ $eq: ["$status", TASK_STATUS.COMPLETED] }, 1, 0] },
        },
        blockedTasks: {
          $sum: { $cond: [{ $eq: ["$status", TASK_STATUS.BLOCKED] }, 1, 0] },
        },
        pendingApprovalTasks: {
          $sum: {
            $cond: [{ $eq: ["$status", TASK_STATUS.PENDING_APPROVAL] }, 1, 0],
          },
        },
        overdueTasks: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $ne: ["$dueDate", null] },
                  { $lt: ["$dueDate", new Date()] },
                  { $not: [{ $in: ["$status", CLOSED_STATUSES] }] },
                ],
              },
              1,
              0,
            ],
          },
        },
        firstTaskAt: { $min: "$createdAt" },
        lastCompletedAt: { $max: "$completedAt" },
      },
    },
  ]);

  const statsById = Object.fromEntries(stats.map((s) => [String(s._id), s]));

  return projects.map((project) => {
    const s = statsById[String(project._id)] || {
      totalTasks: 0,
      completedTasks: 0,
      blockedTasks: 0,
      pendingApprovalTasks: 0,
      overdueTasks: 0,
    };
    const remaining = s.totalTasks - s.completedTasks;

    // Extrapolate from the observed completion rate so far. Only meaningful
    // once some work has actually been finished.
    let estimatedCompletionDate = null;
    if (s.completedTasks > 0 && remaining > 0 && s.firstTaskAt) {
      const elapsedMs = Date.now() - new Date(s.firstTaskAt).getTime();
      const msPerTask = elapsedMs / s.completedTasks;
      estimatedCompletionDate = new Date(Date.now() + msPerTask * remaining);
    }

    return {
      projectId: project._id,
      name: project.name,
      code: project.code,
      status: project.status,
      priority: project.priority,
      memberCount: project.members.length,
      startDate: project.startDate,
      endDate: project.endDate,
      totalTasks: s.totalTasks,
      completedTasks: s.completedTasks,
      remainingTasks: remaining,
      blockedTasks: s.blockedTasks,
      pendingApprovalTasks: s.pendingApprovalTasks,
      overdueTasks: s.overdueTasks,
      completionPercentage: pct(s.completedTasks, s.totalTasks),
      estimatedCompletionDate,
    };
  });
};

/**
 * Team analytics keyed by project: workload distribution across members.
 */
export const getTeamPerformance = async (organizationId, projectId = null) => {
  const orgId = toObjectId(organizationId);
  const match = { organizationId: orgId, isDeleted: false, assignee: { $ne: null } };
  if (projectId) match.projectId = toObjectId(projectId);

  const rows = await Task.aggregate([
    { $match: match },
    {
      $group: {
        _id: { projectId: "$projectId", assignee: "$assignee" },
        totalTasks: { $sum: 1 },
        completedTasks: {
          $sum: { $cond: [{ $eq: ["$status", TASK_STATUS.COMPLETED] }, 1, 0] },
        },
        openTasks: {
          $sum: { $cond: [{ $not: [{ $in: ["$status", CLOSED_STATUSES] }] }, 1, 0] },
        },
      },
    },
    {
      $lookup: {
        from: "employees",
        localField: "_id.assignee",
        foreignField: "_id",
        as: "employee",
      },
    },
    { $unwind: "$employee" },
    {
      $lookup: {
        from: "projects",
        localField: "_id.projectId",
        foreignField: "_id",
        as: "project",
      },
    },
    { $unwind: "$project" },
  ]);

  // Group the flat rows into one entry per project.
  const teams = {};
  rows.forEach((row) => {
    const key = String(row._id.projectId);
    teams[key] = teams[key] || {
      projectId: row._id.projectId,
      projectName: row.project.name,
      totalTasks: 0,
      completedTasks: 0,
      openTasks: 0,
      members: [],
    };
    teams[key].totalTasks += row.totalTasks;
    teams[key].completedTasks += row.completedTasks;
    teams[key].openTasks += row.openTasks;
    teams[key].members.push({
      employeeId: row._id.assignee,
      name: row.employee.name,
      role: row.employee.role,
      totalTasks: row.totalTasks,
      completedTasks: row.completedTasks,
      openTasks: row.openTasks,
      completionRate: pct(row.completedTasks, row.totalTasks),
    });
  });

  return Object.values(teams).map((team) => ({
    ...team,
    completionPercentage: pct(team.completedTasks, team.totalTasks),
    members: team.members
      .map((m) => ({
        ...m,
        // Share of the project's open work sitting with this member.
        workloadShare: pct(m.openTasks, team.openTasks),
      }))
      .sort((a, b) => b.totalTasks - a.totalTasks),
  }));
};

/** Tasks created vs completed per day over the trailing `days` window. */
export const getTaskTrend = async (organizationId, days = 30) => {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const orgId = toObjectId(organizationId);

  const [created, completed] = await Promise.all([
    Task.aggregate([
      { $match: { organizationId: orgId, isDeleted: false, createdAt: { $gte: since } } },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
          count: { $sum: 1 },
        },
      },
    ]),
    Task.aggregate([
      {
        $match: {
          organizationId: orgId,
          isDeleted: false,
          completedAt: { $gte: since, $ne: null },
        },
      },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m-%d", date: "$completedAt" } },
          count: { $sum: 1 },
        },
      },
    ]),
  ]);

  const createdMap = Object.fromEntries(created.map((c) => [c._id, c.count]));
  const completedMap = Object.fromEntries(completed.map((c) => [c._id, c.count]));

  const series = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const date = new Date(Date.now() - i * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    series.push({
      date,
      created: createdMap[date] || 0,
      completed: completedMap[date] || 0,
    });
  }
  return series;
};

export { pct };
