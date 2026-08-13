# Taskly Backend — API Reference

Base URL: `http://localhost:4000`
API prefix: `/api/v1`

Two client surfaces share one backend:

| Client | Prefix | Audience |
|---|---|---|
| Taskly Admin (Next.js) | `/api/v1/admin` | Organization administrators |
| Taskly Mobile (React Native) | `/api/v1/employee` | Employees |

---

## Table of Contents

1. [Conventions](#1-conventions)
2. [Enums](#2-enums)
3. [System](#3-system)
4. [Admin — Authentication](#4-admin--authentication)
5. [Admin — Organization & Settings](#5-admin--organization--settings)
6. [Admin — Employee Approval](#6-admin--employee-approval)
7. [Admin — Employee Management](#7-admin--employee-management)
8. [Admin — Project Management](#8-admin--project-management)
9. [Admin — Task Management](#9-admin--task-management)
10. [Admin — Task Approval Center](#10-admin--task-approval-center)
11. [Admin — Comments](#11-admin--comments)
12. [Admin — Analytics](#12-admin--analytics)
13. [Admin — Reports](#13-admin--reports)
14. [Admin — Notifications](#14-admin--notifications)
15. [Admin — Activity Logs](#15-admin--activity-logs)
16. [Employee — Authentication](#16-employee--authentication)
17. [Employee — Profile](#17-employee--profile)
18. [Employee — Dashboard](#18-employee--dashboard)
19. [Employee — Projects](#19-employee--projects)
20. [Employee — Tasks](#20-employee--tasks)
21. [Employee — Task Assignment & Approval](#21-employee--task-assignment--approval)
22. [Employee — Attachments](#22-employee--attachments)
23. [Employee — Comments & Mentions](#23-employee--comments--mentions)
24. [Employee — Notifications](#24-employee--notifications)
25. [Endpoint Index](#25-endpoint-index)

---

## 1. Conventions

### Response envelope

Every JSON response uses the same shape.

**Success**
```json
{
  "success": true,
  "message": "Tasks retrieved successfully",
  "data": { "...": "endpoint-specific payload" }
}
```

**Success with pagination** — `pagination` sits at the top level, beside `data`.
```json
{
  "success": true,
  "message": "Tasks retrieved successfully",
  "data": { "tasks": [] },
  "pagination": {
    "total": 137,
    "currentPage": 1,
    "limit": 20,
    "totalPages": 7,
    "hasNextPage": true,
    "hasPrevPage": false
  }
}
```

**Error**
```json
{
  "success": false,
  "message": "Password must be at least 8 characters long.",
  "errors": ["optional array of field-level messages"]
}
```

### Authentication

Send the access token as a bearer header:

```
Authorization: Bearer <accessToken>
```

- Access token lifetime: `JWT_EXPIRES_IN` (default `7d`)
- Refresh token lifetime: `REFRESH_TOKEN_EXPIRES_IN` (default `30d`)
- Refresh tokens **rotate**: every call to `/auth/refresh-token` returns a new refresh token and invalidates the old one.
- `logout`, `change-password` and `reset-password` clear the stored refresh token, ending all sessions.

### HTTP methods

| Method | Used for |
|---|---|
| `GET` | Reads |
| `POST` | Creates, and actions with side effects (approve, reject, start, complete, upload) |
| `PUT` | All updates |
| `DELETE` | Removals |

`PUT` accepts **partial payloads** — send only the fields you want to change and everything you omit is left untouched. Nested settings objects are deep-merged, so `{"passwordPolicy": {"minLength": 8}}` changes only `minLength`. To clear a nullable field, send it explicitly as `null`.

### Status codes

| Code | Meaning |
|---|---|
| 200 | OK |
| 201 | Created |
| 400 | Validation error / illegal state transition |
| 401 | Missing, invalid or expired token; bad credentials |
| 403 | Authenticated but not permitted (wrong role, pending approval, not a project member) |
| 404 | Not found, or outside your organization |
| 409 | Conflict (duplicate email, already approved, project still has tasks) |
| 413 | Uploaded file too large |
| 429 | Rate limited |
| 500 | Server error |

### Rate limits

| Scope | Window | Max |
|---|---|---|
| Global (all routes) | 15 min | 1000 |
| `/auth/login`, `/auth/register` | 15 min | 20 (successful requests not counted) |
| `/auth/forgot-password`, `/auth/reset-password` | 60 min | 5 |
| `/auth/verify-reset-otp` | 15 min | 15 (successful attempts not counted) |
| `/admin/reports/:type` | 10 min | 30 |

### Pagination & sorting

Applies to every list endpoint.

| Query param | Default | Notes |
|---|---|---|
| `page` | `1` | 1-indexed |
| `limit` | `20` | Max `100` |
| `sortBy` | varies | Only whitelisted fields per endpoint; anything else is ignored |
| `sortOrder` | `desc` | `asc` or `desc` |

### Organization isolation

Every authenticated request is scoped to the caller's `organizationId`. Records from other organizations return **404**, never 403 — the API does not confirm that they exist.

### File uploads

`multipart/form-data`. Uploaded files are served from `/uploads/...`.

| Purpose | Field | Max size | Max files | Accepted |
|---|---|---|---|---|
| Organization logo | `logo` | 2 MB | 1 | png, jpeg, webp, gif |
| Profile picture | `avatar` | 2 MB | 1 | png, jpeg, webp, gif |
| Task attachments | `files` | 10 MB each | 5 | images, pdf, txt, csv, doc(x), xls(x), zip |
| Project documents | `files` | 10 MB each | 10 | images, pdf, txt, csv, doc(x), xls(x), zip |

File record shape:
```json
{
  "_id": "665f...",
  "fileName": "1717430000000-a1b2c3d4e5f6.png",
  "originalName": "spec.png",
  "url": "/uploads/attachments/1717430000000-a1b2c3d4e5f6.png",
  "mimeType": "image/png",
  "size": 48213,
  "uploadedBy": "665f...",
  "uploadedByModel": "Employee",
  "uploadedAt": "2026-08-07T09:12:00.000Z"
}
```

---

## 2. Enums

| Enum | Values |
|---|---|
| **Employee role** | `manager`, `team_lead`, `team_member` (admins carry `admin`) |
| **Employee status** | `pending`, `active`, `suspended`, `rejected`, `removed` |
| **Project status** | `active`, `on_hold`, `completed`, `archived` |
| **Task status** | `pending`, `in_progress`, `blocked`, `pending_approval`, `completed`, `rejected`, `returned`, `cancelled` |
| **Priority** | `low`, `medium`, `high`, `urgent` |
| **Approver role** | `manager`, `team_lead`, `admin` |
| **Organization size** | `Small-Team`, `Medium-Team`, `Large-Team`, `Enterprise` |
| **Working day** | `monday` … `sunday` |
| **Report type** | `projects`, `employees`, `teams`, `tasks` |
| **Report format** | `json`, `csv`, `excel`, `pdf` |

**Notification types**
`employee_registered`, `employee_approved`, `employee_rejected`, `role_changed`, `added_to_project`, `removed_from_project`, `task_assigned`, `task_submitted`, `task_approved`, `task_rejected`, `task_returned`, `task_comment`, `mention`, `deadline_approaching`, `task_overdue`, `project_completed`, `report_generated`

**Activity log actions**
`employee.registered`, `employee.approved`, `employee.rejected`, `employee.suspended`, `employee.activated`, `employee.removed`, `employee.role_changed`, `project.created`, `project.updated`, `project.deleted`, `project.archived`, `project.members_added`, `project.members_removed`, `project.completed`, `task.created`, `task.updated`, `task.deleted`, `task.status_changed`, `task.reassigned`, `task.submitted`, `task.approved`, `task.rejected`, `task.returned`, `task.commented`, `task.attachment_added`, `organization.settings_changed`, `organization.updated`, `report.generated`

### Common objects

**Admin user**
```json
{
  "id": "665f1a...",
  "name": "Rohan Sarkar",
  "email": "rohan@acme.com",
  "userType": "admin",
  "role": "admin",
  "phoneNumber": "+91...",
  "avatar": null,
  "designation": null,
  "organizationId": "665f19...",
  "organizationName": "Acme Corp",
  "uniqueOrganizationId": "ACME-482913",
  "lastLoginAt": "2026-08-07T09:00:00.000Z",
  "createdAt": "2026-07-01T10:00:00.000Z"
}
```

**Employee user** — same as above plus `status`, `department`, `approvedAt`; `userType` is `"employee"` and `role` is one of the employee roles.

**Task**
```json
{
  "_id": "665f2b...",
  "title": "Build login screen",
  "description": "Email + password with validation",
  "organizationId": "665f19...",
  "projectId": { "_id": "665f20...", "name": "Mobile App", "code": "MOB" },
  "status": "in_progress",
  "priority": "high",
  "assignee": { "_id": "665f1c...", "name": "Aisha Khan", "email": "aisha@acme.com", "role": "team_member", "avatar": null },
  "assignmentAcceptedAt": "2026-08-05T11:00:00.000Z",
  "createdBy": "665f1a...",
  "createdByModel": "Admin",
  "dueDate": "2026-08-15T00:00:00.000Z",
  "startedAt": "2026-08-05T11:05:00.000Z",
  "completedAt": null,
  "estimatedHours": 8,
  "actualHours": null,
  "requiresApproval": true,
  "submittedAt": null,
  "approvers": ["665f1d..."],
  "reviewedBy": null,
  "reviewedAt": null,
  "reviewComments": null,
  "attachments": [],
  "tags": ["auth"],
  "commentCount": 3,
  "isDeleted": false,
  "isOverdue": false,
  "createdAt": "2026-08-01T09:00:00.000Z",
  "updatedAt": "2026-08-05T11:05:00.000Z"
}
```
> `timeline` is excluded from list responses; fetch it from the task detail or timeline endpoint.

**Timeline entry**
```json
{
  "_id": "665f2c...",
  "action": "status_changed",
  "message": "Status changed from pending to in_progress by Aisha Khan",
  "actorId": "665f1c...",
  "actorModel": "Employee",
  "actorName": "Aisha Khan",
  "meta": { "from": "pending", "to": "in_progress" },
  "createdAt": "2026-08-05T11:05:00.000Z"
}
```

---

## 3. System

### `GET /health`
No auth.

**Response 200**
```json
{ "success": true, "message": "Taskly backend is running", "timestamp": "2026-08-07T09:00:00.000Z", "uptime": 1284.7 }
```

### `GET /api/v1`
No auth. Lists the client prefixes.

**Response 200**
```json
{ "success": true, "message": "Taskly API v1", "clients": { "admin": "/api/v1/admin", "employee": "/api/v1/employee" } }
```

---

## 4. Admin — Authentication

Prefix: `/api/v1/admin`

### `POST /auth/register` 🔓
Creates the organization **and** its first admin, then logs the admin in. The organization ID is generated as `<FIRSTWORD>-<6 digits>`.

**Request body**
```json
{
  "organizationName": "Acme Corp",
  "name": "Rohan Sarkar",
  "email": "rohan@acme.com",
  "password": "secret123",
  "phoneNumber": "+919876543210",
  "organizationSize": "Small-Team",
  "industry": "Software",
  "timezone": "Asia/Kolkata"
}
```
Required: `organizationName`, `name`, `email`, `password`. Others optional.

**Response 201**
```json
{
  "success": true,
  "message": "Admin registered successfully",
  "data": {
    "user": { "...": "Admin user object" },
    "organization": {
      "id": "665f19...",
      "name": "Acme Corp",
      "uniqueOrganizationId": "ACME-482913",
      "organizationSize": "Small-Team"
    },
    "accessToken": "eyJhbGciOi...",
    "refreshToken": "eyJhbGciOi..."
  }
}
```
**Errors** — `400` missing fields / weak password · `409` email already registered

---

### `POST /auth/login` 🔓

**Request body**
```json
{ "email": "rohan@acme.com", "password": "secret123" }
```

**Response 200**
```json
{
  "success": true,
  "message": "Admin logged in successfully",
  "data": {
    "user": { "...": "Admin user object" },
    "accessToken": "eyJ...",
    "refreshToken": "eyJ..."
  }
}
```
**Errors** — `401` invalid email or password (same message for both, by design) · `403` organization deactivated

---

### `POST /auth/refresh-token` 🔓
Accepts the refresh token either as `Authorization: Bearer <refreshToken>` or in the body.

**Request body** (optional if the header is used)
```json
{ "refreshToken": "eyJ..." }
```

**Response 200**
```json
{
  "success": true,
  "message": "Access token refreshed successfully",
  "data": { "user": {}, "accessToken": "eyJ...", "refreshToken": "eyJ...(new)" }
}
```
**Errors** — `400` no token · `401` invalid, expired, or already rotated

---

### Password reset — a three-step OTP flow

`forgot-password` → `verify-reset-otp` → `reset-password`. The six-digit code proves the user owns the mailbox; it is **not** accepted by `reset-password` itself. Verifying the code trades it for a single-use token, and only that token can set a new password.

| Secret | Lifetime | Single-use | Notes |
|---|---|---|---|
| OTP (6 digits) | 10 min | yes | 5 wrong guesses destroys it |
| Reset token (64 hex) | 15 min | yes | issued only by `verify-reset-otp` |

Both are stored as sha256 hashes, so a database leak yields nothing replayable. Requesting a new OTP invalidates any token an earlier verification handed out.

---

### `POST /auth/forgot-password` 🔓
Emails the code to the account holder. Always returns 200 so the endpoint cannot be used to discover registered emails, and the response does not wait on SMTP — a slow mail server would otherwise make real addresses answer measurably slower than made-up ones, leaking exactly what the generic response withholds. Delivery failures are logged, never surfaced to the caller.

Delivery goes over SMTP, configured by `SMTP_HOST`/`SMTP_USER`/`SMTP_PASS`. With those unset nothing is sent and the drop is logged. Outside production the code is also echoed in the response body for testing.

**Request body**
```json
{ "email": "rohan@acme.com" }
```

**Response 200**
```json
{
  "success": true,
  "message": "If an account exists for that email, a verification code has been sent.",
  "data": { "otp": "418302 (dev only)", "expiresAt": "2026-08-07T09:10:00.000Z" }
}
```

---

### `POST /auth/verify-reset-otp` 🔓
Exchanges a correct code for the reset token. The code is consumed on success, and also once the attempt budget is spent — after 5 wrong guesses the user must request a new one. Every failure answers identically so the endpoint cannot confirm which emails are registered.

**Request body**
```json
{ "email": "rohan@acme.com", "otp": "418302" }
```

**Response 200**
```json
{
  "success": true,
  "message": "Verification code accepted",
  "data": { "resetToken": "a1b2c3...", "expiresAt": "2026-08-07T09:15:00.000Z" }
}
```
**Errors** — `400` `"The verification code is invalid or has expired"` (wrong code, expired code, unknown email) · `400` `"Too many incorrect attempts. Please request a new verification code."` · `429` more than 15 attempts from one IP in 15 minutes

---

### `POST /auth/reset-password` 🔓
Takes the token from `verify-reset-otp` — never the OTP. Single-use, valid 15 minutes. All sessions are terminated.

**Request body**
```json
{ "token": "a1b2c3...", "newPassword": "newSecret123" }
```

**Response 200**
```json
{ "success": true, "message": "Password reset successfully. Please log in.", "data": null }
```
**Errors** — `400` invalid/expired token, or password fails the organization policy

---

### `GET /auth/me` 🔒

**Response 200**
```json
{ "success": true, "message": "Admin details retrieved successfully", "data": { "user": {} } }
```

---

### `PUT /auth/me` 🔒

**Request body** — all optional
```json
{ "name": "Rohan S.", "phoneNumber": "+919876543210", "designation": "Founder", "avatar": "/uploads/avatars/x.png" }
```

**Response 200** — `{ "data": { "user": {} } }`

---

### `POST /auth/logout` 🔒
Clears the stored refresh token.

**Request body** — none

**Response 200**
```json
{ "success": true, "message": "Admin logged out successfully", "data": null }
```

---

### `POST /auth/change-password` 🔒
Validated against the organization's password policy. All sessions are terminated.

**Request body**
```json
{ "currentPassword": "secret123", "newPassword": "newSecret456" }
```

**Response 200**
```json
{ "success": true, "message": "Password changed successfully. Please log in again.", "data": null }
```
**Errors** — `400` wrong current password, unchanged password, or policy violation

---

## 5. Admin — Organization & Settings

### `GET /organization` 🔒

**Response 200**
```json
{
  "success": true,
  "message": "Organization retrieved successfully",
  "data": {
    "organization": {
      "_id": "665f19...",
      "name": "Acme Corp",
      "uniqueOrganizationId": "ACME-482913",
      "organizationSize": "Small-Team",
      "adminId": "665f1a...",
      "logo": "/uploads/logos/x.png",
      "industry": "Software",
      "website": "https://acme.com",
      "contactEmail": "hello@acme.com",
      "contactPhone": "+91...",
      "address": "Kolkata, India",
      "description": null,
      "timezone": "Asia/Kolkata",
      "workingDays": ["monday","tuesday","wednesday","thursday","friday"],
      "workingHours": { "start": "09:00", "end": "18:00" },
      "workflowSettings": {
        "requireTaskApproval": true,
        "defaultApproverRole": "manager",
        "defaultTaskPriority": "medium",
        "allowEmployeeTaskCreation": true,
        "allowEmployeeTaskDeletion": false,
        "autoApproveEmployeeRegistration": false
      },
      "securitySettings": {
        "passwordPolicy": {
          "minLength": 6,
          "requireUppercase": false,
          "requireLowercase": false,
          "requireNumber": false,
          "requireSpecialChar": false
        },
        "sessionTimeoutMinutes": 10080,
        "enforceSingleSession": false
      },
      "notificationSettings": {
        "employeeRegistration": true,
        "taskApprovalRequests": true,
        "projectDeadlineReminders": true,
        "overdueTasks": true,
        "projectCompletion": true,
        "reportGeneration": true,
        "emailNotifications": false,
        "pushNotifications": true
      },
      "employeeCount": 12,
      "isActive": true,
      "createdAt": "2026-07-01T10:00:00.000Z",
      "updatedAt": "2026-08-07T09:00:00.000Z"
    }
  }
}
```

---

### `PUT /organization` 🔒

**Request body** — any subset
```json
{
  "name": "Acme Corporation",
  "organizationSize": "Medium-Team",
  "industry": "SaaS",
  "website": "https://acme.com",
  "contactEmail": "hello@acme.com",
  "contactPhone": "+919876543210",
  "address": "Kolkata, India",
  "description": "We build things.",
  "timezone": "Asia/Kolkata",
  "workingDays": ["monday","tuesday","wednesday","thursday","friday"],
  "workingHours": { "start": "10:00", "end": "19:00" }
}
```

**Response 200** — `{ "data": { "organization": {} } }`
**Errors** — `400` no updatable field supplied

---

### `POST /organization/logo` 🔒
`multipart/form-data`, field `logo`.

**Response 200**
```json
{
  "success": true,
  "message": "Logo uploaded successfully",
  "data": { "logo": "/uploads/logos/1717...png", "file": { "...": "file record" } }
}
```
**Errors** — `400` no file / unsupported type · `413` over 2 MB

---

### `GET /organization/settings` 🔒

**Response 200**
```json
{
  "success": true,
  "message": "Settings retrieved successfully",
  "data": {
    "settings": {
      "workflow": {},
      "security": {},
      "notifications": {},
      "workingDays": [],
      "workingHours": {},
      "timezone": "Asia/Kolkata"
    }
  }
}
```

---

### `PUT /organization/settings/workflow` 🔒
Deep-merged — send only the keys you want to change.

**Request body**
```json
{
  "requireTaskApproval": true,
  "defaultApproverRole": "team_lead",
  "defaultTaskPriority": "high",
  "allowEmployeeTaskCreation": true,
  "allowEmployeeTaskDeletion": false,
  "autoApproveEmployeeRegistration": false
}
```

**Response 200** — `{ "data": { "workflow": {} } }`

---

### `PUT /organization/settings/security` 🔒

**Request body**
```json
{
  "passwordPolicy": {
    "minLength": 8,
    "requireUppercase": true,
    "requireNumber": true,
    "requireSpecialChar": false
  },
  "sessionTimeoutMinutes": 1440,
  "enforceSingleSession": false
}
```

**Response 200** — `{ "data": { "security": {} } }`

---

### `PUT /organization/settings/notifications` 🔒

**Request body**
```json
{
  "employeeRegistration": true,
  "taskApprovalRequests": true,
  "projectDeadlineReminders": true,
  "overdueTasks": true,
  "projectCompletion": true,
  "reportGeneration": false,
  "emailNotifications": false,
  "pushNotifications": true
}
```

**Response 200** — `{ "data": { "notifications": {} } }`

---

### `PUT /organization/settings/schedule` 🔒

**Request body**
```json
{
  "workingDays": ["monday","tuesday","wednesday","thursday","friday","saturday"],
  "workingHours": { "start": "09:30", "end": "18:30" },
  "timezone": "Asia/Kolkata"
}
```

**Response 200**
```json
{
  "success": true,
  "message": "Schedule settings updated successfully",
  "data": { "workingDays": [], "workingHours": {}, "timezone": "Asia/Kolkata" }
}
```

---

## 6. Admin — Employee Approval

### `GET /employees/pending` 🔒
Registrations awaiting a decision. Supports `page`, `limit`.

**Response 200**
```json
{
  "success": true,
  "message": "Pending employee registrations retrieved successfully",
  "data": { "employees": [ { "...": "Employee user object, status: pending" } ] },
  "pagination": {}
}
```

---

### `POST /employees/:id/approve` 🔒
Activates the account, optionally assigning a role, and notifies the employee. Increments `employeeCount`.

**Request body** — optional
```json
{ "role": "team_lead" }
```
`role` ∈ `manager` | `team_lead` | `team_member`. Defaults to the employee's current role (`team_member`).

**Response 200**
```json
{ "success": true, "message": "Employee approved successfully", "data": { "employee": {} } }
```
**Errors** — `400` not in `pending` state / invalid role · `409` already approved · `404` not found

---

### `POST /employees/:id/reject` 🔒
Sets status to `rejected`, revokes any session, notifies the employee.

**Request body** — optional
```json
{ "reason": "Email domain not recognised" }
```

**Response 200**
```json
{ "success": true, "message": "Employee registration rejected", "data": { "employee": {} } }
```
**Errors** — `400` not in `pending` state

---

## 7. Admin — Employee Management

### `GET /employees` 🔒

**Query params**

| Param | Notes |
|---|---|
| `search` | Matches name, email, designation (case-insensitive) |
| `status` | `pending` \| `active` \| `suspended` \| `rejected` \| `removed` |
| `role` | `manager` \| `team_lead` \| `team_member` |
| `department` | Exact match |
| `page`, `limit` | |
| `sortBy` | `name`, `createdAt`, `role`, `status`, `lastLoginAt` |
| `sortOrder` | `asc` \| `desc` |

**Response 200**
```json
{
  "success": true,
  "message": "Employees retrieved successfully",
  "data": { "employees": [] },
  "pagination": {}
}
```

---

### `GET /employees/:id` 🔒

**Response 200**
```json
{
  "success": true,
  "message": "Employee retrieved successfully",
  "data": {
    "employee": {},
    "summary": {
      "projectCount": 3,
      "totalTasks": 24,
      "tasksByStatus": { "pending": 4, "in_progress": 2, "completed": 18 }
    }
  }
}
```

---

### `PUT /employees/:id/role` 🔒

**Request body**
```json
{ "role": "manager" }
```

**Response 200** — `{ "data": { "employee": {} } }`
**Errors** — `400` missing/invalid role, or employee already has it

---

### `PUT /employees/:id/suspend` 🔒
Only `active` employees. Revokes their session immediately.

**Request body** — optional
```json
{ "reason": "Extended leave" }
```

**Response 200** — `{ "data": { "employee": {} } }`
**Errors** — `400` employee is not active

---

### `PUT /employees/:id/activate` 🔒
Reverses a suspension.

**Request body** — none

**Response 200** — `{ "data": { "employee": {} } }`
**Errors** — `400` already active, or still `pending` (use `/approve` instead)

---

### `DELETE /employees/:id` 🔒
Soft removal. The record is retained so historical tasks and comments still resolve, but the employee is:
- set to status `removed` and logged out,
- pulled from every project's `members` / `managers` / `teamLeads` / approvers,
- unassigned from all non-completed, non-cancelled tasks,
- deducted from `employeeCount`.

**Request body** — none

**Response 200**
```json
{ "success": true, "message": "Employee removed successfully", "data": null }
```
**Errors** — `400` already removed

---

### `GET /employees/:id/stats` 🔒

**Response 200**
```json
{
  "success": true,
  "message": "Employee statistics retrieved successfully",
  "data": {
    "employee": { "id": "665f1c...", "name": "Aisha Khan", "role": "team_member", "status": "active" },
    "stats": {
      "totalTasks": 24,
      "tasksByStatus": { "pending": 4, "in_progress": 2, "completed": 18 },
      "completedTasks": 18,
      "overdueTasks": 1,
      "completionRate": 75.0,
      "averageCompletionHours": 19.4,
      "activeWorkload": 6
    }
  }
}
```

---

### `GET /employees/:id/projects` 🔒
`projectRole` is the employee's role **within that project**.

**Response 200**
```json
{
  "success": true,
  "message": "Employee projects retrieved successfully",
  "data": {
    "projects": [
      {
        "_id": "665f20...",
        "name": "Mobile App",
        "code": "MOB",
        "status": "active",
        "priority": "high",
        "startDate": "2026-07-01T00:00:00.000Z",
        "endDate": "2026-09-30T00:00:00.000Z",
        "managers": ["665f1d..."],
        "teamLeads": [],
        "projectRole": "member"
      }
    ]
  }
}
```

---

### `GET /employees/:id/tasks` 🔒
Query: `status`, `page`, `limit`.

**Response 200** — `{ "data": { "tasks": [] }, "pagination": {} }`

---

## 8. Admin — Project Management

### `POST /projects` 🔒
`managers` and `teamLeads` are automatically merged into `members`. Every listed employee must be `active` and in your organization.

**Request body**
```json
{
  "name": "Mobile App",
  "description": "React Native client",
  "code": "MOB",
  "priority": "high",
  "startDate": "2026-07-01",
  "endDate": "2026-09-30",
  "members": ["665f1c..."],
  "managers": ["665f1d..."],
  "teamLeads": ["665f1e..."],
  "tags": ["mobile", "q3"],
  "workflow": {
    "requireTaskApproval": true,
    "approverRole": "team_lead",
    "approvers": [],
    "defaultPriority": "medium",
    "allowMemberTaskCreation": true,
    "allowMemberTaskDeletion": false,
    "autoCompleteOnAllTasksDone": false
  }
}
```
Required: `name`. All other fields optional. In `workflow`, `null` means *inherit the organization default*.

**Response 201**
```json
{
  "success": true,
  "message": "Project created successfully",
  "data": { "project": { "...": "project with members/managers/teamLeads populated" } }
}
```
**Errors** — `400` missing name, invalid date range, or a listed employee is not active in your organization

---

### `GET /projects` 🔒

**Query params** — `search`, `status`, `priority`, `memberId`, `page`, `limit`, `sortBy` (`name`, `createdAt`, `endDate`, `priority`, `status`), `sortOrder`

**Response 200**
```json
{
  "success": true,
  "message": "Projects retrieved successfully",
  "data": {
    "projects": [
      {
        "_id": "665f20...",
        "name": "Mobile App",
        "status": "active",
        "priority": "high",
        "managers": [ { "_id": "665f1d...", "name": "Dev Roy", "role": "manager" } ],
        "teamLeads": [],
        "memberCount": 6,
        "taskStats": {
          "total": 42,
          "pending": 10,
          "in_progress": 5,
          "completed": 25,
          "pending_approval": 2,
          "completionPercentage": 59.52
        }
      }
    ]
  },
  "pagination": {}
}
```

---

### `GET /projects/:id` 🔒

**Response 200**
```json
{
  "success": true,
  "message": "Project retrieved successfully",
  "data": {
    "project": { "...": "full project, members/managers/teamLeads/workflow.approvers populated" },
    "taskStats": {
      "total": 42,
      "byStatus": { "pending": 10, "in_progress": 5, "completed": 25, "pending_approval": 2 },
      "completionPercentage": 59.52,
      "remaining": 17
    }
  }
}
```

---

### `PUT /projects/:id` 🔒
Setting `status: "completed"` stamps `completedAt` and notifies all members.

**Request body** — any subset
```json
{
  "name": "Mobile App v2",
  "description": "...",
  "code": "MOB2",
  "status": "on_hold",
  "priority": "urgent",
  "startDate": "2026-07-01",
  "endDate": "2026-10-31",
  "tags": ["mobile"]
}
```

**Response 200** — `{ "data": { "project": {} } }`
**Errors** — `400` invalid enum or `endDate` before `startDate`

---

### `PUT /projects/:id/archive` 🔒
**Request body** — none · **Response 200** — `{ "data": { "project": {} } }` · **Errors** — `400` already archived

### `PUT /projects/:id/unarchive` 🔒
Restores to `active`. **Errors** — `400` not archived

---

### `DELETE /projects/:id` 🔒
Hard-deletes the project. Refuses while tasks remain unless forced.

**Query params** — `force=true` to also soft-delete the project's tasks

**Response 200**
```json
{ "success": true, "message": "Project deleted successfully", "data": { "deletedTasks": 42 } }
```
**Errors** — `409` project still has tasks and `force` was not set

---

### `POST /projects/:id/members` 🔒

**Request body**
```json
{ "memberIds": ["665f1c...", "665f1f..."] }
```

**Response 200**
```json
{
  "success": true,
  "message": "Members added successfully",
  "data": { "added": ["665f1f..."], "members": [ { "...": "populated members" } ] }
}
```
**Errors** — `400` empty list, inactive employee, or all already members

---

### `DELETE /projects/:id/members` 🔒
Accepts `memberIds` in the body or as a comma-separated query param. Removed members are also stripped from managers/teamLeads/approvers, and their open tasks on this project are unassigned.

**Request body**
```json
{ "memberIds": ["665f1c..."] }
```

**Response 200**
```json
{ "success": true, "message": "Members removed successfully", "data": { "removed": ["665f1c..."] } }
```

---

### `PUT /projects/:id/managers` 🔒
### `PUT /projects/:id/team-leads` 🔒
Replaces the list by default; pass `"mode": "add"` to append. Assignees are auto-added to `members`.

**Request body**
```json
{ "managers": ["665f1d..."], "mode": "set" }
```
For team leads use the `teamLeads` key. `employeeIds` is accepted as an alias for both.

**Response 200**
```json
{ "success": true, "message": "managers assigned successfully", "data": { "managers": [] } }
```

---

### `PUT /projects/:id/workflow` 🔒
Any field set to `null` reverts to the organization default. Explicit `approvers` take precedence over `approverRole`.

**Request body** — any subset
```json
{
  "requireTaskApproval": true,
  "approverRole": "team_lead",
  "approvers": ["665f1e..."],
  "defaultPriority": "high",
  "allowMemberTaskCreation": true,
  "allowMemberTaskDeletion": false,
  "autoCompleteOnAllTasksDone": false
}
```

**Response 200** — `{ "data": { "workflow": {} } }`

---

### `POST /projects/:id/documents` 🔒
`multipart/form-data`, field `files` (up to 10).

**Response 201**
```json
{ "success": true, "message": "Documents uploaded successfully", "data": { "documents": [ {} ] } }
```

### `DELETE /projects/:id/documents/:documentId` 🔒
**Response 200** — `{ "message": "Document deleted successfully", "data": null }` · **Errors** — `404` document not found

---

## 9. Admin — Task Management

### `POST /tasks` 🔒
`requiresApproval` and the default priority are inherited from the project's effective workflow.

**Request body**
```json
{
  "title": "Build login screen",
  "description": "Email + password with validation",
  "projectId": "665f20...",
  "assignee": "665f1c...",
  "priority": "high",
  "dueDate": "2026-08-15",
  "estimatedHours": 8,
  "tags": ["auth"]
}
```
Required: `title`, `projectId`.

**Response 201** — `{ "data": { "task": {} } }`
**Errors** — `400` assignee is not an active member of that project · `404` project not found

---

### `GET /tasks` 🔒
Organization-wide search and filtering.

**Query params**

| Param | Notes |
|---|---|
| `search` | Matches title and description |
| `status` | Single value or comma-separated list |
| `priority` | Single value or comma-separated list |
| `projectId` | |
| `assignee` | An employee id, or `none` for unassigned |
| `unassigned` | `true` — same as `assignee=none` |
| `createdBy` | |
| `tag` | Exact tag match |
| `dueBefore`, `dueAfter` | ISO dates |
| `overdue` | `true` — past due and still open |
| `page`, `limit` | |
| `sortBy` | `createdAt`, `dueDate`, `priority`, `status`, `title`, `updatedAt` |
| `sortOrder` | `asc` \| `desc` |

**Response 200** — `{ "data": { "tasks": [] }, "pagination": {} }`

---

### `GET /tasks/:id` 🔒
Includes the full `timeline` and populated `approvers`.

**Response 200** — `{ "data": { "task": {} } }`

---

### `PUT /tasks/:id` 🔒

**Request body** — any subset
```json
{
  "title": "Build login + signup screen",
  "description": "...",
  "priority": "urgent",
  "dueDate": "2026-08-20",
  "estimatedHours": 12,
  "actualHours": 9,
  "tags": ["auth", "ui"],
  "status": "in_progress"
}
```
Admins may set `status` directly, bypassing the approval workflow.

**Response 200** — `{ "data": { "task": {} } }`
**Errors** — `400` no updatable field, invalid enum, or task already in that status

---

### `PUT /tasks/:id/priority` 🔒
**Request body** — `{ "priority": "urgent" }` · **Response 200** — `{ "data": { "task": {} } }`

### `PUT /tasks/:id/due-date` 🔒
Notifies the assignee. Pass `null` to clear.
**Request body** — `{ "dueDate": "2026-08-25" }` · **Response 200** — `{ "data": { "task": {} } }`

---

### `PUT /tasks/:id/reassign` 🔒
Resets `assignmentAcceptedAt` and notifies the new assignee. Pass `null` to unassign.

**Request body**
```json
{ "assignee": "665f1f..." }
```

**Response 200** — `{ "data": { "task": {} } }`
**Errors** — `400` assignee is not an active project member, or is already the assignee

---

### `DELETE /tasks/:id` 🔒
Soft delete — the task is hidden from all queries but history is preserved.

**Response 200** — `{ "message": "Task deleted successfully", "data": null }`

---

### `GET /tasks/:id/timeline` 🔒
Newest first.

**Response 200**
```json
{ "success": true, "message": "Task timeline retrieved successfully", "data": { "timeline": [ {} ] } }
```

---

## 10. Admin — Task Approval Center

### `GET /tasks/approvals/pending` 🔒
Tasks in `pending_approval`, oldest submission first.

**Query params** — `projectId`, `page`, `limit`

**Response 200** — `{ "data": { "tasks": [] }, "pagination": {} }`

---

### `POST /tasks/:id/approve` 🔒
→ status `completed`, stamps `completedAt`, notifies the assignee.

**Request body** — optional
```json
{ "comments": "Looks good, merged." }
```

**Response 200**
```json
{ "success": true, "message": "Task approved successfully", "data": { "task": {} } }
```

### `POST /tasks/:id/reject` 🔒
→ status `rejected`. **`comments` is required.**

**Request body**
```json
{ "comments": "Validation is missing on the email field." }
```

**Response 200** — `{ "message": "Task rejected successfully", "data": { "task": {} } }`

### `POST /tasks/:id/return` 🔒
→ status `returned`, so the employee can rework and resubmit. **`comments` is required.**

**Request body**
```json
{ "comments": "Please add unit tests before resubmitting." }
```

**Response 200** — `{ "message": "Task returned for modification successfully", "data": { "task": {} } }`

**Errors (all three)** — `400` task is not in `pending_approval`, or comments missing on reject/return

---

### `POST /tasks/:id/reassign-approvers` 🔒
Recomputes the approver list from the project's current workflow — useful after changing managers or team leads.

**Request body** — none

**Response 200**
```json
{
  "success": true,
  "message": "Task approvers refreshed successfully",
  "data": { "approvers": [ {} ], "requiresApproval": true }
}
```

---

## 11. Admin — Comments

Identical behaviour to the employee comment endpoints; admins may comment on any task in the organization and delete anyone's comment.

| Method | Path |
|---|---|
| `GET` | `/tasks/:id/comments` |
| `POST` | `/tasks/:id/comments` |
| `GET` | `/tasks/:id/mentionable` |
| `GET` | `/comments/:commentId/replies` |
| `PUT` | `/comments/:commentId` |
| `DELETE` | `/comments/:commentId` |

See [Employee — Comments & Mentions](#23-employee--comments--mentions) for bodies and responses.

---

## 12. Admin — Analytics

### `GET /analytics/overview` 🔒
One call for the whole dashboard header.

**Response 200**
```json
{
  "success": true,
  "message": "Analytics overview retrieved successfully",
  "data": {
    "employees": {
      "totalEmployees": 14,
      "activeEmployees": 12,
      "pendingEmployees": 2,
      "suspendedEmployees": 0,
      "rejectedEmployees": 0,
      "removedEmployees": 0,
      "managers": 2,
      "teamLeads": 3,
      "teamMembers": 7
    },
    "projects": {
      "totalProjects": 8,
      "activeProjects": 5,
      "onHoldProjects": 1,
      "completedProjects": 1,
      "archivedProjects": 1
    },
    "tasks": {
      "totalTasks": 210,
      "pending": 40,
      "inProgress": 22,
      "blocked": 3,
      "pendingApproval": 7,
      "completed": 130,
      "rejected": 4,
      "returned": 2,
      "cancelled": 2,
      "overdue": 11,
      "completionRate": 61.9,
      "byPriority": { "low": 30, "medium": 120, "high": 50, "urgent": 10 }
    }
  }
}
```

---

### `GET /analytics/organization` 🔒
Returns the `employees` block above as the whole `data` payload.

---

### `GET /analytics/projects` 🔒
Query: `limit` (default 50, max 100).

**Response 200**
```json
{
  "success": true,
  "message": "Project analytics retrieved successfully",
  "data": {
    "summary": { "totalProjects": 8, "activeProjects": 5, "onHoldProjects": 1, "completedProjects": 1, "archivedProjects": 1 },
    "projects": [
      {
        "projectId": "665f20...",
        "name": "Mobile App",
        "code": "MOB",
        "status": "active",
        "priority": "high",
        "memberCount": 6,
        "startDate": "2026-07-01T00:00:00.000Z",
        "endDate": "2026-09-30T00:00:00.000Z",
        "totalTasks": 42,
        "completedTasks": 25,
        "remainingTasks": 17,
        "blockedTasks": 1,
        "pendingApprovalTasks": 2,
        "overdueTasks": 3,
        "completionPercentage": 59.52,
        "estimatedCompletionDate": "2026-09-18T14:22:11.000Z"
      }
    ]
  }
}
```
> `estimatedCompletionDate` extrapolates from the observed completion rate; it is `null` until at least one task has completed.

---

### `GET /analytics/tasks` 🔒
Query: `projectId`, `days` (default 30, max 180).

**Response 200**
```json
{
  "success": true,
  "message": "Task analytics retrieved successfully",
  "data": {
    "summary": { "...": "same shape as overview.tasks" },
    "trend": [ { "date": "2026-07-09", "created": 4, "completed": 3 } ]
  }
}
```

---

### `GET /analytics/employees` 🔒
Query: `limit` (default 50, max 100).

**Response 200**
```json
{
  "success": true,
  "message": "Employee analytics retrieved successfully",
  "data": {
    "employees": [
      {
        "employeeId": "665f1c...",
        "name": "Aisha Khan",
        "email": "aisha@acme.com",
        "role": "team_member",
        "status": "active",
        "totalTasks": 24,
        "completedTasks": 18,
        "inProgressTasks": 2,
        "pendingTasks": 3,
        "pendingApprovalTasks": 1,
        "rejectedTasks": 0,
        "overdueTasks": 1,
        "assignedWorkload": 6,
        "completionRate": 75.0,
        "averageCompletionHours": 19.4,
        "productivityScore": 72.92
      }
    ]
  }
}
```
> `productivityScore` = completion rate minus half the overdue rate, floored at 0.

---

### `GET /analytics/teams` 🔒
Query: `projectId` (optional — omit for every project).

**Response 200**
```json
{
  "success": true,
  "message": "Team analytics retrieved successfully",
  "data": {
    "teams": [
      {
        "projectId": "665f20...",
        "projectName": "Mobile App",
        "totalTasks": 42,
        "completedTasks": 25,
        "openTasks": 15,
        "completionPercentage": 59.52,
        "members": [
          {
            "employeeId": "665f1c...",
            "name": "Aisha Khan",
            "role": "team_member",
            "totalTasks": 12,
            "completedTasks": 8,
            "openTasks": 4,
            "completionRate": 66.67,
            "workloadShare": 26.67
          }
        ]
      }
    ]
  }
}
```

---

### `GET /analytics/trends` 🔒
Query: `days` (default 30, max 180).

**Response 200**
```json
{
  "success": true,
  "message": "Task trends retrieved successfully",
  "data": { "days": 30, "trend": [ { "date": "2026-07-09", "created": 4, "completed": 3 } ] }
}
```

---

## 13. Admin — Reports

### `GET /reports` 🔒
Describes what can be generated.

**Response 200**
```json
{
  "success": true,
  "message": "Available reports retrieved successfully",
  "data": {
    "formats": ["json", "csv", "excel", "pdf"],
    "maxRows": 5000,
    "reports": [
      { "type": "projects", "title": "Project Report", "columns": ["Project", "Code", "..."], "filters": [] },
      { "type": "employees", "title": "Employee Report", "columns": [], "filters": [] },
      { "type": "teams", "title": "Team Report", "columns": [], "filters": ["projectId"] },
      { "type": "tasks", "title": "Task Report", "columns": [], "filters": ["status", "priority", "projectId", "assignee", "dueBefore", "dueAfter", "overdue", "search"] }
    ]
  }
}
```

---

### `GET /reports/:type` 🔒
`type` ∈ `projects` | `employees` | `teams` | `tasks`. Rate-limited to 30 per 10 minutes. Capped at 5000 rows.

**Query params**

| Param | Notes |
|---|---|
| `format` | `json` (default), `csv`, `excel`, `pdf` |
| *type-specific filters* | `teams` accepts `projectId`; `tasks` accepts the full `GET /tasks` filter set |

**Response 200 — `format=json`**
```json
{
  "success": true,
  "message": "Task Report generated successfully",
  "data": {
    "type": "tasks",
    "generatedAt": "2026-08-07T09:20:00.000Z",
    "columns": [ { "key": "title", "label": "Task" } ],
    "rowCount": 210,
    "truncated": false,
    "rows": [
      {
        "title": "Build login screen",
        "projectName": "Mobile App",
        "assigneeName": "Aisha Khan",
        "status": "completed",
        "priority": "high",
        "dueDate": "2026-08-15T00:00:00.000Z",
        "completedAt": "2026-08-12T16:30:00.000Z",
        "isOverdue": false,
        "createdAt": "2026-08-01T09:00:00.000Z"
      }
    ]
  }
}
```

**Response 200 — `format=csv` | `excel` | `pdf`**
A binary file download, not JSON:

```
Content-Type: text/csv; charset=utf-8
                | application/vnd.openxmlformats-officedocument.spreadsheetml.sheet
                | application/pdf
Content-Disposition: attachment; filename="taskly-tasks-2026-08-07.csv"
```

Generating a report also writes an activity log entry and sends the admin a `report_generated` notification.

**Errors** — `400` unknown type or format

---

## 14. Admin — Notifications

Same contract as the employee notification endpoints; scoped to the admin's own inbox.

| Method | Path | Notes |
|---|---|---|
| `GET` | `/notifications` | Query: `isRead`, `type`, `page`, `limit` |
| `GET` | `/notifications/unread-count` | |
| `PUT` | `/notifications/read-all` | |
| `PUT` | `/notifications/:id/read` | |
| `DELETE` | `/notifications/:id` | |
| `DELETE` | `/notifications/read` | Clears all already-read notifications |

See [Employee — Notifications](#24-employee--notifications) for bodies and responses.

---

## 15. Admin — Activity Logs

### `GET /activity-logs` 🔒

**Query params**

| Param | Notes |
|---|---|
| `action` | One action or a comma-separated list |
| `entityType` | `task` \| `project` \| `employee` \| `organization` \| `report` \| `comment` |
| `entityId` | |
| `actorId` | |
| `from`, `to` | ISO dates |
| `search` | Matches the description text |
| `page`, `limit` | |

**Response 200**
```json
{
  "success": true,
  "message": "Activity logs retrieved successfully",
  "data": {
    "logs": [
      {
        "_id": "665f30...",
        "organizationId": "665f19...",
        "action": "employee.approved",
        "description": "Aisha Khan was approved as team_member",
        "actorId": "665f1a...",
        "actorModel": "Admin",
        "actorName": "Rohan Sarkar",
        "entityType": "employee",
        "entityId": "665f1c...",
        "meta": { "role": "team_member" },
        "ipAddress": "203.0.113.9",
        "createdAt": "2026-08-05T10:00:00.000Z"
      }
    ]
  },
  "pagination": {}
}
```

---

### `GET /activity-logs/actions` 🔒
The filterable action vocabulary.

**Response 200** — `{ "data": { "actions": ["employee.registered", "..."] } }`

### `GET /activity-logs/recent` 🔒
Compact feed for the dashboard. Query: `limit` (default 20, max 100).

**Response 200** — `{ "data": { "logs": [] } }`

---

## 16. Employee — Authentication

Prefix: `/api/v1/employee`

### `POST /auth/register` 🔓
The employee supplies the organization's public ID. The account is created as **`role: team_member`, `status: pending`** and is locked out of every organization resource until an admin approves it. A token pair is still issued so the app can poll its approval state. All organization admins receive a notification.

If the organization has `autoApproveEmployeeRegistration` enabled, the account is created `active` instead.

**Request body**
```json
{
  "uniqueOrganizationId": "ACME-482913",
  "name": "Aisha Khan",
  "email": "aisha@acme.com",
  "password": "secret123",
  "phoneNumber": "+919876543210"
}
```
Required: `uniqueOrganizationId`, `name`, `email`, `password`.

**Response 201**
```json
{
  "success": true,
  "message": "Registration successful. Your account is pending admin approval.",
  "data": {
    "user": { "...": "Employee user object, status: pending" },
    "organization": { "id": "665f19...", "name": "Acme Corp", "uniqueOrganizationId": "ACME-482913" },
    "accessToken": "eyJ...",
    "refreshToken": "eyJ..."
  }
}
```
**Errors** — `400` missing fields / password policy · `403` organization inactive · `404` no organization for that ID · `409` email already registered

---

### `POST /auth/login` 🔓
Pending employees **can** log in — `approvalPending` tells the app to show the waiting screen.

**Request body**
```json
{ "email": "aisha@acme.com", "password": "secret123" }
```

**Response 200**
```json
{
  "success": true,
  "message": "Employee logged in successfully",
  "data": {
    "user": {},
    "approvalPending": false,
    "accessToken": "eyJ...",
    "refreshToken": "eyJ..."
  }
}
```
**Errors** — `401` invalid credentials · `403` rejected, suspended, removed, or organization deactivated

---

### `POST /auth/refresh-token` 🔓
Same contract as the admin equivalent. Rotates the refresh token.

**Request body** — `{ "refreshToken": "eyJ..." }` (or send it as a bearer header)

**Response 200** — `{ "data": { "user": {}, "accessToken": "...", "refreshToken": "...(new)" } }`
**Errors** — `401` invalid/rotated token · `403` account no longer active

---

### `POST /auth/forgot-password` 🔓
Same three-step OTP flow as the admin version (see [§4](#4-admin--authentication)), with one deliberate difference: an unregistered email is rejected with **404** instead of the admin endpoint's generic 200, so the client can tell the user to check the address they typed. This makes the endpoint able to confirm which emails are registered — the rate limit (5 per 60 min) is the only thing standing against enumeration.

**Response 200**
```json
{
  "success": true,
  "message": "A verification code has been sent to your email.",
  "data": { "otp": "418302 (dev only)", "expiresAt": "2026-08-07T09:10:00.000Z" }
}
```

**Errors** — `400` missing or malformed email · `404` no account found with this email address

---

### `POST /auth/verify-reset-otp` 🔓
### `POST /auth/reset-password` 🔓
Identical to the admin versions. See [§4](#4-admin--authentication).

---

### `GET /auth/initialize` 🔒
App bootstrap. Reachable while pending.

**Response 200**
```json
{
  "success": true,
  "message": "Employee initialized successfully",
  "data": {
    "user": {},
    "organization": {
      "_id": "665f19...",
      "name": "Acme Corp",
      "uniqueOrganizationId": "ACME-482913",
      "logo": "/uploads/logos/x.png",
      "timezone": "Asia/Kolkata",
      "workingDays": [],
      "workingHours": {},
      "workflowSettings": {}
    },
    "approvalPending": false
  }
}
```

---

### `POST /auth/logout` 🔒
**Request body** — none · **Response 200** — `{ "message": "Employee logged out successfully", "data": null }`

### `POST /auth/change-password` 🔒
**Request body** — `{ "currentPassword": "...", "newPassword": "..." }`
**Response 200** — `{ "message": "Password changed successfully. Please log in again.", "data": null }`

---

## 17. Employee — Profile

Reachable while the account is still pending (except `/organization`).

### `GET /profile` 🔒
**Response 200** — `{ "data": { "user": {} } }`

### `PUT /profile` 🔒
`role` and `status` are deliberately not editable here.

**Request body** — any subset
```json
{
  "name": "Aisha K.",
  "phoneNumber": "+919876543210",
  "designation": "Frontend Engineer",
  "department": "Engineering",
  "avatar": "/uploads/avatars/x.png"
}
```

**Response 200** — `{ "data": { "user": {} } }`

### `POST /profile/avatar` 🔒
`multipart/form-data`, field `avatar`.

**Response 200**
```json
{ "success": true, "message": "Profile picture updated successfully", "data": { "avatar": "/uploads/avatars/1717...png", "file": {} } }
```

### `GET /profile/role` 🔒
**Response 200** — `{ "data": { "role": "team_member", "status": "active" } }`

### `GET /organization` 🔒 ✅
Requires an approved account.

**Response 200**
```json
{
  "success": true,
  "message": "Organization retrieved successfully",
  "data": {
    "organization": {
      "_id": "665f19...",
      "name": "Acme Corp",
      "uniqueOrganizationId": "ACME-482913",
      "logo": null,
      "industry": "Software",
      "website": null,
      "timezone": "Asia/Kolkata",
      "workingDays": [],
      "workingHours": {},
      "employeeCount": 12,
      "workflowSettings": {}
    }
  }
}
```

---

## 18. Employee — Dashboard

All dashboard routes require an approved account (✅).

### `GET /dashboard` 🔒 ✅
Everything the mobile home screen needs in one round trip.

**Response 200**
```json
{
  "success": true,
  "message": "Dashboard retrieved successfully",
  "data": {
    "summary": {
      "assignedTasks": 24,
      "pendingTasks": 4,
      "inProgressTasks": 2,
      "blockedTasks": 0,
      "returnedTasks": 1,
      "completedTasks": 17,
      "rejectedTasks": 0,
      "overdueTasks": 1,
      "pendingApprovals": 2,
      "awaitingMyApproval": 0,
      "openTasks": 7,
      "projects": 3,
      "unreadNotifications": 5,
      "completionRate": 70.83
    },
    "todaysTasks": [
      {
        "_id": "665f2b...",
        "title": "Build login screen",
        "status": "in_progress",
        "priority": "high",
        "dueDate": "2026-08-07T00:00:00.000Z",
        "projectId": { "_id": "665f20...", "name": "Mobile App", "code": "MOB" }
      }
    ],
    "recentActivity": [
      {
        "taskId": "665f2b...",
        "taskTitle": "Build login screen",
        "action": "status_changed",
        "message": "Status changed from pending to in_progress by Aisha Khan",
        "actorName": "Aisha Khan",
        "createdAt": "2026-08-07T08:15:00.000Z"
      }
    ]
  }
}
```
> `pendingApprovals` = your own tasks awaiting review. `awaitingMyApproval` = tasks waiting on **you** as an approver.

---

### `GET /dashboard/upcoming` 🔒 ✅
Query: `days` (default 7, max 90).

**Response 200**
```json
{ "success": true, "message": "Upcoming tasks retrieved successfully", "data": { "days": 7, "tasks": [] } }
```

---

### `GET /dashboard/workload` 🔒 ✅
Your open work grouped by project.

**Response 200**
```json
{
  "success": true,
  "message": "Workload retrieved successfully",
  "data": {
    "workload": [
      { "projectId": "665f20...", "projectName": "Mobile App", "projectStatus": "active", "total": 12, "open": 4, "completed": 8 }
    ]
  }
}
```

---

## 19. Employee — Projects

Only projects you are a member of are visible. Requesting any other project returns **403**.

### `GET /projects` 🔒 ✅
Query: `search`, `status`, `page`, `limit`, `sortBy` (`name`, `createdAt`, `endDate`, `priority`), `sortOrder`.

**Response 200**
```json
{
  "success": true,
  "message": "Projects retrieved successfully",
  "data": {
    "projects": [
      {
        "_id": "665f20...",
        "name": "Mobile App",
        "code": "MOB",
        "status": "active",
        "priority": "high",
        "startDate": "2026-07-01T00:00:00.000Z",
        "endDate": "2026-09-30T00:00:00.000Z",
        "projectRole": "member",
        "memberCount": 6,
        "taskStats": { "totalTasks": 42, "completedTasks": 25, "myTasks": 12, "completionPercentage": 59.52 }
      }
    ]
  },
  "pagination": {}
}
```

---

### `GET /projects/:id` 🔒 ✅
Returns the project plus its **effective** workflow (project overrides layered on organization defaults) so the app knows whether completing a task will require approval.

**Response 200**
```json
{
  "success": true,
  "message": "Project retrieved successfully",
  "data": {
    "project": {
      "_id": "665f20...",
      "name": "Mobile App",
      "status": "active",
      "managers": [ { "_id": "665f1d...", "name": "Dev Roy", "role": "manager" } ],
      "teamLeads": [],
      "projectRole": "member"
    },
    "workflow": {
      "requireTaskApproval": true,
      "approverRole": "team_lead",
      "approvers": [],
      "defaultPriority": "medium",
      "allowMemberTaskCreation": true,
      "allowMemberTaskDeletion": false
    },
    "taskStats": { "total": 42, "byStatus": {}, "completionPercentage": 59.52 }
  }
}
```
**Errors** — `403` you are not a member · `404` no such project in your organization

---

### `GET /projects/:id/members` 🔒 ✅

**Response 200**
```json
{
  "success": true,
  "message": "Project members retrieved successfully",
  "data": {
    "members": [
      {
        "id": "665f1c...",
        "name": "Aisha Khan",
        "email": "aisha@acme.com",
        "role": "team_member",
        "avatar": null,
        "designation": "Frontend Engineer",
        "projectRole": "member"
      }
    ]
  }
}
```

---

### `GET /projects/:id/timeline` 🔒 ✅
Chronological digest of recent task events on the project. Query: `limit`.

**Response 200**
```json
{
  "success": true,
  "message": "Project timeline retrieved successfully",
  "data": {
    "project": { "id": "665f20...", "name": "Mobile App", "startDate": "...", "endDate": "...", "status": "active" },
    "events": [
      { "taskId": "665f2b...", "taskTitle": "Build login screen", "action": "created", "message": "Task created by Aisha Khan", "actorName": "Aisha Khan", "createdAt": "2026-08-01T09:00:00.000Z" }
    ]
  }
}
```

---

## 20. Employee — Tasks

Scoped to tasks on projects you belong to.

### `POST /tasks` 🔒 ✅
A plain team member may only create tasks assigned to themselves. Managers and team leads on that project may assign to others. Blocked entirely if the project's workflow sets `allowMemberTaskCreation: false` (leads exempt).

**Request body**
```json
{
  "title": "Fix header spacing",
  "description": "Padding is off on small screens",
  "projectId": "665f20...",
  "assignee": "665f1c...",
  "priority": "medium",
  "dueDate": "2026-08-20",
  "estimatedHours": 3,
  "tags": ["ui"]
}
```
Required: `title`, `projectId`. `assignee` defaults to yourself.

**Response 201** — `{ "data": { "task": {} } }`
**Errors** — `403` not a project member / creation disabled / assigning to someone else without lead rights · `400` assignee is not an active project member

---

### `GET /tasks` 🔒 ✅
Accepts the same filters as the admin task list, plus:

| Param | Notes |
|---|---|
| `scope` | `assigned` (yours) · `created` (you created) · `team` (project tasks not assigned to you) · omit for all |

**Response 200**
```json
{
  "success": true,
  "message": "Tasks retrieved successfully",
  "data": { "tasks": [], "scope": "all" },
  "pagination": {}
}
```

### `GET /tasks/assigned` 🔒 ✅ — shorthand for `scope=assigned`
### `GET /tasks/created` 🔒 ✅ — shorthand for `scope=created`
### `GET /tasks/team` 🔒 ✅ — shorthand for `scope=team`

All three accept the full filter set and return the same shape.

---

### `GET /tasks/:id` 🔒 ✅
Includes a `permissions` block so the app can hide controls the caller cannot use.

**Response 200**
```json
{
  "success": true,
  "message": "Task retrieved successfully",
  "data": {
    "task": { "...": "full task with timeline, approvers populated" },
    "permissions": { "canEdit": true, "canDelete": true, "canUpdateStatus": true }
  }
}
```
**Errors** — `403` task belongs to a project you are not on

---

### `PUT /tasks/:id` 🔒 ✅
You may edit tasks you created; project managers and team leads may edit any task on their project. Status is **not** editable here — use `/status`.

**Request body** — any subset
```json
{
  "title": "Fix header + footer spacing",
  "description": "...",
  "priority": "high",
  "dueDate": "2026-08-22",
  "estimatedHours": 4,
  "actualHours": 3,
  "tags": ["ui"]
}
```

**Response 200** — `{ "data": { "task": {} } }`
**Errors** — `400` no updatable field, or the task is under review · `403` not yours to edit

---

### `DELETE /tasks/:id` 🔒 ✅
Soft delete. Requires **both** that the project workflow permits member deletion (leads exempt) **and** that you created the task.

**Response 200** — `{ "message": "Task deleted successfully", "data": null }`
**Errors** — `403` deletion disabled on this project, or not your task

---

### `PUT /tasks/:id/status` 🔒 ✅
Only the assignee (or a project lead) may move a task.

**Request body**
```json
{ "status": "blocked" }
```

**Response 200** — `{ "data": { "task": {} } }`

**Guard rails**
- On a task where `requiresApproval` is true, you cannot set `completed` or `rejected` directly — use `/complete`.
- You cannot set `pending_approval` directly — use `/complete`.
- A task already in `pending_approval` is frozen until an approver acts.

**Errors** — `400` illegal transition or already in that status · `403` not the assignee

---

## 21. Employee — Task Assignment & Approval

### `POST /tasks/:id/accept` 🔒 ✅
Records that you accepted the assignment.

**Request body** — none

**Response 200** — `{ "message": "Assignment accepted successfully", "data": { "task": {} } }`
**Errors** — `400` already accepted · `403` not assigned to you

---

### `POST /tasks/:id/start` 🔒 ✅
Moves the task to `in_progress` and stamps `startedAt` (and `assignmentAcceptedAt` if not already set).

**Request body** — none

**Response 200** — `{ "message": "Task started successfully", "data": { "task": {} } }`
**Errors** — `400` already in progress, or task is completed / under review · `403` not assigned to you

---

### `POST /tasks/:id/complete` 🔒 ✅
Branches on the project's effective workflow:

- **Approval not required** → status `completed`, `completedAt` stamped.
- **Approval required** → status `pending_approval`, `submittedAt` stamped, approvers resolved and notified.

Approvers are resolved in this order: the project's explicit `workflow.approvers` → project members holding the configured `approverRole` → any active manager in the organization → admin-only review.

**Request body** — optional
```json
{ "note": "Ready for review, screenshots attached." }
```

**Response 200 — no approval needed**
```json
{ "success": true, "message": "Task completed successfully", "data": { "task": {} } }
```

**Response 200 — approval required**
```json
{
  "success": true,
  "message": "Task submitted for approval",
  "data": { "task": { "status": "pending_approval" }, "approverCount": 2 }
}
```
**Errors** — `400` already completed or already submitted · `403` not assigned to you

---

### `GET /tasks/approvals/pending` 🔒 ✅
Tasks awaiting **your** approval (you are listed in the task's `approvers`). For managers and team leads reviewing from mobile. Query: `page`, `limit`.

**Response 200** — `{ "data": { "tasks": [] }, "pagination": {} }`

---

### `POST /tasks/:id/approve` 🔒 ✅
### `POST /tasks/:id/reject` 🔒 ✅
### `POST /tasks/:id/return` 🔒 ✅

Same outcomes as the admin approval center, but you must be listed as an approver on the task. `comments` is required for **reject** and **return**.

**Request body**
```json
{ "comments": "Please add unit tests before resubmitting." }
```

**Response 200** — `{ "message": "Task returned for modification successfully", "data": { "task": {} } }`
**Errors** — `400` not pending approval, or comments missing · `403` you are not an approver on this task

---

## 22. Employee — Attachments

### `POST /tasks/:id/attachments` 🔒 ✅
`multipart/form-data`, field `files`, up to 5 files at 10 MB each. Adds a timeline entry.

**Response 201**
```json
{
  "success": true,
  "message": "Attachments uploaded successfully",
  "data": { "attachments": [ { "...": "file record" } ] }
}
```
**Errors** — `400` no files / unsupported type · `413` file too large

---

### `DELETE /tasks/:id/attachments/:attachmentId` 🔒 ✅
You may delete attachments you uploaded; task owners and project leads may delete any.

**Response 200** — `{ "message": "Attachment deleted successfully", "data": null }`
**Errors** — `403` not yours · `404` attachment not found

---

## 23. Employee — Comments & Mentions

Available under both prefixes — `/api/v1/employee/...` and `/api/v1/admin/...`.

### `POST /tasks/:id/comments` 🔒 ✅
`@name` or `@email` in the body is matched against the project's members and notifies them. Replies are one level deep only.

**Request body**
```json
{
  "content": "@aisha can you check the padding here?",
  "parentId": "665f40..."
}
```
Required: `content`. `parentId` optional (omit for a top-level comment).

**Response 201**
```json
{
  "success": true,
  "message": "Comment added successfully",
  "data": {
    "comment": {
      "_id": "665f41...",
      "organizationId": "665f19...",
      "taskId": "665f2b...",
      "parentId": null,
      "content": "@aisha can you check the padding here?",
      "authorId": "665f1d...",
      "authorModel": "Employee",
      "authorName": "Dev Roy",
      "mentions": ["665f1c..."],
      "replyCount": 0,
      "isEdited": false,
      "isDeleted": false,
      "createdAt": "2026-08-07T09:30:00.000Z",
      "updatedAt": "2026-08-07T09:30:00.000Z"
    }
  }
}
```
**Errors** — `400` missing content, or replying to a reply · `403` no access to the task · `404` task or parent comment not found

---

### `GET /tasks/:id/comments` 🔒 ✅
Top-level comments (newest first) with their replies nested (oldest first). Query: `page`, `limit`.

**Response 200**
```json
{
  "success": true,
  "message": "Comments retrieved successfully",
  "data": {
    "comments": [
      {
        "_id": "665f41...",
        "content": "@aisha can you check the padding here?",
        "authorName": "Dev Roy",
        "mentions": [ { "_id": "665f1c...", "name": "Aisha Khan", "email": "aisha@acme.com", "avatar": null } ],
        "replyCount": 1,
        "replies": [ { "_id": "665f42...", "content": "On it.", "authorName": "Aisha Khan" } ]
      }
    ]
  },
  "pagination": {}
}
```

---

### `GET /comments/:commentId/replies` 🔒 ✅
**Response 200** — `{ "data": { "replies": [] } }`

### `PUT /comments/:commentId` 🔒 ✅
Authors only. Sets `isEdited: true`.

**Request body** — `{ "content": "updated text" }`
**Response 200** — `{ "data": { "comment": {} } }` · **Errors** — `403` not your comment

### `DELETE /comments/:commentId` 🔒 ✅
Soft delete. Authors delete their own; admins may delete any. Decrements the parent's `replyCount` and the task's `commentCount`.

**Response 200** — `{ "message": "Comment deleted successfully", "data": null }`

### `GET /tasks/:id/mentionable` 🔒 ✅
Members of the task's project, for the @-mention picker.

**Response 200**
```json
{
  "success": true,
  "message": "Mentionable users retrieved successfully",
  "data": { "users": [ { "_id": "665f1c...", "name": "Aisha Khan", "email": "aisha@acme.com", "avatar": null, "role": "team_member" } ] }
}
```

---

## 24. Employee — Notifications

Reachable while the account is still pending, so the approval decision can be delivered.

### `GET /notifications` 🔒

**Query params** — `isRead` (`true`/`false`), `type` (any notification type), `page`, `limit`

**Response 200**
```json
{
  "success": true,
  "message": "Notifications retrieved successfully",
  "data": {
    "notifications": [
      {
        "_id": "665f50...",
        "organizationId": "665f19...",
        "recipientId": "665f1c...",
        "recipientModel": "Employee",
        "type": "task_assigned",
        "title": "New task assigned",
        "message": "You have been assigned the task \"Build login screen\".",
        "entityType": "task",
        "entityId": "665f2b...",
        "meta": {},
        "isRead": false,
        "readAt": null,
        "createdAt": "2026-08-05T10:30:00.000Z"
      }
    ],
    "unreadCount": 5
  },
  "pagination": {}
}
```
> Use `entityType` + `entityId` to deep-link into the right screen.

---

### `GET /notifications/unread-count` 🔒
**Response 200** — `{ "data": { "unreadCount": 5 } }`

### `PUT /notifications/:id/read` 🔒
**Request body** — none · **Response 200** — `{ "data": { "notification": {} } }` · **Errors** — `404` not found or not yours

### `PUT /notifications/read-all` 🔒
**Request body** — none
**Response 200** — `{ "message": "All notifications marked as read", "data": { "updated": 5 } }`

### `DELETE /notifications/:id` 🔒
**Response 200** — `{ "message": "Notification deleted successfully", "data": null }`

### `DELETE /notifications/read` 🔒
Clears the already-read backlog.
**Response 200** — `{ "message": "Read notifications cleared", "data": { "deleted": 42 } }`

---

## 25. Endpoint Index

Legend: 🔓 public · 🔒 requires access token · ✅ additionally requires an approved employee account

### System

| Method | Path | Auth |
|---|---|---|
| GET | `/health` | 🔓 |
| GET | `/api/v1` | 🔓 |

### Admin — `/api/v1/admin`

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/auth/register` | 🔓 | Create organization + first admin |
| POST | `/auth/login` | 🔓 | Log in |
| POST | `/auth/refresh-token` | 🔓 | Rotate tokens |
| POST | `/auth/forgot-password` | 🔓 | Request reset OTP |
| POST | `/auth/verify-reset-otp` | 🔓 | Exchange OTP for reset token |
| POST | `/auth/reset-password` | 🔓 | Consume reset token |
| GET | `/auth/me` | 🔒 | Current admin |
| PUT | `/auth/me` | 🔒 | Update admin profile |
| POST | `/auth/logout` | 🔒 | Log out |
| POST | `/auth/change-password` | 🔒 | Change password |
| GET | `/organization` | 🔒 | Organization details |
| PUT | `/organization` | 🔒 | Update organization |
| POST | `/organization/logo` | 🔒 | Upload logo |
| GET | `/organization/settings` | 🔒 | All settings |
| PUT | `/organization/settings/workflow` | 🔒 | Workflow settings |
| PUT | `/organization/settings/security` | 🔒 | Password policy / sessions |
| PUT | `/organization/settings/notifications` | 🔒 | Notification preferences |
| PUT | `/organization/settings/schedule` | 🔒 | Working days / hours / timezone |
| GET | `/employees/pending` | 🔒 | Pending registrations |
| POST | `/employees/:id/approve` | 🔒 | Approve + assign role |
| POST | `/employees/:id/reject` | 🔒 | Reject registration |
| GET | `/employees` | 🔒 | List / search / filter |
| GET | `/employees/:id` | 🔒 | Employee profile |
| GET | `/employees/:id/stats` | 🔒 | Employee statistics |
| GET | `/employees/:id/projects` | 🔒 | Assigned projects |
| GET | `/employees/:id/tasks` | 🔒 | Assigned tasks |
| PUT | `/employees/:id/role` | 🔒 | Change role |
| PUT | `/employees/:id/suspend` | 🔒 | Suspend |
| PUT | `/employees/:id/activate` | 🔒 | Reactivate |
| DELETE | `/employees/:id` | 🔒 | Remove from organization |
| POST | `/projects` | 🔒 | Create project |
| GET | `/projects` | 🔒 | List / search / filter |
| GET | `/projects/:id` | 🔒 | Project details |
| PUT | `/projects/:id` | 🔒 | Update project |
| DELETE | `/projects/:id` | 🔒 | Delete project |
| PUT | `/projects/:id/archive` | 🔒 | Archive |
| PUT | `/projects/:id/unarchive` | 🔒 | Restore |
| POST | `/projects/:id/members` | 🔒 | Add members |
| DELETE | `/projects/:id/members` | 🔒 | Remove members |
| PUT | `/projects/:id/managers` | 🔒 | Assign managers |
| PUT | `/projects/:id/team-leads` | 🔒 | Assign team leads |
| PUT | `/projects/:id/workflow` | 🔒 | Approval rules / defaults |
| POST | `/projects/:id/documents` | 🔒 | Upload documents |
| DELETE | `/projects/:id/documents/:documentId` | 🔒 | Delete document |
| POST | `/tasks` | 🔒 | Create task |
| GET | `/tasks` | 🔒 | All org tasks, search + filter |
| GET | `/tasks/:id` | 🔒 | Task details |
| PUT | `/tasks/:id` | 🔒 | Edit task |
| DELETE | `/tasks/:id` | 🔒 | Delete task |
| PUT | `/tasks/:id/priority` | 🔒 | Change priority |
| PUT | `/tasks/:id/due-date` | 🔒 | Change due date |
| PUT | `/tasks/:id/reassign` | 🔒 | Reassign / unassign |
| GET | `/tasks/:id/timeline` | 🔒 | Activity timeline |
| GET | `/tasks/approvals/pending` | 🔒 | Approval queue |
| POST | `/tasks/:id/approve` | 🔒 | Approve |
| POST | `/tasks/:id/reject` | 🔒 | Reject |
| POST | `/tasks/:id/return` | 🔒 | Return for modification |
| POST | `/tasks/:id/reassign-approvers` | 🔒 | Recompute approvers |
| GET | `/tasks/:id/comments` | 🔒 | List comments |
| POST | `/tasks/:id/comments` | 🔒 | Add comment / reply |
| GET | `/tasks/:id/mentionable` | 🔒 | Mention candidates |
| GET | `/comments/:commentId/replies` | 🔒 | List replies |
| PUT | `/comments/:commentId` | 🔒 | Edit comment |
| DELETE | `/comments/:commentId` | 🔒 | Delete comment |
| GET | `/analytics/overview` | 🔒 | Dashboard tiles |
| GET | `/analytics/organization` | 🔒 | Headcount breakdown |
| GET | `/analytics/projects` | 🔒 | Per-project progress |
| GET | `/analytics/tasks` | 🔒 | Task stats + trend |
| GET | `/analytics/employees` | 🔒 | Productivity table |
| GET | `/analytics/teams` | 🔒 | Workload distribution |
| GET | `/analytics/trends` | 🔒 | Created vs completed series |
| GET | `/reports` | 🔒 | Available report types |
| GET | `/reports/:type` | 🔒 | Generate (json/csv/excel/pdf) |
| GET | `/notifications` | 🔒 | Inbox |
| GET | `/notifications/unread-count` | 🔒 | Badge count |
| PUT | `/notifications/read-all` | 🔒 | Mark all read |
| PUT | `/notifications/:id/read` | 🔒 | Mark one read |
| DELETE | `/notifications/:id` | 🔒 | Delete one |
| DELETE | `/notifications/read` | 🔒 | Clear read backlog |
| GET | `/activity-logs` | 🔒 | Filterable audit trail |
| GET | `/activity-logs/actions` | 🔒 | Action vocabulary |
| GET | `/activity-logs/recent` | 🔒 | Compact feed |

### Employee — `/api/v1/employee`

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/auth/register` | 🔓 | Register against an Organization ID |
| POST | `/auth/login` | 🔓 | Log in |
| POST | `/auth/refresh-token` | 🔓 | Rotate tokens |
| POST | `/auth/forgot-password` | 🔓 | Request reset OTP |
| POST | `/auth/verify-reset-otp` | 🔓 | Exchange OTP for reset token |
| POST | `/auth/reset-password` | 🔓 | Consume reset token |
| GET | `/auth/initialize` | 🔒 | App bootstrap |
| POST | `/auth/logout` | 🔒 | Log out |
| POST | `/auth/change-password` | 🔒 | Change password |
| GET | `/profile` | 🔒 | View profile |
| PUT | `/profile` | 🔒 | Edit profile |
| POST | `/profile/avatar` | 🔒 | Upload profile picture |
| GET | `/profile/role` | 🔒 | Assigned role + status |
| GET | `/notifications` | 🔒 | Inbox |
| GET | `/notifications/unread-count` | 🔒 | Badge count |
| PUT | `/notifications/read-all` | 🔒 | Mark all read |
| PUT | `/notifications/:id/read` | 🔒 | Mark one read |
| DELETE | `/notifications/:id` | 🔒 | Delete one |
| DELETE | `/notifications/read` | 🔒 | Clear read backlog |
| GET | `/organization` | 🔒 ✅ | Organization details |
| GET | `/dashboard` | 🔒 ✅ | Home screen payload |
| GET | `/dashboard/upcoming` | 🔒 ✅ | Tasks due soon |
| GET | `/dashboard/workload` | 🔒 ✅ | Open work by project |
| GET | `/projects` | 🔒 ✅ | My projects |
| GET | `/projects/:id` | 🔒 ✅ | Project details + workflow |
| GET | `/projects/:id/members` | 🔒 ✅ | Project members |
| GET | `/projects/:id/timeline` | 🔒 ✅ | Project timeline |
| POST | `/tasks` | 🔒 ✅ | Create task |
| GET | `/tasks` | 🔒 ✅ | Search + filter |
| GET | `/tasks/assigned` | 🔒 ✅ | Assigned to me |
| GET | `/tasks/created` | 🔒 ✅ | Created by me |
| GET | `/tasks/team` | 🔒 ✅ | Team tasks |
| GET | `/tasks/:id` | 🔒 ✅ | Task details + permissions |
| PUT | `/tasks/:id` | 🔒 ✅ | Edit own task |
| DELETE | `/tasks/:id` | 🔒 ✅ | Delete own task (if permitted) |
| PUT | `/tasks/:id/status` | 🔒 ✅ | Update status |
| POST | `/tasks/:id/accept` | 🔒 ✅ | Accept assignment |
| POST | `/tasks/:id/start` | 🔒 ✅ | Start task |
| POST | `/tasks/:id/complete` | 🔒 ✅ | Complete or submit for approval |
| GET | `/tasks/:id/timeline` | 🔒 ✅ | Activity timeline |
| POST | `/tasks/:id/attachments` | 🔒 ✅ | Upload attachments |
| DELETE | `/tasks/:id/attachments/:attachmentId` | 🔒 ✅ | Delete attachment |
| GET | `/tasks/approvals/pending` | 🔒 ✅ | Awaiting my approval |
| POST | `/tasks/:id/approve` | 🔒 ✅ | Approve (as approver) |
| POST | `/tasks/:id/reject` | 🔒 ✅ | Reject (as approver) |
| POST | `/tasks/:id/return` | 🔒 ✅ | Return (as approver) |
| GET | `/tasks/:id/comments` | 🔒 ✅ | List comments |
| POST | `/tasks/:id/comments` | 🔒 ✅ | Add comment / reply |
| GET | `/tasks/:id/mentionable` | 🔒 ✅ | Mention candidates |
| GET | `/comments/:commentId/replies` | 🔒 ✅ | List replies |
| PUT | `/comments/:commentId` | 🔒 ✅ | Edit comment |
| DELETE | `/comments/:commentId` | 🔒 ✅ | Delete comment |

---

## Appendix — Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `MONGODB_URI` | — | MongoDB connection string (required) |
| `PORT` | `8000` | HTTP port |
| `JWT_SECRET` | — | Access token signing key |
| `JWT_EXPIRES_IN` | `7d` | Access token lifetime |
| `REFRESH_TOKEN_SECRET` | — | Refresh token signing key |
| `REFRESH_TOKEN_EXPIRES_IN` | `30d` | Refresh token lifetime |
| `CORS_ORIGINS` | localhost 3000/3001/8081 | Comma-separated allowlist; `*` allows all |
| `NODE_ENV` | — | `production` hides reset tokens from responses |
| `DISABLE_SCHEDULERS` | `false` | `true` skips reminder sweeps (set on all but one instance) |
| `REMINDER_INTERVAL_HOURS` | `24` | How often deadline / overdue sweeps run |

Requests without an `Origin` header (mobile apps, curl, server-to-server) always pass CORS.

## Appendix — Background jobs

A reminder sweep runs every `REMINDER_INTERVAL_HOURS` and emits:

| Job | Trigger | Notification type |
|---|---|---|
| Task deadline reminders | Open task due within 24 h | `deadline_approaching` |
| Overdue alerts | Open task that passed its due date in the last 24 h | `task_overdue` |
| Project deadline reminders | Active project ending within 3 days | `deadline_approaching` |

Each respects the organization's notification preferences.
