import { Project } from "../../models/project.model.js";
import { Task } from "../../models/task.model.js";
import asyncHandler from "../../utils/asyncHandler.js";
import { sendSuccess } from "../../utils/ApiResponse.js";
import { assertEnum, escapeRegex } from "../../utils/validators.js";
import { getPagination, buildPaginationMeta, buildSort } from "../../utils/pagination.js";
import {
  canAssignTaskTo,
  getProjectForEmployee,
  projectRoleFor,
  resolveWorkflow,
} from "../../services/access.service.js";
import { PROJECT_STATUSES, TASK_STATUS } from "../../config/constant.js";

// `role` is required for projectRoleFor to see organization-wide leadership.
const MEMBER_FIELDS = "name email role avatar designation";

/**
 * GET /api/v1/employee/projects
 * Returns only the projects the employee is a member of.
 */
export const listMyProjects = asyncHandler(async (req, res) => {
  const { page, limit, skip } = getPagination(req.query);
  const { status, search } = req.query;

  const filter = {
    organizationId: req.user.organizationId,
    members: req.user._id,
  };
  if (status) filter.status = assertEnum(status, PROJECT_STATUSES, "status");
  if (search) {
    const rx = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ name: rx }, { description: rx }, { code: rx }];
  }

  const sort = buildSort(req.query, ["name", "createdAt", "endDate", "priority"]);

  const [projects, total] = await Promise.all([
    Project.find(filter)
      .select("-documents -workflow")
      .sort(sort)
      .skip(skip)
      .limit(limit),
    Project.countDocuments(filter),
  ]);

  // One aggregation for every project's task counts, including the caller's own.
  const counts = await Task.aggregate([
    {
      $match: {
        projectId: { $in: projects.map((p) => p._id) },
        isDeleted: false,
      },
    },
    {
      $group: {
        _id: "$projectId",
        totalTasks: { $sum: 1 },
        completedTasks: {
          $sum: { $cond: [{ $eq: ["$status", TASK_STATUS.COMPLETED] }, 1, 0] },
        },
        myTasks: {
          $sum: { $cond: [{ $eq: ["$assignee", req.user._id] }, 1, 0] },
        },
      },
    },
  ]);
  const countsById = Object.fromEntries(counts.map((c) => [String(c._id), c]));

  const enriched = projects.map((project) => {
    const c = countsById[String(project._id)] || {
      totalTasks: 0,
      completedTasks: 0,
      myTasks: 0,
    };
    return {
      ...project.toObject(),
      projectRole: projectRoleFor(project, req.user),
      memberCount: project.members.length,
      taskStats: {
        totalTasks: c.totalTasks,
        completedTasks: c.completedTasks,
        myTasks: c.myTasks,
        completionPercentage: c.totalTasks
          ? Number(((c.completedTasks / c.totalTasks) * 100).toFixed(2))
          : 0,
      },
    };
  });

  return sendSuccess(
    res,
    200,
    "Projects retrieved successfully",
    { projects: enriched },
    { pagination: buildPaginationMeta(total, page, limit) },
  );
});

/** GET /api/v1/employee/projects/:id */
export const getMyProjectById = asyncHandler(async (req, res) => {
  const project = await getProjectForEmployee(req.params.id, req.user);
  const workflow = await resolveWorkflow(project, req.user.organizationId);

  await project.populate([
    { path: "managers", select: MEMBER_FIELDS },
    { path: "teamLeads", select: MEMBER_FIELDS },
  ]);

  const stats = await Task.aggregate([
    { $match: { projectId: project._id, isDeleted: false } },
    { $group: { _id: "$status", count: { $sum: 1 } } },
  ]);
  const byStatus = Object.fromEntries(stats.map((s) => [s._id, s.count]));
  const total = stats.reduce((sum, s) => sum + s.count, 0);
  const completed = byStatus[TASK_STATUS.COMPLETED] || 0;

  return sendSuccess(res, 200, "Project retrieved successfully", {
    project: {
      ...project.toObject(),
      // Members are exposed through the dedicated members endpoint.
      members: undefined,
      projectRole: projectRoleFor(project, req.user),
    },
    workflow,
    taskStats: {
      total,
      byStatus,
      completionPercentage: total
        ? Number(((completed / total) * 100).toFixed(2))
        : 0,
    },
  });
});

/** GET /api/v1/employee/projects/:id/members */
export const getProjectMembers = asyncHandler(async (req, res) => {
  const project = await getProjectForEmployee(req.params.id, req.user);
  await project.populate({ path: "members", select: MEMBER_FIELDS });

  const members = project.members.map((member) => ({
    id: member._id,
    name: member.name,
    email: member.email,
    role: member.role,
    avatar: member.avatar,
    designation: member.designation,
    projectRole: projectRoleFor(project, member),
    // Lets the client build an assignee picker without reimplementing the
    // seniority rule. Self-assignment is always allowed.
    assignable:
      String(member._id) === String(req.user._id) ||
      canAssignTaskTo(project, req.user, member),
  }));

  return sendSuccess(res, 200, "Project members retrieved successfully", {
    members,
  });
});

/**
 * GET /api/v1/employee/projects/:id/timeline
 * A chronological digest of the project's task milestones.
 */
export const getProjectTimeline = asyncHandler(async (req, res) => {
  const project = await getProjectForEmployee(req.params.id, req.user);
  const { limit } = getPagination(req.query);

  const tasks = await Task.find({ projectId: project._id, isDeleted: false })
    .populate("assignee", "name avatar")
    .select("title status priority dueDate completedAt createdAt timeline")
    .sort({ updatedAt: -1 })
    .limit(limit);

  const events = tasks.flatMap((task) =>
    task.timeline.slice(-5).map((entry) => ({
      taskId: task._id,
      taskTitle: task.title,
      action: entry.action,
      message: entry.message,
      actorName: entry.actorName,
      createdAt: entry.createdAt,
    })),
  );

  events.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  return sendSuccess(res, 200, "Project timeline retrieved successfully", {
    project: {
      id: project._id,
      name: project.name,
      startDate: project.startDate,
      endDate: project.endDate,
      status: project.status,
    },
    events: events.slice(0, limit),
  });
});
