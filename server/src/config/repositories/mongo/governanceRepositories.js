// server/src/config/repositories/mongo/governanceRepositories.js
// Layer 4 MongoDB Repositories (#15 notifications, #16 feedback, #17 audit_logs)

const {
  Notification,
  Feedback,
  AuditLog,
} = require("./models/analyticsAndGovernanceModels");
const { mapMongoError } = require("./mongoErrors");
const {
  ensureMongoConnected,
  requireCourseId,
  toObjectId,
  toQueryObjectId,
  optionalIdToMongoDoc,
  toPlainDto,
  buildSessionOption,
  sanitizeUpdatePatch,
  executeLeanList,
} = require("./mongoMappers");

class NotificationRepository {
  async listByUser(userId, { unreadOnly = false, limit = 50, offset = 0 } = {}, options = {}) {
    ensureMongoConnected("notifications.listByUser");
    const userOid = toQueryObjectId(userId);
    if (!userOid) return [];

    const query = { userId: userOid };
    if (unreadOnly) query.read = false;
    return executeLeanList(Notification, query, {
      sort: { createdAt: -1 },
      pagination: { limit, offset },
      session: options.session,
      operation: "notifications.listByUser",
    });
  }

  async findByDedupKey(dedupKey, options = {}) {
    ensureMongoConnected("notifications.findByDedupKey");
    if (!dedupKey || typeof dedupKey !== "string" || !dedupKey.trim()) return null;
    try {
      let q = Notification.findOne({ dedupKey: dedupKey.trim() });
      if (options.session) q = q.session(options.session);
      return toPlainDto(await q.lean().exec());
    } catch (err) {
      throw mapMongoError(err, "notifications.findByDedupKey");
    }
  }

  async create(notification, options = {}) {
    ensureMongoConnected("notifications.create");
    requireCourseId(notification && notification.courseId, "notifications.create");
    try {
      const payload = {
        ...(notification.id ? { _id: optionalIdToMongoDoc(notification.id) } : {}),
        userId: toObjectId(notification.userId, "userId"),
        courseId: toObjectId(notification.courseId, "courseId"),
        ...(notification.topicId ? { topicId: String(notification.topicId) } : {}),
        type: notification.type,
        title: notification.title,
        message: notification.message,
        read: Boolean(notification.read),
        ...(typeof notification.dedupKey === "string" && notification.dedupKey.trim()
          ? { dedupKey: notification.dedupKey.trim() }
          : {}),
        ...(notification.actionTarget !== undefined
          ? { actionTarget: notification.actionTarget }
          : {}),
        ...(notification.cooldownUntil
          ? { cooldownUntil: new Date(notification.cooldownUntil) }
          : {}),
        ...(notification.createdAt ? { createdAt: new Date(notification.createdAt) } : {}),
      };
      const [created] = await Notification.create([payload], buildSessionOption(options));
      return toPlainDto(created);
    } catch (err) {
      throw mapMongoError(err, "notifications.create");
    }
  }

  async createIdempotent(notification, options = {}) {
    ensureMongoConnected("notifications.createIdempotent");
    requireCourseId(notification && notification.courseId, "notifications.createIdempotent");
    const dedupKey =
      typeof notification.dedupKey === "string" && notification.dedupKey.trim()
        ? notification.dedupKey.trim()
        : null;
    if (dedupKey) {
      const existing = await this.findByDedupKey(dedupKey, options);
      if (existing) {
        return { created: false, notification: existing };
      }
    }
    try {
      const created = await this.create(notification, options);
      return { created: true, notification: created };
    } catch (err) {
      if (dedupKey && (err.statusCode === 409 || err.code === "CONFLICT")) {
        const existing = await this.findByDedupKey(dedupKey, options);
        if (existing) return { created: false, notification: existing };
      }
      throw err;
    }
  }

  async markRead(notificationId, userId, options = {}) {
    ensureMongoConnected("notifications.markRead");
    const notifOid = toQueryObjectId(notificationId);
    const userOid = toQueryObjectId(userId);
    if (!notifOid || !userOid) return null;
    try {
      const updated = await Notification.findOneAndUpdate(
        { _id: notifOid, userId: userOid },
        { $set: { read: true } },
        { returnDocument: "after", runValidators: true, ...buildSessionOption(options) }
      )
        .lean()
        .exec();
      return toPlainDto(updated);
    } catch (err) {
      throw mapMongoError(err, "notifications.markRead");
    }
  }

  async markAllRead(userId, options = {}) {
    ensureMongoConnected("notifications.markAllRead");
    const userOid = toQueryObjectId(userId);
    if (!userOid) return { updatedCount: 0 };
    try {
      const res = await Notification.updateMany(
        { userId: userOid, read: false },
        { $set: { read: true } },
        buildSessionOption(options)
      ).exec();
      return { updatedCount: Number(res.modifiedCount || 0) };
    } catch (err) {
      throw mapMongoError(err, "notifications.markAllRead");
    }
  }
}

