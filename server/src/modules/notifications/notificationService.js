// server/src/modules/notifications/notificationService.js
// Layer 3: Reminder and Alert domain service (FR-20, FR-23)

const { NotFoundError } = require("../../models/domainErrors");

async function listNotificationsForUser(user, repos) {
  const items = await repos.notifications.listByUser(user.id);
  return [...items].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

async function markAsRead(notificationId, user, repos) {
  const updated = await repos.notifications.markRead(notificationId, user.id);
  if (!updated) {
    throw new NotFoundError("Notification not found");
  }
  return updated;
}

async function createNotification(
  { userId, courseId, type = "REVISION_REMINDER", title, message },
  repos
) {
  return repos.notifications.create({
    ...(repos.driver === "mongo"
      ? {}
      : { id: `notif-${Date.now()}-${Math.floor(Math.random() * 1000)}` }),
    userId,
    courseId,
    type,
    title,
    message,
    read: false,
    createdAt: new Date().toISOString(),
  });
}

module.exports = {
  listNotificationsForUser,
  markAsRead,
  createNotification,
};

