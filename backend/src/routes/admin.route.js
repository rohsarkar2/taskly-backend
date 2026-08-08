import { Router } from "express";

import {
  registerAdmin,
  loginAdmin,
  getAdminDetails,
  updateAdminProfile,
  logoutAdmin,
  refreshAdminToken,
  changeAdminPassword,
  forgotAdminPassword,
  verifyAdminResetOtp,
  resetAdminPassword,
} from "../controllers/admin/auth.controller.js";

import {
  getOrganization,
  updateOrganization,
  uploadOrganizationLogo,
  getSettings,
  updateWorkflowSettings,
  updateSecuritySettings,
  updateNotificationSettings,
  updateScheduleSettings,
} from "../controllers/admin/organization.controller.js";

import {
  getPendingEmployees,
  approveEmployee,
  rejectEmployee,
  listEmployees,
  getEmployeeById,
  updateEmployeeRole,
  suspendEmployee,
  activateEmployee,
  removeEmployee,
  getEmployeeStats,
  getEmployeeProjects,
  getEmployeeTasks,
} from "../controllers/admin/employee.controller.js";

import {
  createProject,
  listProjects,
  getProjectById,
  updateProject,
  archiveProject,
  unarchiveProject,
  deleteProject,
  addProjectMembers,
  removeProjectMembers,
  assignManagers,
  assignTeamLeads,
  updateProjectWorkflow,
  uploadProjectDocumentsHandler,
  deleteProjectDocument,
} from "../controllers/admin/project.controller.js";

import {
  createTask,
  listTasks,
  getTaskById,
  updateTask,
  updateTaskPriority,
  updateTaskDueDate,
  reassignTask,
  deleteTask,
  getTaskTimeline,
  getPendingApprovals,
  approveTask,
  rejectTask,
  returnTask,
  refreshTaskApprovers,
} from "../controllers/admin/task.controller.js";

import {
  getOverview,
  getOrganizationAnalytics,
  getProjectAnalytics,
  getTaskAnalytics,
  getEmployeeAnalytics,
  getTeamAnalytics,
  getTrends,
} from "../controllers/admin/analytics.controller.js";

import {
  generateReport,
  listReportTypes,
} from "../controllers/admin/report.controller.js";

import {
  addComment,
  listComments,
  listReplies,
  updateComment,
  deleteComment,
  getMentionableUsers,
} from "../controllers/shared/comment.controller.js";

import {
  listNotifications,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
  deleteNotification,
  clearReadNotifications,
} from "../controllers/shared/notification.controller.js";

import {
  listActivityLogs,
  listActivityActions,
  getRecentActivity,
} from "../controllers/shared/activityLog.controller.js";

import { verifyToken, verifyAdmin } from "../middlewares/auth.middleware.js";
import {
  authLimiter,
  passwordResetLimiter,
  otpVerifyLimiter,
  reportLimiter,
} from "../middlewares/rateLimit.middleware.js";
import {
  uploadLogo,
  uploadProjectDocuments,
} from "../middlewares/upload.middleware.js";
import { rejectUnknownRoutes } from "../middlewares/routeGuard.middleware.js";

const router = Router();

// Unknown paths / wrong methods answer 404 / 405 here, so the auth barrier
// below never has to field a routing question with "Access token is required".
rejectUnknownRoutes(router);

/* ----------------------------- Authentication ----------------------------- */
router.post("/auth/register", authLimiter, registerAdmin);
router.post("/auth/login", authLimiter, loginAdmin);
router.post("/auth/refresh-token", refreshAdminToken);
router.post("/auth/forgot-password", passwordResetLimiter, forgotAdminPassword);
router.post("/auth/verify-reset-otp", otpVerifyLimiter, verifyAdminResetOtp);
router.post("/auth/reset-password", passwordResetLimiter, resetAdminPassword);

// Every route below requires an authenticated admin.
router.use(verifyToken, verifyAdmin);

router.get("/auth/me", getAdminDetails);
router.put("/auth/me", updateAdminProfile);
router.post("/auth/logout", logoutAdmin);
router.post("/auth/change-password", changeAdminPassword);

/* ----------------------------- Organization ------------------------------ */
router.get("/organization", getOrganization);
router.put("/organization", updateOrganization);
router.post("/organization/logo", uploadLogo, uploadOrganizationLogo);
router.get("/organization/settings", getSettings);
router.put("/organization/settings/workflow", updateWorkflowSettings);
router.put("/organization/settings/security", updateSecuritySettings);
router.put("/organization/settings/notifications", updateNotificationSettings);
router.put("/organization/settings/schedule", updateScheduleSettings);

