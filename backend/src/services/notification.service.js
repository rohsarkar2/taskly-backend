import { Notification } from "../models/notification.model.js";

/**
 * Creates one in-app notification.
 *
 * Push and email delivery are stubbed behind `deliverExternal` so the transport
 * can be swapped in later without touching any controller.
 */
export const notify = async ({
  organizationId,
  recipientId,
  recipientModel = "Employee",
  type,
  title,
  message,
  entityType = null,
  entityId = null,
  meta = {},
}) => {
  if (!recipientId) return null;
  try {
    const notification = await Notification.create({
      organizationId,
      recipientId,
      recipientModel,
      type,
      title,
      message,
      entityType,
      entityId,
      meta,
    });
    await deliverExternal(notification);
    return notification;
  } catch (err) {
    console.error(`Failed to create notification "${type}": ${err.message}`);
    return null;
  }
};

/**
 * Fans a single notification out to many recipients, skipping duplicates and
 * any recipient listed in `exclude` (normally the actor themselves).
 */
export const notifyMany = async ({ recipientIds = [], exclude = [], ...rest }) => {
  const excluded = new Set(exclude.filter(Boolean).map((id) => String(id)));
  const unique = [
    ...new Set(recipientIds.filter(Boolean).map((id) => String(id))),
  ].filter((id) => !excluded.has(id));

  return Promise.all(unique.map((recipientId) => notify({ ...rest, recipientId })));
};

/**
 * Placeholder for push / email delivery. Intentionally a no-op today.
 */
const deliverExternal = async (_notification) => {
  // TODO: integrate FCM/APNs push and transactional email here.
  return null;
};
