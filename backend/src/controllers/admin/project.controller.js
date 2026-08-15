import mongoose from "mongoose";
import { Project } from "../../models/project.model.js";
import { Employee } from "../../models/employee.model.js";
import { Task } from "../../models/task.model.js";
import ApiError from "../../utils/ApiError.js";
import asyncHandler from "../../utils/asyncHandler.js";
import { sendSuccess } from "../../utils/ApiResponse.js";
import {
  assertRequired,
  assertObjectId,
  assertEnum,
  assertDate,
  toObjectIdArray,
  escapeRegex,
} from "../../utils/validators.js";
import { getPagination, buildPaginationMeta, buildSort } from "../../utils/pagination.js";
import { recordActivity } from "../../services/activity.service.js";
import { notifyMany } from "../../services/notification.service.js";
import { saveUploads, deleteUpload } from "../../services/storage.service.js";
import {
  ACTIVITY_ACTION,
  APPROVER_ROLES,
  EMPLOYEE_STATUS,
  NOTIFICATION_TYPE,
  PROJECT_STATUS,
  PROJECT_STATUSES,
  ROLES,
  TASK_PRIORITIES,
  TASK_STATUS,
} from "../../config/constant.js";

const MEMBER_FIELDS = "name email role avatar designation status";

const loadProject = async (projectId, organizationId) => {
  assertObjectId(projectId, "project id");
  const project = await Project.findOne({ _id: projectId, organizationId });
  if (!project) throw new ApiError(404, "Project not found");
  return project;
};

/**
 * Verifies that every id belongs to an active employee of the organization.
 * Returns the loaded employees so callers can reuse them for notifications.
 */
const assertActiveEmployees = async (ids, organizationId) => {
  if (!ids.length) return [];
  const employees = await Employee.find({
    _id: { $in: ids },
    organizationId,
    status: EMPLOYEE_STATUS.ACTIVE,
  }).select("name email role");

  if (employees.length !== ids.length) {
    const found = new Set(employees.map((e) => String(e._id)));
    const missing = ids.filter((id) => !found.has(String(id)));
    throw new ApiError(
      400,
      `These employees are not active members of your organization: ${missing.join(", ")}`,
    );
  }
  return employees;
};

/** POST /api/v1/admin/projects */
export const createProject = asyncHandler(async (req, res) => {
  const {
    name,
    description,
    code,
    priority,
    startDate,
    endDate,
    members,
    managers,
    teamLeads,
    tags,
    workflow,
  } = req.body;

  assertRequired(req.body, ["name"]);

  const organizationId = req.user.organizationId;

  const memberIds = toObjectIdArray(members, "member id");
  const managerIds = toObjectIdArray(managers, "manager id");
  const teamLeadIds = toObjectIdArray(teamLeads, "team lead id");
  await assertActiveEmployees(
    [...new Set([...memberIds, ...managerIds, ...teamLeadIds])],
    organizationId,
  );

  if (priority) assertEnum(priority, TASK_PRIORITIES, "priority");

  const parsedStart = startDate ? assertDate(startDate, "startDate") : null;
  const parsedEnd = endDate ? assertDate(endDate, "endDate") : null;
  if (parsedStart && parsedEnd && parsedEnd < parsedStart) {
    throw new ApiError(400, "endDate cannot be earlier than startDate");
  }

  const project = new Project({
    name,
    description: description || null,
    code: code || null,
    organizationId,
    priority: priority || undefined,
    startDate: parsedStart,
    endDate: parsedEnd,
    members: memberIds,
    managers: managerIds,
    teamLeads: teamLeadIds,
    tags: Array.isArray(tags) ? tags : [],
    workflow: workflow || {},
    createdBy: {
      id: req.user._id,
      name: req.user.name,
      role: ROLES.ADMIN,
    },
    createdByModel: "Admin",
  });
  project.syncMembers();
  await project.save();

  await notifyMany({
    organizationId,
    recipientIds: project.members,
    recipientModel: "Employee",
    type: NOTIFICATION_TYPE.ADDED_TO_PROJECT,
    title: "Added to a project",
    message: `You have been added to the project "${project.name}".`,
    entityType: "project",
    entityId: project._id,
  });

  await recordActivity({
    organizationId,
    action: ACTIVITY_ACTION.PROJECT_CREATED,
    description: `Project "${project.name}" was created`,
    actor: req.user,
    entityType: "project",
    entityId: project._id,
    req,
  });

  const populated = await project.populate([
    { path: "members", select: MEMBER_FIELDS },
    { path: "managers", select: MEMBER_FIELDS },
    { path: "teamLeads", select: MEMBER_FIELDS },
  ]);

  return sendSuccess(res, 201, "Project created successfully", {
    project: populated,
  });
});

