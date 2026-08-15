import mongoose from "mongoose";
import {
  APPROVAL_STAGE,
  APPROVAL_STAGES,
  TASK_STATUS,
  TASK_STATUSES,
  TASK_PRIORITY,
  TASK_PRIORITIES,
} from "../config/constant.js";

const attachmentSchema = new mongoose.Schema(
  {
    fileName: { type: String, required: true },
    originalName: { type: String, required: true },
    url: { type: String, required: true },
    // Cloudinary handle, needed to delete the remote asset. Null for files
    // written by the local-disk fallback.
    publicId: { type: String, default: null },
    mimeType: { type: String },
    size: { type: Number },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId },
    uploadedByModel: { type: String, enum: ["Admin", "Employee"] },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: true },
);

/**
 * Denormalized snapshot of whoever created the record. Carrying the name and
 * role inline lets a client render "created by" without populating, at the cost
 * of going stale if the person is later renamed or their role changes — `id` is
 * the durable half, so read through it when currency matters.
 */
export const creatorSchema = new mongoose.Schema(
  {
    id: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true,
    },
    name: { type: String, required: true },
    role: { type: String, default: null },
  },
  { _id: false },
);

/**
 * Immutable audit trail rendered as the task's activity timeline.
 */
const timelineEntrySchema = new mongoose.Schema(
  {
    action: { type: String, required: true },
    message: { type: String, required: true },
    actorId: { type: mongoose.Schema.Types.ObjectId },
    actorModel: { type: String, enum: ["Admin", "Employee"] },
    actorName: { type: String },
    meta: { type: mongoose.Schema.Types.Mixed, default: {} },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true },
);

const taskSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    description: { type: String, trim: true, default: null },
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
      index: true,
    },
    projectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Project",
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: TASK_STATUSES,
      default: TASK_STATUS.PENDING,
      index: true,
    },
    priority: {
      type: String,
      enum: TASK_PRIORITIES,
      default: TASK_PRIORITY.MEDIUM,
      index: true,
    },
    assignee: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Employee",
      default: null,
      index: true,
    },
    // Set when the assignee explicitly accepts the assignment.
    assignmentAcceptedAt: { type: Date, default: null },
    createdBy: { type: creatorSchema, required: true },
    createdByModel: {
      type: String,
      enum: ["Admin", "Employee"],
      required: true,
    },

    dueDate: { type: Date, default: null, index: true },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    estimatedHours: { type: Number, default: null },
    actualHours: { type: Number, default: null },

    // Approval workflow
    requiresApproval: { type: Boolean, default: false },
    // Which gate a `pending_approval` task is waiting on. Null when no review
    // is outstanding.
    approvalStage: {
      type: String,
      enum: [...APPROVAL_STAGES, null],
      default: null,
      index: true,
    },
    submittedAt: { type: Date, default: null },
    approvers: [{ type: mongoose.Schema.Types.ObjectId, ref: "Employee" }],
    reviewedBy: { type: mongoose.Schema.Types.ObjectId },
    reviewedByModel: { type: String, enum: ["Admin", "Employee"] },
    reviewedAt: { type: Date, default: null },
    reviewComments: { type: String, default: null },

    attachments: [attachmentSchema],
    tags: [{ type: String, trim: true }],
    timeline: [timelineEntrySchema],
    commentCount: { type: Number, default: 0 },
    isDeleted: { type: Boolean, default: false, index: true },
  },
  { timestamps: true },
);

taskSchema.index({ organizationId: 1, status: 1 });
taskSchema.index({ organizationId: 1, projectId: 1, status: 1 });
taskSchema.index({ assignee: 1, status: 1 });
taskSchema.index({ title: "text", description: "text" });

/** True when the task is past due and not in a terminal state. */
taskSchema.virtual("isOverdue").get(function () {
  if (!this.dueDate) return false;
  const notRunning = [
    TASK_STATUS.COMPLETED,
    TASK_STATUS.CANCELLED,
    TASK_STATUS.REJECTED,
  ];
  // A task still awaiting approval to start has not begun, so its due date is
  // not yet ticking.
  if (this.approvalStage === APPROVAL_STAGE.CREATION) return false;
  return !notRunning.includes(this.status) && this.dueDate < new Date();
});

taskSchema.set("toJSON", { virtuals: true });
taskSchema.set("toObject", { virtuals: true });

/**
 * Appends an entry to the task's activity timeline. Callers still need to save.
 */
taskSchema.methods.addTimelineEntry = function (
  action,
  message,
  actor,
  meta = {},
) {
  this.timeline.push({
    action,
    message,
    actorId: actor?._id || null,
    actorModel: actor?.userType === "admin" ? "Admin" : "Employee",
    actorName: actor?.name || "System",
    meta,
  });
  return this;
};

export const Task = mongoose.model("Task", taskSchema);
export default Task;
