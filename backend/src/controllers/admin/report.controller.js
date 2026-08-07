import { Task } from "../../models/task.model.js";
import asyncHandler from "../../utils/asyncHandler.js";
import { sendSuccess } from "../../utils/ApiResponse.js";
import { assertEnum, assertObjectId } from "../../utils/validators.js";
import { buildTaskFilter } from "../../services/task.service.js";
import {
  getEmployeePerformance,
  getProjectPerformance,
  getTeamPerformance,
} from "../../services/analytics.service.js";
import {
  REPORT_COLUMNS,
  SUPPORTED_FORMATS,
  sendReport,
} from "../../services/report.service.js";
import { recordActivity } from "../../services/activity.service.js";
import { notify } from "../../services/notification.service.js";
import { ACTIVITY_ACTION, NOTIFICATION_TYPE } from "../../config/constant.js";

/** Hard cap on exported rows so a report can never exhaust memory. */
const MAX_REPORT_ROWS = 5000;

/** Row builders per report type. */
const BUILDERS = {
  projects: async (organizationId) =>
    getProjectPerformance(organizationId, { limit: MAX_REPORT_ROWS }),

  employees: async (organizationId) =>
    getEmployeePerformance(organizationId, { limit: MAX_REPORT_ROWS }),

  teams: async (organizationId, query) => {
    const projectId = query.projectId
      ? assertObjectId(query.projectId, "projectId")
      : null;
    const teams = await getTeamPerformance(organizationId, projectId);
    // Flatten project → members into one row per member.
    return teams.flatMap((team) =>
      team.members.map((member) => ({
        projectName: team.projectName,
        memberName: member.name,
        role: member.role,
        totalTasks: member.totalTasks,
        completedTasks: member.completedTasks,
        openTasks: member.openTasks,
        completionRate: member.completionRate,
        workloadShare: member.workloadShare,
      })),
    );
  },

  tasks: async (organizationId, query) => {
    const filter = buildTaskFilter(query, { organizationId });
    const tasks = await Task.find(filter)
      .populate("projectId", "name")
      .populate("assignee", "name")
      .select("-timeline")
      .sort({ createdAt: -1 })
      .limit(MAX_REPORT_ROWS);

    return tasks.map((task) => ({
      title: task.title,
      projectName: task.projectId?.name || "—",
      assigneeName: task.assignee?.name || "Unassigned",
      status: task.status,
      priority: task.priority,
      dueDate: task.dueDate,
      completedAt: task.completedAt,
      isOverdue: task.isOverdue,
      createdAt: task.createdAt,
    }));
  },
};

const TITLES = {
  projects: "Project Report",
  employees: "Employee Report",
  teams: "Team Report",
  tasks: "Task Report",
};

/**
 * GET /api/v1/admin/reports/:type?format=json|csv|excel|pdf
 * `type` is one of projects | employees | teams | tasks.
 */
export const generateReport = asyncHandler(async (req, res) => {
  const type = assertEnum(req.params.type, Object.keys(BUILDERS), "report type");
  const format = assertEnum(
    (req.query.format || "json").toLowerCase(),
    SUPPORTED_FORMATS,
    "format",
  );

  const organizationId = req.user.organizationId;
  const rows = await BUILDERS[type](organizationId, req.query);
  const columns = REPORT_COLUMNS[type];

  await recordActivity({
    organizationId,
    action: ACTIVITY_ACTION.REPORT_GENERATED,
    description: `${TITLES[type]} generated (${format})`,
    actor: req.user,
    entityType: "report",
    meta: { type, format, rowCount: rows.length },
    req,
  });

  await notify({
    organizationId,
    recipientId: req.user._id,
    recipientModel: "Admin",
    type: NOTIFICATION_TYPE.REPORT_GENERATED,
    title: "Report ready",
    message: `Your ${TITLES[type].toLowerCase()} (${format.toUpperCase()}) with ${rows.length} record(s) is ready.`,
    entityType: "report",
    meta: { type, format },
  });

  if (format === "json") {
    return sendSuccess(res, 200, `${TITLES[type]} generated successfully`, {
      type,
      generatedAt: new Date(),
      columns,
      rowCount: rows.length,
      truncated: rows.length >= MAX_REPORT_ROWS,
      rows,
    });
  }

  return sendReport(res, {
    format,
    rows,
    columns,
    title: TITLES[type],
    subtitle: `${req.user.organizationName} · Generated ${new Date().toISOString().slice(0, 19).replace("T", " ")} UTC`,
    fileName: `taskly-${type}`,
  });
});

/** GET /api/v1/admin/reports — describes what can be generated. */
export const listReportTypes = asyncHandler(async (_req, res) =>
  sendSuccess(res, 200, "Available reports retrieved successfully", {
    formats: SUPPORTED_FORMATS,
    maxRows: MAX_REPORT_ROWS,
    reports: Object.keys(BUILDERS).map((type) => ({
      type,
      title: TITLES[type],
      columns: REPORT_COLUMNS[type].map((c) => c.label),
      filters:
        type === "tasks"
          ? ["status", "priority", "projectId", "assignee", "dueBefore", "dueAfter", "overdue", "search"]
          : type === "teams"
            ? ["projectId"]
            : [],
    })),
  }),
);