/**
 * GET /api/v1/admin/projects
 * Supports `?search=&status=&priority=&memberId=&page=&limit=&sortBy=&sortOrder=`.
 */
export const listProjects = asyncHandler(async (req, res) => {
  const { search, status, priority, memberId } = req.query;
  const { page, limit, skip } = getPagination(req.query);

  const filter = { organizationId: req.user.organizationId };
  if (status) filter.status = assertEnum(status, PROJECT_STATUSES, "status");
  if (priority) filter.priority = assertEnum(priority, TASK_PRIORITIES, "priority");
  if (memberId) filter.members = assertObjectId(memberId, "memberId");
  if (search) {
    const rx = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ name: rx }, { description: rx }, { code: rx }];
  }

  const sort = buildSort(req.query, ["name", "createdAt", "endDate", "priority", "status"]);

  const [projects, total] = await Promise.all([
    Project.find(filter)
      .populate("managers", MEMBER_FIELDS)
      .populate("teamLeads", MEMBER_FIELDS)
      .select("-documents")
      .sort(sort)
      .skip(skip)
      .limit(limit),
    Project.countDocuments(filter),
  ]);

  // Attach task counts in one aggregation rather than N queries.
  const taskCounts = await Task.aggregate([
    {
      $match: {
        projectId: { $in: projects.map((p) => p._id) },
        isDeleted: false,
      },
    },
    {
      $group: {
        _id: { projectId: "$projectId", status: "$status" },
        count: { $sum: 1 },
      },
    },
  ]);

  const countsByProject = {};
  taskCounts.forEach(({ _id, count }) => {
    const key = String(_id.projectId);
    countsByProject[key] = countsByProject[key] || { total: 0 };
    countsByProject[key][_id.status] = count;
    countsByProject[key].total += count;
  });

  const enriched = projects.map((p) => {
    const counts = countsByProject[String(p._id)] || { total: 0 };
    const completed = counts[TASK_STATUS.COMPLETED] || 0;
    return {
      ...p.toObject(),
      memberCount: p.members.length,
      taskStats: {
        ...counts,
        completionPercentage: counts.total
          ? Number(((completed / counts.total) * 100).toFixed(2))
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

/** GET /api/v1/admin/projects/:id */
export const getProjectById = asyncHandler(async (req, res) => {
  const project = await loadProject(req.params.id, req.user.organizationId);
  await project.populate([
    { path: "members", select: MEMBER_FIELDS },
    { path: "managers", select: MEMBER_FIELDS },
    { path: "teamLeads", select: MEMBER_FIELDS },
    { path: "workflow.approvers", select: MEMBER_FIELDS },
  ]);

  const taskStats = await Task.aggregate([
    { $match: { projectId: project._id, isDeleted: false } },
    { $group: { _id: "$status", count: { $sum: 1 } } },
  ]);

  const byStatus = Object.fromEntries(taskStats.map((s) => [s._id, s.count]));
  const total = taskStats.reduce((sum, s) => sum + s.count, 0);
  const completed = byStatus[TASK_STATUS.COMPLETED] || 0;

  return sendSuccess(res, 200, "Project retrieved successfully", {
    project,
    taskStats: {
      total,
      byStatus,
      completionPercentage: total
        ? Number(((completed / total) * 100).toFixed(2))
        : 0,
      remaining: total - completed,
    },
  });
});

/** PUT /api/v1/admin/projects/:id */
export const updateProject = asyncHandler(async (req, res) => {
  const project = await loadProject(req.params.id, req.user.organizationId);

  const { name, description, code, status, priority, startDate, endDate, tags } =
    req.body;

  if (name !== undefined) project.name = name;
  if (description !== undefined) project.description = description;
  if (code !== undefined) project.code = code;
  if (tags !== undefined) project.tags = Array.isArray(tags) ? tags : [];
  if (priority !== undefined) {
    project.priority = assertEnum(priority, TASK_PRIORITIES, "priority");
  }
  if (startDate !== undefined) {
    project.startDate = startDate ? assertDate(startDate, "startDate") : null;
  }
  if (endDate !== undefined) {
    project.endDate = endDate ? assertDate(endDate, "endDate") : null;
  }
  if (project.startDate && project.endDate && project.endDate < project.startDate) {
    throw new ApiError(400, "endDate cannot be earlier than startDate");
  }
  if (status !== undefined) {
    assertEnum(status, PROJECT_STATUSES, "status");
    project.status = status;
    project.completedAt = status === PROJECT_STATUS.COMPLETED ? new Date() : null;
    project.archivedAt = status === PROJECT_STATUS.ARCHIVED ? new Date() : null;

    if (status === PROJECT_STATUS.COMPLETED) {
      await notifyMany({
        organizationId: project.organizationId,
        recipientIds: project.members,
        recipientModel: "Employee",
        type: NOTIFICATION_TYPE.PROJECT_COMPLETED,
        title: "Project completed",
        message: `The project "${project.name}" has been marked as completed.`,
        entityType: "project",
        entityId: project._id,
      });
    }
  }

  await project.save();

  await recordActivity({
    organizationId: project.organizationId,
    action: ACTIVITY_ACTION.PROJECT_UPDATED,
    description: `Project "${project.name}" was updated`,
    actor: req.user,
    entityType: "project",
    entityId: project._id,
    req,
  });

  return sendSuccess(res, 200, "Project updated successfully", { project });
});

/** PUT /api/v1/admin/projects/:id/archive */
export const archiveProject = asyncHandler(async (req, res) => {
  const project = await loadProject(req.params.id, req.user.organizationId);
  if (project.status === PROJECT_STATUS.ARCHIVED) {
    throw new ApiError(400, "Project is already archived");
  }

  project.status = PROJECT_STATUS.ARCHIVED;
  project.archivedAt = new Date();
  await project.save();

  await recordActivity({
    organizationId: project.organizationId,
    action: ACTIVITY_ACTION.PROJECT_ARCHIVED,
    description: `Project "${project.name}" was archived`,
    actor: req.user,
    entityType: "project",
    entityId: project._id,
    req,
  });

  return sendSuccess(res, 200, "Project archived successfully", { project });
});

/** PUT /api/v1/admin/projects/:id/unarchive */
export const unarchiveProject = asyncHandler(async (req, res) => {
  const project = await loadProject(req.params.id, req.user.organizationId);
  if (project.status !== PROJECT_STATUS.ARCHIVED) {
    throw new ApiError(400, "Project is not archived");
  }

  project.status = PROJECT_STATUS.ACTIVE;
  project.archivedAt = null;
  await project.save();

  return sendSuccess(res, 200, "Project restored successfully", { project });
});

/**
 * DELETE /api/v1/admin/projects/:id
 *
 * Refuses while tasks still exist unless `?force=true`, in which case the
 * project's tasks are soft-deleted along with it.
 */
export const deleteProject = asyncHandler(async (req, res) => {
  const project = await loadProject(req.params.id, req.user.organizationId);
  const force = String(req.query.force) === "true";

  const taskCount = await Task.countDocuments({
    projectId: project._id,
    isDeleted: false,
  });

  if (taskCount > 0 && !force) {
    throw new ApiError(
      409,
      `This project still has ${taskCount} task(s). Archive it instead, or retry with ?force=true.`,
    );
  }

  if (taskCount > 0) {
    await Task.updateMany({ projectId: project._id }, { $set: { isDeleted: true } });
  }

  await project.deleteOne();

  await recordActivity({
    organizationId: req.user.organizationId,
    action: ACTIVITY_ACTION.PROJECT_DELETED,
    description: `Project "${project.name}" was deleted`,
    actor: req.user,
    entityType: "project",
    entityId: project._id,
    meta: { deletedTasks: taskCount },
    req,
  });

  return sendSuccess(res, 200, "Project deleted successfully", {
    deletedTasks: taskCount,
  });
});

/* -------------------------------------------------------------------------- */
/*                                 Membership                                 */
/* -------------------------------------------------------------------------- */

/** POST /api/v1/admin/projects/:id/members  Body: `{ memberIds: [] }` */
export const addProjectMembers = asyncHandler(async (req, res) => {
  const project = await loadProject(req.params.id, req.user.organizationId);
  const memberIds = toObjectIdArray(req.body.memberIds, "member id");
  if (!memberIds.length) throw new ApiError(400, "memberIds is required");

  await assertActiveEmployees(memberIds, project.organizationId);

  const existing = new Set(project.members.map((m) => String(m)));
  const added = memberIds.filter((id) => !existing.has(id));
  if (!added.length) {
    throw new ApiError(400, "All supplied employees are already project members");
  }

  project.members.push(...added.map((id) => new mongoose.Types.ObjectId(id)));
  project.syncMembers();
  await project.save();

  await notifyMany({
    organizationId: project.organizationId,
    recipientIds: added,
    recipientModel: "Employee",
    type: NOTIFICATION_TYPE.ADDED_TO_PROJECT,
    title: "Added to a project",
    message: `You have been added to the project "${project.name}".`,
    entityType: "project",
    entityId: project._id,
  });

  await recordActivity({
    organizationId: project.organizationId,
    action: ACTIVITY_ACTION.PROJECT_MEMBERS_ADDED,
    description: `${added.length} member(s) added to "${project.name}"`,
    actor: req.user,
    entityType: "project",
    entityId: project._id,
    meta: { added },
    req,
  });

  await project.populate({ path: "members", select: MEMBER_FIELDS });
  return sendSuccess(res, 200, "Members added successfully", {
    added,
    members: project.members,
  });
});

/** DELETE /api/v1/admin/projects/:id/members  Body: `{ memberIds: [] }` */
export const removeProjectMembers = asyncHandler(async (req, res) => {
  const project = await loadProject(req.params.id, req.user.organizationId);
  const memberIds = toObjectIdArray(
    req.body.memberIds || req.query.memberIds,
    "member id",
  );
  if (!memberIds.length) throw new ApiError(400, "memberIds is required");

  const removing = new Set(memberIds);
  const keep = (list) => list.filter((m) => !removing.has(String(m)));

  project.members = keep(project.members);
  project.managers = keep(project.managers);
  project.teamLeads = keep(project.teamLeads);
  project.workflow.approvers = keep(project.workflow.approvers || []);
  await project.save();

  // Release their open tasks on this project so nothing is silently stranded.
  await Task.updateMany(
    {
      projectId: project._id,
      assignee: { $in: memberIds },
      status: { $nin: [TASK_STATUS.COMPLETED, TASK_STATUS.CANCELLED] },
    },
    { $set: { assignee: null, assignmentAcceptedAt: null } },
  );

  await notifyMany({
    organizationId: project.organizationId,
    recipientIds: memberIds,
    recipientModel: "Employee",
    type: NOTIFICATION_TYPE.REMOVED_FROM_PROJECT,
    title: "Removed from a project",
    message: `You have been removed from the project "${project.name}".`,
    entityType: "project",
    entityId: project._id,
  });

  await recordActivity({
    organizationId: project.organizationId,
    action: ACTIVITY_ACTION.PROJECT_MEMBERS_REMOVED,
    description: `${memberIds.length} member(s) removed from "${project.name}"`,
    actor: req.user,
    entityType: "project",
    entityId: project._id,
    meta: { removed: memberIds },
    req,
  });

  return sendSuccess(res, 200, "Members removed successfully", {
    removed: memberIds,
  });
});

/**
 * Shared implementation for assigning managers / team leads. `field` is either
 * "managers" or "teamLeads"; `mode` is "set" (replace) or "add".
 */
const assignLeadership = (field, label) =>
  asyncHandler(async (req, res) => {
    const project = await loadProject(req.params.id, req.user.organizationId);
    const ids = toObjectIdArray(
      req.body[field] || req.body.employeeIds,
      `${label} id`,
    );
    const mode = req.body.mode === "add" ? "add" : "set";

    await assertActiveEmployees(ids, project.organizationId);

    if (mode === "add") {
      const existing = new Set(project[field].map((m) => String(m)));
      ids
        .filter((id) => !existing.has(id))
        .forEach((id) => project[field].push(new mongoose.Types.ObjectId(id)));
    } else {
      project[field] = ids.map((id) => new mongoose.Types.ObjectId(id));
    }

    project.syncMembers();
    await project.save();

    await notifyMany({
      organizationId: project.organizationId,
      recipientIds: ids,
      recipientModel: "Employee",
      type: NOTIFICATION_TYPE.ADDED_TO_PROJECT,
      title: `Assigned as ${label}`,
      message: `You have been assigned as ${label} on the project "${project.name}".`,
      entityType: "project",
      entityId: project._id,
    });

    await recordActivity({
      organizationId: project.organizationId,
      action: ACTIVITY_ACTION.PROJECT_UPDATED,
      description: `${label}s updated on "${project.name}"`,
      actor: req.user,
      entityType: "project",
      entityId: project._id,
      meta: { field, ids, mode },
      req,
    });

    await project.populate({ path: field, select: MEMBER_FIELDS });
    return sendSuccess(res, 200, `${label}s assigned successfully`, {
      [field]: project[field],
    });
  });

/** PUT /api/v1/admin/projects/:id/managers */
export const assignManagers = assignLeadership("managers", "manager");

/** PUT /api/v1/admin/projects/:id/team-leads */
export const assignTeamLeads = assignLeadership("teamLeads", "team lead");

/* -------------------------------------------------------------------------- */
/*                                  Workflow                                  */
/* -------------------------------------------------------------------------- */

/** PUT /api/v1/admin/projects/:id/workflow */
export const updateProjectWorkflow = asyncHandler(async (req, res) => {
  const project = await loadProject(req.params.id, req.user.organizationId);
  const {
    requireTaskApproval,
    approverRole,
    approvers,
    defaultPriority,
    allowMemberTaskCreation,
    allowMemberTaskDeletion,
    autoCompleteOnAllTasksDone,
  } = req.body;

  if (requireTaskApproval !== undefined) {
    project.workflow.requireTaskApproval = requireTaskApproval;
  }
  if (approverRole !== undefined) {
    project.workflow.approverRole =
      approverRole === null ? null : assertEnum(approverRole, APPROVER_ROLES, "approverRole");
  }
  if (approvers !== undefined) {
    const approverIds = toObjectIdArray(approvers, "approver id");
    await assertActiveEmployees(approverIds, project.organizationId);
    project.workflow.approvers = approverIds.map(
      (id) => new mongoose.Types.ObjectId(id),
    );
  }
  if (defaultPriority !== undefined) {
    project.workflow.defaultPriority =
      defaultPriority === null
        ? null
        : assertEnum(defaultPriority, TASK_PRIORITIES, "defaultPriority");
  }
  if (allowMemberTaskCreation !== undefined) {
    project.workflow.allowMemberTaskCreation = allowMemberTaskCreation;
  }
  if (allowMemberTaskDeletion !== undefined) {
    project.workflow.allowMemberTaskDeletion = allowMemberTaskDeletion;
  }
  if (autoCompleteOnAllTasksDone !== undefined) {
    project.workflow.autoCompleteOnAllTasksDone = autoCompleteOnAllTasksDone;
  }

  project.markModified("workflow");
  await project.save();

  await recordActivity({
    organizationId: project.organizationId,
    action: ACTIVITY_ACTION.SETTINGS_CHANGED,
    description: `Workflow configured for "${project.name}"`,
    actor: req.user,
    entityType: "project",
    entityId: project._id,
    req,
  });

  return sendSuccess(res, 200, "Project workflow updated successfully", {
    workflow: project.workflow,
  });
});

/** POST /api/v1/admin/projects/:id/documents (multipart: `files`) */
export const uploadProjectDocumentsHandler = asyncHandler(async (req, res) => {
  if (!req.files?.length) throw new ApiError(400, "At least one file is required");
  const project = await loadProject(req.params.id, req.user.organizationId);

  const records = await saveUploads(req.files, req.user, "document");
  project.documents.push(...records);
  await project.save();

  return sendSuccess(res, 201, "Documents uploaded successfully", {
    documents: project.documents.slice(-records.length),
  });
});

/** DELETE /api/v1/admin/projects/:id/documents/:documentId */
export const deleteProjectDocument = asyncHandler(async (req, res) => {
  const project = await loadProject(req.params.id, req.user.organizationId);
  const document = project.documents.id(req.params.documentId);
  if (!document) throw new ApiError(404, "Document not found");

  // Captured before deleteOne() detaches the subdocument. Awaited but
  // non-throwing, so a Cloudinary hiccup cannot block the record removal.
  const { publicId, mimeType } = document;
  document.deleteOne();
  await project.save();
  await deleteUpload({ publicId, mimeType });

  return sendSuccess(res, 200, "Document deleted successfully");
});