class FeedbackRepository {
  async listByCourse(courseId, { status = null, limit, offset } = {}, options = {}) {
    requireCourseId(courseId, "feedback.listByCourse");
    ensureMongoConnected("feedback.listByCourse");
    const courseOid = toQueryObjectId(courseId);
    if (!courseOid) return [];

    const query = { courseId: courseOid };
    if (status) query.status = String(status);
    return executeLeanList(Feedback, query, {
      sort: { createdAt: -1 },
      pagination: { limit, offset },
      session: options.session,
      operation: "feedback.listByCourse",
    });
  }

  async findById(feedbackId, courseId, options = {}) {
    requireCourseId(courseId, "feedback.findById");
    ensureMongoConnected("feedback.findById");
    const fbOid = toQueryObjectId(feedbackId);
    const courseOid = toQueryObjectId(courseId);
    if (!fbOid || !courseOid) return null;
    try {
      let q = Feedback.findOne({ _id: fbOid, courseId: courseOid });
      if (options.session) q = q.session(options.session);
      return toPlainDto(await q.lean().exec());
    } catch (err) {
      throw mapMongoError(err, "feedback.findById");
    }
  }

  async create(item, options = {}) {
    ensureMongoConnected("feedback.create");
    requireCourseId(item && item.courseId, "feedback.create");
    try {
      const payload = {
        ...(item.id ? { _id: optionalIdToMongoDoc(item.id) } : {}),
        courseId: toObjectId(item.courseId, "courseId"),
        targetType: item.targetType,
        targetId: String(item.targetId),
        studentId: toObjectId(item.studentId, "studentId"),
        rating: item.rating,
        reason: item.reason || "",
        excerpt: item.excerpt || "",
        status: item.status || "PENDING",
        teacherNote: item.teacherNote || "",
        reviewedBy: item.reviewedBy ? toObjectId(item.reviewedBy, "reviewedBy") : null,
        reviewedAt: item.reviewedAt ? new Date(item.reviewedAt) : null,
        ...(item.createdAt ? { createdAt: new Date(item.createdAt) } : {}),
      };
      const [created] = await Feedback.create([payload], buildSessionOption(options));
      return toPlainDto(created);
    } catch (err) {
      throw mapMongoError(err, "feedback.create");
    }
  }

  async update(feedbackId, courseId, patch = {}, options = {}) {
    requireCourseId(courseId, "feedback.update");
    ensureMongoConnected("feedback.update");
    const fbOid = toQueryObjectId(feedbackId);
    const courseOid = toQueryObjectId(courseId);
    if (!fbOid || !courseOid) return null;
    try {
      const safePatch = sanitizeUpdatePatch(patch, ["courseId"]);
      if (safePatch.reviewedBy !== undefined && safePatch.reviewedBy !== null) {
        safePatch.reviewedBy = toObjectId(safePatch.reviewedBy, "reviewedBy");
      }
      if (safePatch.reviewedAt) safePatch.reviewedAt = new Date(safePatch.reviewedAt);
      const updated = await Feedback.findOneAndUpdate(
        { _id: fbOid, courseId: courseOid },
        { $set: safePatch },
        { returnDocument: "after", runValidators: true, ...buildSessionOption(options) }
      )
        .lean()
        .exec();
      return toPlainDto(updated);
    } catch (err) {
      throw mapMongoError(err, "feedback.update");
    }
  }
}

class AuditLogRepository {
  async list(limit = 50, { action = null, courseId = null, offset = 0 } = {}, options = {}) {
    ensureMongoConnected("auditLogs.list");
    const query = {};
    if (action) query.action = String(action);
    if (courseId) {
      const courseOid = toQueryObjectId(courseId);
      if (!courseOid) return [];
      query.courseId = courseOid;
    }
    return executeLeanList(AuditLog, query, {
      sort: { createdAt: -1 },
      pagination: { limit, offset },
      session: options.session,
      operation: "auditLogs.list",
    });
  }

  async create(entry, options = {}) {
    ensureMongoConnected("auditLogs.create");
    try {
      const courseOid =
        entry.courseId && toQueryObjectId(entry.courseId)
          ? toObjectId(entry.courseId, "courseId")
          : entry.details && entry.details.courseId && toQueryObjectId(entry.details.courseId)
          ? toObjectId(entry.details.courseId, "courseId")
          : null;
      const actorOid =
        entry.actorId && toQueryObjectId(entry.actorId)
          ? toObjectId(entry.actorId, "actorId")
          : null;

      const payload = {
        ...(entry.id ? { _id: optionalIdToMongoDoc(entry.id) } : {}),
        action: entry.action,
        actorId: actorOid,
        targetId: entry.targetId ? String(entry.targetId) : null,
        courseId: courseOid,
        ...(entry.outcome ? { outcome: entry.outcome } : {}),
        details: entry.details || {},
        ...(entry.createdAt ? { createdAt: new Date(entry.createdAt) } : {}),
      };
      const [created] = await AuditLog.create([payload], buildSessionOption(options));
      return toPlainDto(created);
    } catch (err) {
      throw mapMongoError(err, "auditLogs.create");
    }
  }
}

module.exports = {
  NotificationRepository,
  FeedbackRepository,
  AuditLogRepository,
};
