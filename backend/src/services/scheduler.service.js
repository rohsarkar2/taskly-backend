import { Task } from "../models/task.model.js";
import { Project } from "../models/project.model.js";
import { Organization } from "../models/organization.model.js";
import { notify, notifyMany } from "./notification.service.js";
import { NOTIFICATION_TYPE, TASK_STATUS } from "../config/constant.js";

const HOUR_MS = 60 * 60 * 1000;

const CLOSED = [TASK_STATUS.COMPLETED, TASK_STATUS.CANCELLED, TASK_STATUS.REJECTED];

/**
 * Notifies assignees about tasks falling due within the next 24 hours.
 *
 * `deadlineReminderSentAt` is not tracked, so the sweep runs once per interval
 * and uses a 24-hour window aligned to that interval to avoid duplicates.
 */
export const sendDeadlineReminders = async () => {
  const now = new Date();
  const soon = new Date(now.getTime() + 24 * HOUR_MS);

  const tasks = await Task.find({
    isDeleted: false,
    assignee: { $ne: null },
    dueDate: { $gte: now, $lte: soon },
    status: { $nin: CLOSED },
  }).select("title assignee organizationId dueDate");

  const orgIds = [...new Set(tasks.map((t) => String(t.organizationId)))];
  const orgs = await Organization.find({ _id: { $in: orgIds } }).select(
    "notificationSettings",
  );
  const remindersEnabled = new Set(
    orgs
      .filter((o) => o.notificationSettings?.projectDeadlineReminders !== false)
      .map((o) => String(o._id)),
  );

  await Promise.all(
    tasks
      .filter((task) => remindersEnabled.has(String(task.organizationId)))
      .map((task) =>
        notify({
          organizationId: task.organizationId,
          recipientId: task.assignee,
          recipientModel: "Employee",
          type: NOTIFICATION_TYPE.DEADLINE_APPROACHING,
          title: "Deadline approaching",
          message: `"${task.title}" is due on ${task.dueDate.toISOString().slice(0, 10)}.`,
          entityType: "task",
          entityId: task._id,
        }),
      ),
  );

  return tasks.length;
};

/** Notifies assignees about tasks that have just become overdue. */
export const sendOverdueAlerts = async () => {
  const now = new Date();
  const windowStart = new Date(now.getTime() - 24 * HOUR_MS);

  const tasks = await Task.find({
    isDeleted: false,
    assignee: { $ne: null },
    dueDate: { $gte: windowStart, $lt: now },
    status: { $nin: CLOSED },
  }).select("title assignee organizationId dueDate");

  const orgIds = [...new Set(tasks.map((t) => String(t.organizationId)))];
  const orgs = await Organization.find({ _id: { $in: orgIds } }).select(
    "notificationSettings",
  );
  const alertsEnabled = new Set(
    orgs
      .filter((o) => o.notificationSettings?.overdueTasks !== false)
      .map((o) => String(o._id)),
  );

  await Promise.all(
    tasks
      .filter((task) => alertsEnabled.has(String(task.organizationId)))
      .map((task) =>
        notify({
          organizationId: task.organizationId,
          recipientId: task.assignee,
          recipientModel: "Employee",
          type: NOTIFICATION_TYPE.TASK_OVERDUE,
          title: "Task overdue",
          message: `"${task.title}" passed its due date and is still open.`,
          entityType: "task",
          entityId: task._id,
        }),
      ),
  );

  return tasks.length;
};

/** Warns project members when a project's end date is within three days. */
export const sendProjectDeadlineReminders = async () => {
  const now = new Date();
  const soon = new Date(now.getTime() + 3 * 24 * HOUR_MS);

  const projects = await Project.find({
    status: "active",
    endDate: { $gte: now, $lte: soon },
  }).select("name members organizationId endDate");

  await Promise.all(
    projects.map((project) =>
      notifyMany({
        organizationId: project.organizationId,
        recipientIds: project.members,
        recipientModel: "Employee",
        type: NOTIFICATION_TYPE.DEADLINE_APPROACHING,
        title: "Project deadline approaching",
        message: `"${project.name}" is scheduled to end on ${project.endDate.toISOString().slice(0, 10)}.`,
        entityType: "project",
        entityId: project._id,
      }),
    ),
  );

  return projects.length;
};

/**
 * Starts the background reminder sweeps.
 *
 * Set `DISABLE_SCHEDULERS=true` to skip them — useful when running several
 * instances, where only one should send reminders.
 */
export const startSchedulers = () => {
  if (String(process.env.DISABLE_SCHEDULERS) === "true") {
    console.log("Schedulers disabled via DISABLE_SCHEDULERS");
    return null;
  }

  const intervalHours = Number(process.env.REMINDER_INTERVAL_HOURS) || 24;

  const run = async () => {
    try {
      const [deadlines, overdue, projectDeadlines] = await Promise.all([
        sendDeadlineReminders(),
        sendOverdueAlerts(),
        sendProjectDeadlineReminders(),
      ]);
      console.log(
        `Reminder sweep: ${deadlines} due soon, ${overdue} overdue, ${projectDeadlines} project deadlines`,
      );
    } catch (err) {
      console.error(`Reminder sweep failed: ${err.message}`);
    }
  };

  // `unref` so the timer never keeps the process alive on shutdown.
  const timer = setInterval(run, intervalHours * HOUR_MS);
  timer.unref();
  return timer;
};
