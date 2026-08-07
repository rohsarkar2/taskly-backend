import mongoose from "mongoose";

const commentSchema = new mongoose.Schema(
  {
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
      index: true,
    },
    taskId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Task",
      required: true,
      index: true,
    },
    // Set when the comment is a reply; top-level comments leave this null.
    parentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Comment",
      default: null,
      index: true,
    },
    content: { type: String, required: true, trim: true },
    authorId: {
      type: mongoose.Schema.Types.ObjectId,
      refPath: "authorModel",
      required: true,
    },
    authorModel: {
      type: String,
      enum: ["Admin", "Employee"],
      required: true,
    },
    authorName: { type: String, required: true },
    // Employees referenced with @mention in the body.
    mentions: [{ type: mongoose.Schema.Types.ObjectId, ref: "Employee" }],
    replyCount: { type: Number, default: 0 },
    isEdited: { type: Boolean, default: false },
    isDeleted: { type: Boolean, default: false },
  },
  { timestamps: true },
);

commentSchema.index({ taskId: 1, parentId: 1, createdAt: 1 });

export const Comment = mongoose.model("Comment", commentSchema);
export default Comment;
