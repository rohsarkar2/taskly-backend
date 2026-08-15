import { Router } from "express";

import {
  registerEmployee,
  loginEmployee,
  logoutEmployee,
  refreshEmployeeToken,
  initializeEmployee,
  changeEmployeePassword,
  forgotEmployeePassword,
  verifyEmployeeResetOtp,
  resetEmployeePassword,
} from "../controllers/employee/auth.controller.js";

import {
  getProfile,
  updateProfile,
  uploadProfilePicture,
  getAssignedRole,
  getMyOrganization,
} from "../controllers/employee/profile.controller.js";

import {
  listMyProjects,
  getMyProjectById,
  getProjectMembers,
  getProjectTimeline,
} from "../controllers/employee/project.controller.js";

import {
  createTask,
  listTasks,
  listAssignedTasks,
  listCreatedTasks,
  listTeamTasks,
  getTaskById,
  updateTask,
  deleteTask,
  updateTaskStatus,
  acceptAssignment,
  startTask,
  completeTask,
  uploadTaskAttachments,
  deleteTaskAttachment,
  getTaskTimeline,
  getMyPendingApprovals,
  getMySubmittedForApproval,
  approveTaskAsApprover,
  rejectTaskAsApprover,
  returnTaskAsApprover,
} from "../controllers/employee/task.controller.js";

import {
  getDashboard,
  getUpcomingTasks,
  getMyWorkload,
} from "../controllers/employee/dashboard.controller.js";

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
  verifyToken,
  verifyEmployee,
  requireApprovedEmployee,
} from "../middlewares/auth.middleware.js";
import {
  authLimiter,
  passwordResetLimiter,
  otpVerifyLimiter,
} from "../middlewares/rateLimit.middleware.js";
import {
  uploadAvatar,
  uploadAttachments,
} from "../middlewares/upload.middleware.js";
import { rejectUnknownRoutes } from "../middlewares/routeGuard.middleware.js";

const router = Router();

// Unknown paths / wrong methods answer 404 / 405 here, so neither the auth
// barrier nor the approval gate below misreports a routing mistake.
rejectUnknownRoutes(router);

/* ----------------------------- Authentication ----------------------------- */
router.post("/auth/register", authLimiter, registerEmployee);
router.post("/auth/login", authLimiter, loginEmployee);
router.post("/auth/refresh-token", refreshEmployeeToken);
router.post("/auth/forgot-password", passwordResetLimiter, forgotEmployeePassword);
router.post("/auth/verify-reset-otp", otpVerifyLimiter, verifyEmployeeResetOtp);
router.post("/auth/reset-password", passwordResetLimiter, resetEmployeePassword);

// Authenticated, but reachable while the account is still pending approval.
router.use(verifyToken, verifyEmployee);

router.get("/auth/initialize", initializeEmployee);
router.post("/auth/logout", logoutEmployee);
router.post("/auth/change-password", changeEmployeePassword);
router.get("/profile", getProfile);
router.put("/profile", updateProfile);
router.post("/profile/avatar", uploadAvatar, uploadProfilePicture);
router.get("/profile/role", getAssignedRole);
router.get("/notifications", listNotifications);
router.get("/notifications/unread-count", getUnreadCount);
router.put("/notifications/read-all", markAllAsRead);
router.delete("/notifications/read", clearReadNotifications);
router.put("/notifications/:id/read", markAsRead);
router.delete("/notifications/:id", deleteNotification);

// Everything below requires an approved, active account.
router.use(requireApprovedEmployee);

router.get("/organization", getMyOrganization);

/* -------------------------------- Dashboard ------------------------------- */
router.get("/dashboard", getDashboard);
router.get("/dashboard/upcoming", getUpcomingTasks);
router.get("/dashboard/workload", getMyWorkload);

/* --------------------------------- Projects ------------------------------- */
router.get("/projects", listMyProjects);
router.get("/projects/:id", getMyProjectById);
router.get("/projects/:id/members", getProjectMembers);
router.get("/projects/:id/timeline", getProjectTimeline);

/* ---------------------------------- Tasks --------------------------------- */
// Literal segments are registered before `/:id` so they are not captured by it.
router.get("/tasks/assigned", listAssignedTasks);
router.get("/tasks/created", listCreatedTasks);
router.get("/tasks/team", listTeamTasks);
router.get("/tasks/approvals/pending", getMyPendingApprovals);
router.get("/tasks/approvals/submitted", getMySubmittedForApproval);

router.post("/tasks", createTask);
router.get("/tasks", listTasks);
router.get("/tasks/:id", getTaskById);
router.put("/tasks/:id", updateTask);
router.delete("/tasks/:id", deleteTask);
router.put("/tasks/:id/status", updateTaskStatus);
router.post("/tasks/:id/accept", acceptAssignment);
router.post("/tasks/:id/start", startTask);
router.post("/tasks/:id/complete", completeTask);
router.get("/tasks/:id/timeline", getTaskTimeline);
router.post("/tasks/:id/attachments", uploadAttachments, uploadTaskAttachments);
router.delete("/tasks/:id/attachments/:attachmentId", deleteTaskAttachment);

// Approval actions available to managers / team leads on mobile.
router.post("/tasks/:id/approve", approveTaskAsApprover);
router.post("/tasks/:id/reject", rejectTaskAsApprover);
router.post("/tasks/:id/return", returnTaskAsApprover);

/* -------------------------------- Comments -------------------------------- */
router.get("/tasks/:id/comments", listComments);
router.post("/tasks/:id/comments", addComment);
router.get("/tasks/:id/mentionable", getMentionableUsers);
router.get("/comments/:commentId/replies", listReplies);
router.put("/comments/:commentId", updateComment);
router.delete("/comments/:commentId", deleteComment);

export default router;
