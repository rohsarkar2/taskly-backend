import mongoose from "mongoose";
import { creatorSchema } from "./task.model.js";
import {
  APPROVER_ROLE,
  PROJECT_STATUS,
  PROJECT_STATUSES,
  TASK_PRIORITY,
  TASK_PRIORITIES,
} from "../config/constant.js";

const projectWorkflowSchema = new mongoose.Schema(
  {
    // `null` means "inherit the organization's workflow setting".
    requireTaskApproval: { type: Boolean, default: null },
    approverRole: {
      type: String,
      enum: [...Object.values(APPROVER_ROLE), null],
      default: null,
    },
    // Explicit approvers take precedence over `approverRole`.
    approvers: [
      { type: mongoose.Schema.Types.ObjectId, ref: "Employee" },
    ],
    defaultPriority: {
      type: String,
      enum: [...TASK_PRIORITIES, null],
      default: null,
    },
    allowMemberTaskCreation: { type: Boolean, default: true },
    allowMemberTaskDeletion: { type: Boolean, default: null },
    autoCompleteOnAllTasksDone: { type: Boolean, default: false },
  },
  { _id: false },
);

const documentSchema = new mongoose.Schema(
  {
    fileName: { type: String, required: true },
    originalName: { type: String, required: true },
    url: { type: String, required: true },
    // Cloudinary handle, needed to delete the remote asset. Null for files
    // written by the local-disk fallback.
    publicId: { type: String, default: null },
    mimeType: { type: String },
    size: { type: Number },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, refPath: "documents.uploadedByModel" },
    uploadedByModel: { type: String, enum: ["Admin", "Employee"] },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: true },
);

const projectSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    description: { type: String, trim: true, default: null },
    code: { type: String, trim: true, uppercase: true, default: null },
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: PROJECT_STATUSES,
      default: PROJECT_STATUS.ACTIVE,
      index: true,
    },
    priority: {
      type: String,
      enum: TASK_PRIORITIES,
      default: TASK_PRIORITY.MEDIUM,
    },
    startDate: { type: Date, default: null },
    endDate: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    archivedAt: { type: Date, default: null },

    // Membership. `managers` and `teamLeads` are also mirrored into `members`
    // so a single query answers "can this employee see the project?".
    managers: [{ type: mongoose.Schema.Types.ObjectId, ref: "Employee" }],
    teamLeads: [{ type: mongoose.Schema.Types.ObjectId, ref: "Employee" }],
    members: [
      { type: mongoose.Schema.Types.ObjectId, ref: "Employee", index: true },
    ],

    workflow: { type: projectWorkflowSchema, default: () => ({}) },
    documents: [documentSchema],
    tags: [{ type: String, trim: true }],

    createdBy: { type: creatorSchema, default: null },
    createdByModel: { type: String, enum: ["Admin", "Employee"], default: "Admin" },
  },
  { timestamps: true },
);

projectSchema.index({ organizationId: 1, status: 1 });
projectSchema.index({ organizationId: 1, name: 1 });

/**
 * True when the employee is attached to the project in any capacity.
 */
projectSchema.methods.hasMember = function (employeeId) {
  const id = String(employeeId);
  return [...this.members, ...this.managers, ...this.teamLeads].some(
    (m) => String(m?._id || m) === id,
  );
};

/** Keeps `members` a superset of managers and team leads. */
projectSchema.methods.syncMembers = function () {
  const all = [...this.members, ...this.managers, ...this.teamLeads].map((m) =>
    String(m?._id || m),
  );
  this.members = [...new Set(all)].map(
    (id) => new mongoose.Types.ObjectId(id),
  );
  return this;
};

export const Project = mongoose.model("Project", projectSchema);
export default Project;
