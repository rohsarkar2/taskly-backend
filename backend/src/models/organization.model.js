import mongoose from "mongoose";
import { APPROVER_ROLE, TASK_PRIORITY } from "../config/constant.js";

const workflowSettingsSchema = new mongoose.Schema(
  {
    // When true, a task moves to `pending_approval` instead of `completed`
    // when the assignee marks it done.
    requireTaskApproval: { type: Boolean, default: true },
    // Default approver role for projects that do not override it.
    defaultApproverRole: {
      type: String,
      enum: Object.values(APPROVER_ROLE),
      default: APPROVER_ROLE.MANAGER,
    },
    defaultTaskPriority: {
      type: String,
      enum: Object.values(TASK_PRIORITY),
      default: TASK_PRIORITY.MEDIUM,
    },
    allowEmployeeTaskCreation: { type: Boolean, default: true },
    allowEmployeeTaskDeletion: { type: Boolean, default: false },
    autoApproveEmployeeRegistration: { type: Boolean, default: false },
  },
  { _id: false },
);

const securitySettingsSchema = new mongoose.Schema(
  {
    passwordPolicy: {
      minLength: { type: Number, default: 6, min: 6, max: 64 },
      requireUppercase: { type: Boolean, default: false },
      requireLowercase: { type: Boolean, default: false },
      requireNumber: { type: Boolean, default: false },
      requireSpecialChar: { type: Boolean, default: false },
    },
    // Minutes of inactivity before a session is considered stale by clients.
    sessionTimeoutMinutes: { type: Number, default: 60 * 24 * 7, min: 5 },
    enforceSingleSession: { type: Boolean, default: false },
  },
  { _id: false },
);

const notificationSettingsSchema = new mongoose.Schema(
  {
    employeeRegistration: { type: Boolean, default: true },
    taskApprovalRequests: { type: Boolean, default: true },
    projectDeadlineReminders: { type: Boolean, default: true },
    overdueTasks: { type: Boolean, default: true },
    projectCompletion: { type: Boolean, default: true },
    reportGeneration: { type: Boolean, default: true },
    emailNotifications: { type: Boolean, default: false },
    pushNotifications: { type: Boolean, default: true },
  },
  { _id: false },
);

const organizationSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    uniqueOrganizationId: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      index: true,
    },
    organizationSize: {
      type: String,
      enum: ["Small-Team", "Medium-Team", "Large-Team", "Enterprise"],
      default: "Small-Team",
    },
    adminId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      required: false,
    },
    // Profile
    logo: { type: String, default: null },
    industry: { type: String, trim: true, default: null },
    website: { type: String, trim: true, default: null },
    contactEmail: { type: String, trim: true, lowercase: true, default: null },
    contactPhone: { type: String, trim: true, default: null },
    address: { type: String, trim: true, default: null },
    description: { type: String, trim: true, default: null },

    // Working schedule
    timezone: { type: String, default: "UTC" },
    workingDays: {
      type: [String],
      enum: [
        "monday",
        "tuesday",
        "wednesday",
        "thursday",
        "friday",
        "saturday",
        "sunday",
      ],
      default: ["monday", "tuesday", "wednesday", "thursday", "friday"],
    },
    workingHours: {
      start: { type: String, default: "09:00" },
      end: { type: String, default: "18:00" },
    },

    // Settings groups
    workflowSettings: { type: workflowSettingsSchema, default: () => ({}) },
    securitySettings: { type: securitySettingsSchema, default: () => ({}) },
    notificationSettings: {
      type: notificationSettingsSchema,
      default: () => ({}),
    },

    employeeCount: {
      type: Number,
      default: 0,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  },
);

export const Organization = mongoose.model("Organization", organizationSchema);
export default Organization;
