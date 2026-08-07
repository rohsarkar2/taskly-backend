import ApiError from "../utils/ApiError.js";
import { Project } from "../models/project.model.js";
import { Employee } from "../models/employee.model.js";
import { Organization } from "../models/organization.model.js";
import { APPROVER_ROLE, EMPLOYEE_STATUS, ROLES } from "../config/constant.js";

/**
 * Loads a project and enforces organization isolation.
 */
export const getProjectInOrg = async (projectId, organizationId) => {
  const project = await Project.findOne({
    _id: projectId,
    organizationId,
  });
  if (!project) throw new ApiError(404, "Project not found");
  return project;
};

/**
 * Loads a project an employee is allowed to see. Managers and team leads still
 * need to be attached to the project — organization-wide visibility is an admin
 * capability only.
 */
export const getProjectForEmployee = async (projectId, employee) => {
  const project = await getProjectInOrg(projectId, employee.organizationId);
  if (!project.hasMember(employee._id)) {
    throw new ApiError(403, "You do not have access to this project");
  }
  return project;
};

/** Ids of every project the employee belongs to. */
export const getEmployeeProjectIds = async (employee) => {
  const projects = await Project.find({
    organizationId: employee.organizationId,
    members: employee._id,
  }).select("_id");
  return projects.map((p) => p._id);
};

/**
 * Resolves the effective workflow for a project by layering the project's
 * overrides on top of the organization defaults.
 */
export const resolveWorkflow = async (project, organizationId) => {
  const organization = await Organization.findById(
    organizationId || project.organizationId,
  ).select("workflowSettings");

  const orgWorkflow = organization?.workflowSettings || {};
  const projectWorkflow = project?.workflow || {};

  const pick = (projectValue, orgValue, fallback) =>
    projectValue !== null && projectValue !== undefined
      ? projectValue
      : orgValue !== null && orgValue !== undefined
        ? orgValue
        : fallback;

  return {
    requireTaskApproval: pick(
      projectWorkflow.requireTaskApproval,
      orgWorkflow.requireTaskApproval,
      true,
    ),
    approverRole: pick(
      projectWorkflow.approverRole,
      orgWorkflow.defaultApproverRole,
      APPROVER_ROLE.MANAGER,
    ),
    approvers: projectWorkflow.approvers || [],
    defaultPriority: pick(
      projectWorkflow.defaultPriority,
      orgWorkflow.defaultTaskPriority,
      "medium",
    ),
    allowMemberTaskCreation: pick(
      projectWorkflow.allowMemberTaskCreation,
      orgWorkflow.allowEmployeeTaskCreation,
      true,
    ),
    allowMemberTaskDeletion: pick(
      projectWorkflow.allowMemberTaskDeletion,
      orgWorkflow.allowEmployeeTaskDeletion,
      false,
    ),
  };
};

/**
 * Determines who should review a task submitted on a project.
 *
 * Explicit approvers configured on the project win. Otherwise the project's
 * members holding the configured approver role are used. When neither yields
 * anyone the task falls back to admin review (empty list = admin-only).
 */
export const resolveApprovers = async (project, workflow) => {
  if (workflow.approvers?.length) {
    return workflow.approvers.map((a) => a._id || a);
  }

  if (workflow.approverRole === APPROVER_ROLE.ADMIN) return [];

  const roleField =
    workflow.approverRole === APPROVER_ROLE.TEAM_LEAD ? "teamLeads" : "managers";
  const candidates = project[roleField] || [];
  if (candidates.length) return candidates.map((c) => c._id || c);

  // Nobody holds the configured role on this project — fall back to any active
  // manager in the organization, then to admin review.
  const managers = await Employee.find({
    organizationId: project.organizationId,
    role: ROLES.MANAGER,
    status: EMPLOYEE_STATUS.ACTIVE,
  }).select("_id");
  return managers.map((m) => m._id);
};

/**
 * True when the given actor is entitled to review a task.
 */
export const canReviewTask = (task, actor) => {
  if (actor.userType === "admin") return true;
  if (!task.approvers?.length) return false;
  return task.approvers.some((a) => String(a._id || a) === String(actor._id));
};

/**
 * True when the actor may edit or delete the task. Admins and project managers
 * / team leads always can; other employees only for tasks they created.
 */
export const canManageTask = (task, actor, project) => {
  if (actor.userType === "admin") return true;
  const actorId = String(actor._id);
  if (
    String(task.createdBy?._id || task.createdBy) === actorId &&
    task.createdByModel === "Employee"
  ) {
    return true;
  }
  if (!project) return false;
  return [...(project.managers || []), ...(project.teamLeads || [])].some(
    (m) => String(m._id || m) === actorId,
  );
};
