import { Task } from "../../models/task.model.js";
import { Project } from "../../models/project.model.js";
import { Notification } from "../../models/notification.model.js";
import asyncHandler from "../../utils/asyncHandler.js";
import { sendSuccess } from "../../utils/ApiResponse.js";
import { getEmployeeProjectIds } from "../../services/access.service.js";
import { APPROVAL_STAGE, TASK_STATUS } from "../../config/constant.js";

const OPEN_STATUSES = [
  TASK_STATUS.PENDING,
  TASK_STATUS.IN_PROGRESS,
  TASK_STATUS.BLOCKED,
  TASK_STATUS.RETURNED,
];

/** Start and end of the caller's current day, in server time. */
const todayBounds = () => {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { start, end };
};

/**
 * GET /api/v1/employee/dashboard
 * Everything the mobile home screen needs in one round trip.
 */
export const getDashboard = asyncHandler(async (req, res) => {
  const employeeId = req.user._id;
  const organizationId = req.user.organizationId;
  const { start, end } = todayBounds();
  const now = new Date();

  const mine = { assignee: employeeId, isDeleted: false, organizationId };
  // Tasks proposed but not yet approved are not work the employee holds, so
  // they are kept out of every "my tasks" figure and counted on their own.
  const notAProposal = { $ne: APPROVAL_STAGE.CREATION };
  const myActive = { ...mine, approvalStage: notAProposal };

  const [
    statusCounts,
    overdueCount,
    todaysTasks,
    pendingApprovalCount,
    awaitingCreationApprovalCount,
    awaitingMyApprovalCount,
    projectCount,
    unreadNotifications,
    recentActivity,
  ] = await Promise.all([
    Task.aggregate([
      {
        $match: {
          assignee: employeeId,
          isDeleted: false,
          approvalStage: notAProposal,
        },
      },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
    Task.countDocuments({
      ...myActive,
      dueDate: { $lt: now },
      status: {
        $nin: [
          TASK_STATUS.COMPLETED,
          TASK_STATUS.CANCELLED,
          TASK_STATUS.REJECTED,
        ],
      },
    }),
    Task.find({ ...myActive, dueDate: { $gte: start, $lt: end } })
      .populate("projectId", "name code")
      .select("title status priority dueDate projectId")
      .sort({ priority: -1, dueDate: 1 })
      .limit(20),
    Task.countDocuments({
      ...mine,
      status: TASK_STATUS.PENDING_APPROVAL,
      approvalStage: APPROVAL_STAGE.COMPLETION,
    }),
    Task.countDocuments({
      ...mine,
      status: TASK_STATUS.PENDING_APPROVAL,
      approvalStage: APPROVAL_STAGE.CREATION,
    }),
    // Both stages queue up for the approver.
    Task.countDocuments({
      organizationId,
      isDeleted: false,
      status: TASK_STATUS.PENDING_APPROVAL,
      approvers: employeeId,
    }),
    Project.countDocuments({ organizationId, members: employeeId }),
    Notification.countDocuments({ recipientId: employeeId, isRead: false }),
    Task.find({ ...mine })
      .select("title status timeline updatedAt")
      .sort({ updatedAt: -1 })
      .limit(10),
  ]);

  const byStatus = Object.fromEntries(statusCounts.map((s) => [s._id, s.count]));
  const total = statusCounts.reduce((sum, s) => sum + s.count, 0);
  const completed = byStatus[TASK_STATUS.COMPLETED] || 0;

  const activity = recentActivity
    .flatMap((task) =>
      (task.timeline || []).slice(-2).map((entry) => ({
        taskId: task._id,
        taskTitle: task.title,
        action: entry.action,
        message: entry.message,
        actorName: entry.actorName,
        createdAt: entry.createdAt,
      })),
    )
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, 15);

  return sendSuccess(res, 200, "Dashboard retrieved successfully", {
    summary: {
      assignedTasks: total,
      pendingTasks: byStatus[TASK_STATUS.PENDING] || 0,
      inProgressTasks: byStatus[TASK_STATUS.IN_PROGRESS] || 0,
      blockedTasks: byStatus[TASK_STATUS.BLOCKED] || 0,
      returnedTasks: byStatus[TASK_STATUS.RETURNED] || 0,
      completedTasks: completed,
      rejectedTasks: byStatus[TASK_STATUS.REJECTED] || 0,
      overdueTasks: overdueCount,
      pendingApprovals: pendingApprovalCount,
      awaitingCreationApproval: awaitingCreationApprovalCount,
      awaitingMyApproval: awaitingMyApprovalCount,
      openTasks: OPEN_STATUSES.reduce((sum, s) => sum + (byStatus[s] || 0), 0),
      projects: projectCount,
      unreadNotifications,
      completionRate: total ? Number(((completed / total) * 100).toFixed(2)) : 0,
    },
    todaysTasks,
    recentActivity: activity,
  });
});

/**
 * GET /api/v1/employee/dashboard/upcoming
 * Tasks due within the next `?days=7` window.
 */
export const getUpcomingTasks = asyncHandler(async (req, res) => {
  const days = Math.min(parseInt(req.query.days, 10) || 7, 90);
  const until = new Date(Date.now() + days * 24 * 60 * 60 * 1000);

  const tasks = await Task.find({
    assignee: req.user._id,
    organizationId: req.user.organizationId,
    isDeleted: false,
    dueDate: { $gte: new Date(), $lte: until },
    status: { $nin: [TASK_STATUS.COMPLETED, TASK_STATUS.CANCELLED] },
    approvalStage: { $ne: APPROVAL_STAGE.CREATION },
  })
    .populate("projectId", "name code")
    .select("title status priority dueDate projectId")
    .sort({ dueDate: 1 })
    .limit(50);

  return sendSuccess(res, 200, "Upcoming tasks retrieved successfully", {
    days,
    tasks,
  });
});

/**
 * GET /api/v1/employee/dashboard/workload
 * Open work grouped by the employee's projects.
 */
export const getMyWorkload = asyncHandler(async (req, res) => {
  const projectIds = await getEmployeeProjectIds(req.user);

  const rows = await Task.aggregate([
    {
      $match: {
        assignee: req.user._id,
        isDeleted: false,
        projectId: { $in: projectIds },
        approvalStage: { $ne: APPROVAL_STAGE.CREATION },
      },
    },
    {
      $group: {
        _id: "$projectId",
        total: { $sum: 1 },
        open: {
          $sum: { $cond: [{ $in: ["$status", OPEN_STATUSES] }, 1, 0] },
        },
        completed: {
          $sum: { $cond: [{ $eq: ["$status", TASK_STATUS.COMPLETED] }, 1, 0] },
        },
      },
    },
    {
      $lookup: {
        from: "projects",
        localField: "_id",
        foreignField: "_id",
        as: "project",
      },
    },
    { $unwind: "$project" },
    {
      $project: {
        _id: 0,
        projectId: "$_id",
        projectName: "$project.name",
        projectStatus: "$project.status",
        total: 1,
        open: 1,
        completed: 1,
      },
    },
    { $sort: { open: -1 } },
  ]);

  return sendSuccess(res, 200, "Workload retrieved successfully", {
    workload: rows,
  });
});
