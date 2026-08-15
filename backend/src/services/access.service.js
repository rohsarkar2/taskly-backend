import ApiError from "../utils/ApiError.js";
import { Project } from "../models/project.model.js";
import { Employee } from "../models/employee.model.js";
import { Organization } from "../models/organization.model.js";
import {
  APPROVER_ROLE,
  EMPLOYEE_STATUS,
  PROJECT_ROLE,
  ROLES,
  ROLE_HIERARCHY,
} from "../config/constant.js";

/** Membership test that tolerates both raw ids and populated documents. */
const listHas = (list, id) =>
  (list || []).some((entry) => String(entry?._id || entry) === id);

/**
 * Labels an employee's effective role on a single project.
 *
 * Leadership comes from two places. A slot in the project's `managers` /
 * `teamLeads` arrays is an explicit, project-scoped appointment and always
 * wins. Failing that, the employee's organization-wide role carries: once an
 * admin promotes someone to team lead or manager they lead every project they
 * belong to, without the admin having to re-appoint them project by project.
 *
 * `employee` must be the employee document (or at least `{ _id, role }`) —
 * passing a bare id silently loses the organization-role half of the rule.
 */
export const projectRoleFor = (project, employee) => {
  const id = String(employee?._id || employee);

  if (listHas(project.managers, id)) return PROJECT_ROLE.MANAGER;
  if (listHas(project.teamLeads, id)) return PROJECT_ROLE.TEAM_LEAD;

  if (employee?.role === ROLES.MANAGER) return PROJECT_ROLE.MANAGER;
  if (employee?.role === ROLES.TEAM_LEAD) return PROJECT_ROLE.TEAM_LEAD;

  return PROJECT_ROLE.MEMBER;
};

/** True when the employee leads the project as a manager or a team lead. */
export const isProjectLead = (project, employee) =>
  projectRoleFor(project, employee) !== PROJECT_ROLE.MEMBER;

/**
 * Seniority of a project role as an index into `ROLE_HIERARCHY` — lower is more
 * senior. `PROJECT_ROLE.MEMBER` is the project-scoped spelling of
 * `ROLES.TEAM_MEMBER`, so it maps onto the same rung.
 */
export const projectRoleRank = (projectRole) =>
  ROLE_HIERARCHY.indexOf(
    projectRole === PROJECT_ROLE.MEMBER ? ROLES.TEAM_MEMBER : projectRole,
  );

/**
 * True when `actor` may hand a task to `target` on this project.
 *
 * Assignment runs strictly downhill: a manager can assign to team leads and
 * members, a team lead only to members, and nobody to a peer or a superior.
 * Self-assignment is not covered here — anyone may file a task for themselves,
 * so callers short-circuit that case before asking.
 *
 * Both `actor` and `target` must be employee documents; the ranking reads
 * `projectRoleFor`, which needs each one's organization role.
 */
export const canAssignTaskTo = (project, actor, target) =>
  projectRoleRank(projectRoleFor(project, target)) >
  projectRoleRank(projectRoleFor(project, actor));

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

  const isTeamLead = workflow.approverRole === APPROVER_ROLE.TEAM_LEAD;
  const roleField = isTeamLead ? "teamLeads" : "managers";
  const candidates = project[roleField] || [];
  if (candidates.length) return candidates.map((c) => c._id || c);

  // Nobody is explicitly appointed on this project. Mirror `projectRoleFor`:
  // members who hold the role organization-wide lead the project too, so they
  // are the approvers.
  const targetRole = isTeamLead ? ROLES.TEAM_LEAD : ROLES.MANAGER;
  const membersWithRole = await Employee.find({
    _id: { $in: project.members || [] },
    organizationId: project.organizationId,
    role: targetRole,
    status: EMPLOYEE_STATUS.ACTIVE,
  }).select("_id");
  if (membersWithRole.length) return membersWithRole.map((m) => m._id);

  // Still nobody — fall back to any active manager in the organization, then
  // to admin review.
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
    String(task.createdBy?.id) === actorId &&
    task.createdByModel === "Employee"
  ) {
    return true;
  }
  if (!project) return false;
  return isProjectLead(project, actor);
};
