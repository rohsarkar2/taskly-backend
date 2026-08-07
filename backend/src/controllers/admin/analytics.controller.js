import asyncHandler from "../../utils/asyncHandler.js";
import { sendSuccess } from "../../utils/ApiResponse.js";
import { assertObjectId } from "../../utils/validators.js";
import {
  getEmployeeOverview,
  getProjectOverview,
  getTaskOverview,
  getEmployeePerformance,
  getProjectPerformance,
  getTeamPerformance,
  getTaskTrend,
} from "../../services/analytics.service.js";

/**
 * GET /api/v1/admin/analytics/overview
 * Single call powering the admin dashboard header tiles.
 */
export const getOverview = asyncHandler(async (req, res) => {
  const organizationId = req.user.organizationId;

  const [employees, projects, tasks] = await Promise.all([
    getEmployeeOverview(organizationId),
    getProjectOverview(organizationId),
    getTaskOverview(organizationId),
  ]);

  return sendSuccess(res, 200, "Analytics overview retrieved successfully", {
    employees,
    projects,
    tasks,
  });
});

/** GET /api/v1/admin/analytics/organization */
export const getOrganizationAnalytics = asyncHandler(async (req, res) => {
  const data = await getEmployeeOverview(req.user.organizationId);
  return sendSuccess(res, 200, "Organization analytics retrieved successfully", data);
});

/** GET /api/v1/admin/analytics/projects */
export const getProjectAnalytics = asyncHandler(async (req, res) => {
  const organizationId = req.user.organizationId;
  const limit = Math.min(parseInt(req.query.limit, 10) || 50, 100);

  const [summary, projects] = await Promise.all([
    getProjectOverview(organizationId),
    getProjectPerformance(organizationId, { limit }),
  ]);

  return sendSuccess(res, 200, "Project analytics retrieved successfully", {
    summary,
    projects,
  });
});

/** GET /api/v1/admin/analytics/tasks */
export const getTaskAnalytics = asyncHandler(async (req, res) => {
  const organizationId = req.user.organizationId;
  const extraMatch = {};
  if (req.query.projectId) {
    extraMatch.projectId = assertObjectId(req.query.projectId, "projectId");
  }

  const days = Math.min(parseInt(req.query.days, 10) || 30, 180);
  const [summary, trend] = await Promise.all([
    getTaskOverview(organizationId, extraMatch),
    getTaskTrend(organizationId, days),
  ]);

  return sendSuccess(res, 200, "Task analytics retrieved successfully", {
    summary,
    trend,
  });
});

/** GET /api/v1/admin/analytics/employees */
export const getEmployeeAnalytics = asyncHandler(async (req, res) => {
  const limit = Math.min(parseInt(req.query.limit, 10) || 50, 100);
  const employees = await getEmployeePerformance(req.user.organizationId, { limit });
  return sendSuccess(res, 200, "Employee analytics retrieved successfully", {
    employees,
  });
});

/** GET /api/v1/admin/analytics/teams */
export const getTeamAnalytics = asyncHandler(async (req, res) => {
  const projectId = req.query.projectId
    ? assertObjectId(req.query.projectId, "projectId")
    : null;
  const teams = await getTeamPerformance(req.user.organizationId, projectId);
  return sendSuccess(res, 200, "Team analytics retrieved successfully", { teams });
});

/** GET /api/v1/admin/analytics/trends */
export const getTrends = asyncHandler(async (req, res) => {
  const days = Math.min(parseInt(req.query.days, 10) || 30, 180);
  const trend = await getTaskTrend(req.user.organizationId, days);
  return sendSuccess(res, 200, "Task trends retrieved successfully", { days, trend });
});
