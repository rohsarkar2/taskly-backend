import mongoose from "mongoose";

const activityLogSchema = new mongoose.Schema(
  {
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
      index: true,
    },
    action: { type: String, required: true, index: true },
    description: { type: String, required: true },
    actorId: { type: mongoose.Schema.Types.ObjectId, default: null },
    actorModel: { type: String, enum: ["Admin", "Employee", "System"], default: "System" },
    actorName: { type: String, default: "System" },
    entityType: {
      type: String,
      enum: ["task", "project", "employee", "organization", "report", "comment", null],
      default: null,
      index: true,
    },
    entityId: { type: mongoose.Schema.Types.ObjectId, default: null },
    meta: { type: mongoose.Schema.Types.Mixed, default: {} },
    ipAddress: { type: String, default: null },
  },
  { timestamps: true },
);

activityLogSchema.index({ organizationId: 1, createdAt: -1 });

export const ActivityLog = mongoose.model("ActivityLog", activityLogSchema);
export default ActivityLog;
