import mongoose from "mongoose";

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
    },
    organizationSize: {
      type: String,
      enum: ["Small-Team", "Medium-Team", "Large-Team", "Enterprise"],
      default: "Small-Team",
    },
    adminId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: false,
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
