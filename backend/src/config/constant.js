export const DB_NAME = "Taskly";

// Product name, used in email subjects, bodies and the From header.
export const APP_NAME = process.env.APP_NAME || "Taskly";

// JWT Configuration
export const JWT_SECRET =
  process.env.JWT_SECRET || "your-secret-key-change-this-in-production";
export const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || "7d";
export const REFRESH_TOKEN_SECRET =
  process.env.REFRESH_TOKEN_SECRET ||
  "your-refresh-secret-key-change-this-in-production";
export const REFRESH_TOKEN_EXPIRES_IN =
  process.env.REFRESH_TOKEN_EXPIRES_IN || "30d";

// Password reset OTP. Six digits is only a million combinations, so the short
// lifetime and the per-account attempt cap below are what actually keep it from
// being guessed — the IP rate limiter alone would not.
export const RESET_OTP_LENGTH = 6;
export const RESET_OTP_EXPIRES_MS = 1000 * 60 * 10; // 10 minutes
export const RESET_OTP_MAX_ATTEMPTS = 5;

// Lifetime of the token handed out once an OTP has been verified. It only has
// to survive the hop from the "enter code" screen to the "new password" screen.
export const RESET_TOKEN_EXPIRES_MS = 1000 * 60 * 15; // 15 minutes

// Employee roles. Ordered from most to least privileged so that role
// comparisons can use the index in this array.
export const ROLES = {
  ADMIN: "admin",
  MANAGER: "manager",
  TEAM_LEAD: "team_lead",
  TEAM_MEMBER: "team_member",
};

export const ROLE_HIERARCHY = [
  ROLES.ADMIN,
  ROLES.MANAGER,
  ROLES.TEAM_LEAD,
  ROLES.TEAM_MEMBER,
];

export const EMPLOYEE_ROLES = [
  ROLES.MANAGER,
  ROLES.TEAM_LEAD,
  ROLES.TEAM_MEMBER,
];

// Employee account lifecycle
export const EMPLOYEE_STATUS = {
  PENDING: "pending",
  ACTIVE: "active",
  SUSPENDED: "suspended",
  REJECTED: "rejected",
  REMOVED: "removed",
};

export const EMPLOYEE_STATUSES = Object.values(EMPLOYEE_STATUS);

// Project lifecycle
export const PROJECT_STATUS = {
  ACTIVE: "active",
  ON_HOLD: "on_hold",
  COMPLETED: "completed",
  ARCHIVED: "archived",
};

export const PROJECT_STATUSES = Object.values(PROJECT_STATUS);

// Task lifecycle
export const TASK_STATUS = {
  PENDING: "pending",
  IN_PROGRESS: "in_progress",
  BLOCKED: "blocked",
  PENDING_APPROVAL: "pending_approval",
  COMPLETED: "completed",
  REJECTED: "rejected",
  RETURNED: "returned",
  CANCELLED: "cancelled",
};

export const TASK_STATUSES = Object.values(TASK_STATUS);

/**
 * Which gate a task sitting in `pending_approval` is waiting on. Both stages
 * share the one status, so this is what tells them apart: "creation" is a
 * proposal that has not started yet, "completion" is finished work submitted
 * for sign-off. Null once no review is outstanding.
 */
export const APPROVAL_STAGE = {
  CREATION: "creation",
  COMPLETION: "completion",
};

export const APPROVAL_STAGES = Object.values(APPROVAL_STAGE);

export const TASK_PRIORITY = {
  LOW: "low",
  MEDIUM: "medium",
  HIGH: "high",
  URGENT: "urgent",
};

export const TASK_PRIORITIES = Object.values(TASK_PRIORITY);

// An employee's effective standing on a single project. Derived from the
// project's leadership arrays and the employee's organization-wide role — see
// `projectRoleFor` in services/access.service.js.
export const PROJECT_ROLE = {
  MANAGER: "manager",
  TEAM_LEAD: "team_lead",
  MEMBER: "member",
};