/* -------------------------- Employee management -------------------------- */
// `/pending` is declared before `/:id` so it is not swallowed by the param route.
router.get("/employees/pending", getPendingEmployees);
router.get("/employees", listEmployees);
router.get("/employees/:id", getEmployeeById);
router.get("/employees/:id/stats", getEmployeeStats);
router.get("/employees/:id/projects", getEmployeeProjects);
router.get("/employees/:id/tasks", getEmployeeTasks);
router.post("/employees/:id/approve", approveEmployee);
router.post("/employees/:id/reject", rejectEmployee);
router.put("/employees/:id/role", updateEmployeeRole);
router.put("/employees/:id/suspend", suspendEmployee);
router.put("/employees/:id/activate", activateEmployee);
router.delete("/employees/:id", removeEmployee);

/* --------------------------- Project management -------------------------- */
router.post("/projects", createProject);
router.get("/projects", listProjects);
router.get("/projects/:id", getProjectById);
router.put("/projects/:id", updateProject);
router.delete("/projects/:id", deleteProject);
router.put("/projects/:id/archive", archiveProject);
router.put("/projects/:id/unarchive", unarchiveProject);
router.post("/projects/:id/members", addProjectMembers);
router.delete("/projects/:id/members", removeProjectMembers);
router.put("/projects/:id/managers", assignManagers);
router.put("/projects/:id/team-leads", assignTeamLeads);
router.put("/projects/:id/workflow", updateProjectWorkflow);
router.post(
  "/projects/:id/documents",
  uploadProjectDocuments,
  uploadProjectDocumentsHandler,
);
router.delete("/projects/:id/documents/:documentId", deleteProjectDocument);

/* ----------------------------- Task management ---------------------------- */
// Approval-center routes precede `/:id` for the same reason as above.
router.get("/tasks/approvals/pending", getPendingApprovals);
router.post("/tasks", createTask);
router.get("/tasks", listTasks);
router.get("/tasks/:id", getTaskById);
router.put("/tasks/:id", updateTask);
router.delete("/tasks/:id", deleteTask);
router.put("/tasks/:id/priority", updateTaskPriority);
router.put("/tasks/:id/due-date", updateTaskDueDate);
router.put("/tasks/:id/reassign", reassignTask);
router.get("/tasks/:id/timeline", getTaskTimeline);
router.post("/tasks/:id/approve", approveTask);
router.post("/tasks/:id/reject", rejectTask);
router.post("/tasks/:id/return", returnTask);
router.post("/tasks/:id/reassign-approvers", refreshTaskApprovers);

/* -------------------------------- Comments -------------------------------- */
router.get("/tasks/:id/comments", listComments);
router.post("/tasks/:id/comments", addComment);
router.get("/tasks/:id/mentionable", getMentionableUsers);
router.get("/comments/:commentId/replies", listReplies);
router.put("/comments/:commentId", updateComment);
router.delete("/comments/:commentId", deleteComment);

/* -------------------------------- Analytics ------------------------------- */
router.get("/analytics/overview", getOverview);
router.get("/analytics/organization", getOrganizationAnalytics);
router.get("/analytics/projects", getProjectAnalytics);
router.get("/analytics/tasks", getTaskAnalytics);
router.get("/analytics/employees", getEmployeeAnalytics);
router.get("/analytics/teams", getTeamAnalytics);
router.get("/analytics/trends", getTrends);

/* --------------------------------- Reports -------------------------------- */
router.get("/reports", listReportTypes);
router.get("/reports/:type", reportLimiter, generateReport);

/* ------------------------------ Notifications ----------------------------- */
router.get("/notifications", listNotifications);
router.get("/notifications/unread-count", getUnreadCount);
router.put("/notifications/read-all", markAllAsRead);
router.delete("/notifications/read", clearReadNotifications);
router.put("/notifications/:id/read", markAsRead);
router.delete("/notifications/:id", deleteNotification);

/* ------------------------------ Activity logs ----------------------------- */
router.get("/activity-logs", listActivityLogs);
router.get("/activity-logs/actions", listActivityActions);
router.get("/activity-logs/recent", getRecentActivity);

export default router;