// Who is allowed to approve a submitted task on a project
export const APPROVER_ROLE = {
  MANAGER: "manager",
  TEAM_LEAD: "team_lead",
  ADMIN: "admin",
};

export const APPROVER_ROLES = Object.values(APPROVER_ROLE);

// Notification categories
export const NOTIFICATION_TYPE = {
  EMPLOYEE_REGISTERED: "employee_registered",
  EMPLOYEE_APPROVED: "employee_approved",
  EMPLOYEE_REJECTED: "employee_rejected",
  ROLE_CHANGED: "role_changed",
  ADDED_TO_PROJECT: "added_to_project",
  REMOVED_FROM_PROJECT: "removed_from_project",
  TASK_ASSIGNED: "task_assigned",
  TASK_CREATION_REQUESTED: "task_creation_requested",
  TASK_SUBMITTED: "task_submitted",
  TASK_APPROVED: "task_approved",
  TASK_REJECTED: "task_rejected",
  TASK_RETURNED: "task_returned",
  TASK_COMMENT: "task_comment",
  MENTION: "mention",
  DEADLINE_APPROACHING: "deadline_approaching",
  TASK_OVERDUE: "task_overdue",
  PROJECT_COMPLETED: "project_completed",
  REPORT_GENERATED: "report_generated",
};

export const NOTIFICATION_TYPES = Object.values(NOTIFICATION_TYPE);

// Activity log actions
export const ACTIVITY_ACTION = {
  EMPLOYEE_REGISTERED: "employee.registered",
  EMPLOYEE_APPROVED: "employee.approved",
  EMPLOYEE_REJECTED: "employee.rejected",
  EMPLOYEE_SUSPENDED: "employee.suspended",
  EMPLOYEE_ACTIVATED: "employee.activated",
  EMPLOYEE_REMOVED: "employee.removed",
  ROLE_CHANGED: "employee.role_changed",
  PROJECT_CREATED: "project.created",
  PROJECT_UPDATED: "project.updated",
  PROJECT_DELETED: "project.deleted",
  PROJECT_ARCHIVED: "project.archived",
  PROJECT_MEMBERS_ADDED: "project.members_added",
  PROJECT_MEMBERS_REMOVED: "project.members_removed",
  PROJECT_COMPLETED: "project.completed",
  TASK_CREATION_REQUESTED: "task.creation_requested",
  TASK_CREATED: "task.created",
  TASK_UPDATED: "task.updated",
  TASK_DELETED: "task.deleted",
  TASK_STATUS_CHANGED: "task.status_changed",
  TASK_REASSIGNED: "task.reassigned",
  TASK_SUBMITTED: "task.submitted",
  TASK_APPROVED: "task.approved",
  TASK_REJECTED: "task.rejected",
  TASK_RETURNED: "task.returned",
  TASK_COMMENTED: "task.commented",
  TASK_ATTACHMENT_ADDED: "task.attachment_added",
  SETTINGS_CHANGED: "organization.settings_changed",
  ORGANIZATION_UPDATED: "organization.updated",
  REPORT_GENERATED: "report.generated",
};

// File upload limits
export const UPLOAD_LIMITS = {
  LOGO_MAX_BYTES: 2 * 1024 * 1024, // 2 MB
  AVATAR_MAX_BYTES: 2 * 1024 * 1024, // 2 MB
  ATTACHMENT_MAX_BYTES: 10 * 1024 * 1024, // 10 MB
  DOCUMENT_MAX_BYTES: 10 * 1024 * 1024, // 10 MB
};

export const ALLOWED_IMAGE_MIME = [
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "image/gif",
];

export const ALLOWED_DOCUMENT_MIME = [
  ...ALLOWED_IMAGE_MIME,
  "application/pdf",
  "text/plain",
  "text/csv",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/zip",
];

// Pagination defaults
export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;
