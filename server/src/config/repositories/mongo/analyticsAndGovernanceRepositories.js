// server/src/config/repositories/mongo/analyticsAndGovernanceRepositories.js
// Layer 4 MongoDB Repositories (#12 activities, #13 mastery_records, #14 recommendations, #15 notifications, #16 feedback, #17 audit_logs)

const {
  Activity,
  MasteryRecord,
  Recommendation,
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
  resolvePagination,
  buildDateRangeFilter,
} = require("./mongoMappers");

class ActivityRepository {
  async listByStudentAndCourse(
    studentId,
    courseId,
    { topicId = null, type = null, since = null, fromDate = null, toDate = null, limit, offset } = {},
    options = {}
  ) {
    requireCourseId(courseId, "activities.listByStudentAndCourse");
    ensureMongoConnected("activities.listByStudentAndCourse");
    const studentOid = toQueryObjectId(studentId);
    const courseOid = toQueryObjectId(courseId);
    if (!studentOid || !courseOid) return [];
    try {
      const query = { courseId: courseOid, studentId: studentOid };
      if (topicId) query.topicId = String(topicId);
      if (type) query.type = String(type);
      const dateRange = buildDateRangeFilter({ since, fromDate, toDate });
      if (dateRange) query.createdAt = dateRange;

      const page = resolvePagination({ limit, offset });
      let q = Activity.find(query).sort({ createdAt: -1 });
      if (page.offset) q = q.skip(page.offset);
      if (page.limit) q = q.limit(page.limit);
      if (options.session) q = q.session(options.session);
      const docs = await q.lean().exec();
      return docs.map((d) => toPlainDto(d));
    } catch (err) {
      throw mapMongoError(err, "activities.listByStudentAndCourse");
    }
  }

  async countByStudentAndCourse(
    studentId,
    courseId,
    { topicId = null, type = null, since = null } = {},
    options = {}
  ) {
    requireCourseId(courseId, "activities.countByStudentAndCourse");
    ensureMongoConnected("activities.countByStudentAndCourse");
    const studentOid = toQueryObjectId(studentId);
    const courseOid = toQueryObjectId(courseId);
    if (!studentOid || !courseOid) return 0;
    try {
      const query = { courseId: courseOid, studentId: studentOid };
      if (topicId) query.topicId = String(topicId);
      if (type) query.type = String(type);
      if (since) query.createdAt = { $gte: new Date(since) };
      let q = Activity.countDocuments(query);
      if (options.session) q = q.session(options.session);
      return await q.exec();
    } catch (err) {
      throw mapMongoError(err, "activities.countByStudentAndCourse");
    }
  }

  async findRecentRead(
    { studentId, courseId, topicId, materialId = null, sinceDate },
    options = {}
  ) {
    requireCourseId(courseId, "activities.findRecentRead");
    ensureMongoConnected("activities.findRecentRead");
    const studentOid = toQueryObjectId(studentId);
    const courseOid = toQueryObjectId(courseId);
    if (!studentOid || !courseOid || !topicId) return null;
    try {
      const query = {
        courseId: courseOid,
        studentId: studentOid,
        topicId: String(topicId),
        type: "MATERIAL_READ",
        createdAt: { $gte: sinceDate instanceof Date ? sinceDate : new Date(sinceDate) },
      };
      if (materialId) {
        const matOid = toQueryObjectId(materialId);
        if (!matOid) return null;
        query.materialId = matOid;
      } else {
        query.materialId = null;
      }
      let q = Activity.findOne(query).sort({ createdAt: -1 });
      if (options.session) q = q.session(options.session);
      const doc = await q.lean().exec();
      return toPlainDto(doc);
    } catch (err) {
      throw mapMongoError(err, "activities.findRecentRead");
    }
  }

  async listByCourse(
    courseId,
    { topicId = null, studentId = null, type = null, since = null, fromDate = null, toDate = null, limit, offset } = {},
    options = {}
  ) {
    requireCourseId(courseId, "activities.listByCourse");
    ensureMongoConnected("activities.listByCourse");
    const courseOid = toQueryObjectId(courseId);
    if (!courseOid) return [];
    try {
      const query = { courseId: courseOid };
      if (topicId) query.topicId = String(topicId);
      if (type) query.type = String(type);
      if (studentId) {
        const studentOid = toQueryObjectId(studentId);
        if (!studentOid) return [];
        query.studentId = studentOid;
      }
      const dateRange = buildDateRangeFilter({ since, fromDate, toDate });
      if (dateRange) query.createdAt = dateRange;

      const page = resolvePagination({ limit, offset });
      let q = Activity.find(query).sort({ createdAt: -1 });
      if (page.offset) q = q.skip(page.offset);
      if (page.limit) q = q.limit(page.limit);
      if (options.session) q = q.session(options.session);
      const docs = await q.lean().exec();
      return docs.map((d) => toPlainDto(d));
    } catch (err) {
      throw mapMongoError(err, "activities.listByCourse");
    }
  }

  async create(activity, options = {}) {
    ensureMongoConnected("activities.create");
    requireCourseId(activity && activity.courseId, "activities.create");
    try {
      const payload = {
        ...(activity.id ? { _id: optionalIdToMongoDoc(activity.id) } : {}),
        studentId: toObjectId(activity.studentId, "studentId"),
        courseId: toObjectId(activity.courseId, "courseId"),
        topicId: activity.topicId,
        type: activity.type,
        ...(activity.materialId
          ? { materialId: toObjectId(activity.materialId, "materialId") }
          : {}),
        ...(activity.attemptId
          ? { attemptId: toObjectId(activity.attemptId, "attemptId") }
          : {}),
        ...(activity.interactionKind ? { interactionKind: activity.interactionKind } : {}),
        ...(activity.mode ? { mode: activity.mode } : {}),
        ...(activity.difficulty ? { difficulty: activity.difficulty } : {}),
        ...(activity.correctCount !== undefined
          ? { correctCount: Number(activity.correctCount) }
          : {}),
        ...(activity.totalQuestions !== undefined
          ? { totalQuestions: Number(activity.totalQuestions) }
          : {}),
        ...(activity.scorePercent !== undefined
          ? { scorePercent: Number(activity.scorePercent) }
          : {}),
        ...(activity.question !== undefined ? { question: activity.question } : {}),
        ...(activity.createdAt ? { createdAt: new Date(activity.createdAt) } : {}),
      };
      const [created] = await Activity.create([payload], buildSessionOption(options));
      return toPlainDto(created);
    } catch (err) {
      throw mapMongoError(err, "activities.create");
    }
  }
}

class MasteryRecordRepository {
  async listByStudentAndCourse(studentId, courseId, filterOrOpts = {}, options = {}) {
    requireCourseId(courseId, "masteryRecords.listByStudentAndCourse");
    ensureMongoConnected("masteryRecords.listByStudentAndCourse");
    const studentOid = toQueryObjectId(studentId);
    const courseOid = toQueryObjectId(courseId);
    if (!studentOid || !courseOid) return [];
    try {
      const page = resolvePagination(filterOrOpts);
      let q = MasteryRecord.find({ courseId: courseOid, studentId: studentOid }).sort({
        topicId: 1,
      });
      if (page.offset) q = q.skip(page.offset);
      if (page.limit) q = q.limit(page.limit);
      const session = options.session || filterOrOpts.session;
      if (session) q = q.session(session);
      const docs = await q.lean().exec();
      return docs.map((d) => toPlainDto(d));
    } catch (err) {
      throw mapMongoError(err, "masteryRecords.listByStudentAndCourse");
    }
  }

  async listByCourse(courseId, { classification = null, limit, offset } = {}, options = {}) {
    requireCourseId(courseId, "masteryRecords.listByCourse");
    ensureMongoConnected("masteryRecords.listByCourse");
    const courseOid = toQueryObjectId(courseId);
    if (!courseOid) return [];
    try {
      const query = { courseId: courseOid };
      if (classification) query.classification = String(classification);
      const page = resolvePagination({ limit, offset });
      let q = MasteryRecord.find(query).sort({ masteryScore: 1 });
      if (page.offset) q = q.skip(page.offset);
      if (page.limit) q = q.limit(page.limit);
      if (options.session) q = q.session(options.session);
      const docs = await q.lean().exec();
      return docs.map((d) => toPlainDto(d));
    } catch (err) {
      throw mapMongoError(err, "masteryRecords.listByCourse");
    }
  }

  async findByTopic(courseId, studentId, topicId, options = {}) {
    requireCourseId(courseId, "masteryRecords.findByTopic");
    ensureMongoConnected("masteryRecords.findByTopic");
    const courseOid = toQueryObjectId(courseId);
    const studentOid = toQueryObjectId(studentId);
    if (!courseOid || !studentOid || !topicId) return null;
    try {
      let q = MasteryRecord.findOne({
        courseId: courseOid,
        studentId: studentOid,
        topicId: String(topicId),
      });
      if (options.session) q = q.session(options.session);
      const doc = await q.lean().exec();
      return toPlainDto(doc);
    } catch (err) {
      throw mapMongoError(err, "masteryRecords.findByTopic");
    }
  }

  async upsert(record, options = {}) {
    ensureMongoConnected("masteryRecords.upsert");
    requireCourseId(record && record.courseId, "masteryRecords.upsert");
    try {
      const courseOid = toObjectId(record.courseId, "courseId");
      const studentOid = toObjectId(record.studentId, "studentId");
      const topicId = String(record.topicId);
      const updateFields = {
        masteryScore: Number(record.masteryScore),
        classification: record.classification,
        attemptsCount: Number(record.attemptsCount || 0),
        doubtCount: Number(record.doubtCount || 0),
        materialReads: Number(record.materialReads || 0),
        completed: Boolean(record.completed),
        formulaVersion: record.formulaVersion || "v2.0",
        ...(record.factorBreakdown !== undefined
          ? { factorBreakdown: record.factorBreakdown }
          : {}),
        ...(record.lastActivityAt
          ? { lastActivityAt: new Date(record.lastActivityAt) }
          : {}),
        computedAt: record.computedAt ? new Date(record.computedAt) : new Date(),
      };
      const updated = await MasteryRecord.findOneAndUpdate(
        { courseId: courseOid, studentId: studentOid, topicId },
        {
          $set: updateFields,
          $setOnInsert: { courseId: courseOid, studentId: studentOid, topicId },
        },
        {
          upsert: true,
          returnDocument: "after",
          runValidators: true,
          ...buildSessionOption(options),
        }
      )
        .lean()
        .exec();
      return toPlainDto(updated);
    } catch (err) {
      throw mapMongoError(err, "masteryRecords.upsert");
    }
  }
}

class RecommendationRepository {
  async listByStudentAndCourse(
    studentId,
    courseId,
    { severity = null, limit, offset } = {},
    options = {}
  ) {
    requireCourseId(courseId, "recommendations.listByStudentAndCourse");
    ensureMongoConnected("recommendations.listByStudentAndCourse");
    const studentOid = toQueryObjectId(studentId);
    const courseOid = toQueryObjectId(courseId);
    if (!studentOid || !courseOid) return [];
    try {
      const query = { courseId: courseOid, studentId: studentOid };
      if (severity) query.severity = String(severity);
      const page = resolvePagination({ limit, offset });
      let q = Recommendation.find(query).sort({ generatedAt: -1 });
      if (page.offset) q = q.skip(page.offset);
      if (page.limit) q = q.limit(page.limit);
      if (options.session) q = q.session(options.session);
      const docs = await q.lean().exec();
      return docs.map((d) => toPlainDto(d));
    } catch (err) {
      throw mapMongoError(err, "recommendations.listByStudentAndCourse");
    }
  }

  async create(recommendation, options = {}) {
    ensureMongoConnected("recommendations.create");
    requireCourseId(recommendation && recommendation.courseId, "recommendations.create");
    try {
      const payload = {
        ...(recommendation.id ? { _id: optionalIdToMongoDoc(recommendation.id) } : {}),
        courseId: toObjectId(recommendation.courseId, "courseId"),
        studentId: toObjectId(recommendation.studentId, "studentId"),
        topicId: recommendation.topicId,
        severity: recommendation.severity,
        classification: recommendation.classification,
        masteryScore:
          recommendation.masteryScore !== undefined
            ? Number(recommendation.masteryScore)
            : undefined,
        recommendedDifficulty: recommendation.recommendedDifficulty,
        prerequisiteWarning: recommendation.prerequisiteWarning ?? null,
        message: recommendation.message,
        materialId: recommendation.materialId
          ? toObjectId(recommendation.materialId, "materialId")
          : null,
        ...(recommendation.recommendationType
          ? { recommendationType: recommendation.recommendationType }
          : {}),
        ...(recommendation.targetTopicId
          ? { targetTopicId: recommendation.targetTopicId }
          : {}),
        ...(recommendation.reason ? { reason: recommendation.reason } : {}),
        ...(recommendation.priority !== undefined
          ? { priority: Number(recommendation.priority) }
          : {}),
        ...(recommendation.evidenceSummary !== undefined
          ? { evidenceSummary: recommendation.evidenceSummary }
          : {}),
        ...(Array.isArray(recommendation.unmetPrerequisiteIds)
          ? { unmetPrerequisiteIds: recommendation.unmetPrerequisiteIds }
          : {}),
        ...(recommendation.actionTarget !== undefined
          ? { actionTarget: recommendation.actionTarget }
          : {}),
        generatedAt: recommendation.generatedAt
          ? new Date(recommendation.generatedAt)
          : new Date(),
      };
      const [created] = await Recommendation.create([payload], buildSessionOption(options));
      return toPlainDto(created);
    } catch (err) {
      throw mapMongoError(err, "recommendations.create");
    }
  }

  async replaceForStudentAndCourse(courseId, studentId, recommendations = [], options = {}) {
    requireCourseId(courseId, "recommendations.replaceForStudentAndCourse");
    ensureMongoConnected("recommendations.replaceForStudentAndCourse");
    const courseOid = toObjectId(courseId, "courseId");
    const studentOid = toObjectId(studentId, "studentId");
    const incoming = Array.isArray(recommendations) ? recommendations : [];
    const normalizeRec = (rec) =>
      JSON.stringify({
        topicId: rec.topicId ? String(rec.topicId) : null,
        severity: rec.severity || null,
        classification: rec.classification || null,
        masteryScore:
          rec.masteryScore !== undefined && rec.masteryScore !== null
            ? Number(rec.masteryScore)
            : null,
        recommendedDifficulty: rec.recommendedDifficulty || null,
        prerequisiteWarning: rec.prerequisiteWarning ?? null,
        message: rec.message || null,
        materialId: rec.materialId ? String(rec.materialId) : null,
        recommendationType: rec.recommendationType || null,
        targetTopicId: rec.targetTopicId ? String(rec.targetTopicId) : null,
        reason: rec.reason || null,
        priority: rec.priority !== undefined && rec.priority !== null ? Number(rec.priority) : null,
        evidenceSummary: rec.evidenceSummary ?? null,
        unmetPrerequisiteIds: Array.isArray(rec.unmetPrerequisiteIds)
          ? rec.unmetPrerequisiteIds.map(String)
          : [],
        actionTarget: rec.actionTarget ?? null,
      });

    try {
      let existingQ = Recommendation.find({ courseId: courseOid, studentId: studentOid }).sort({
        _id: 1,
      });
      if (options.session) existingQ = existingQ.session(options.session);
      const existingDocs = await existingQ.lean().exec();
      const existingDtos = existingDocs.map((d) => toPlainDto(d));

      if (
        existingDtos.length === incoming.length &&
        existingDtos.every((cur, idx) => normalizeRec(cur) === normalizeRec(incoming[idx]))
      ) {
        return existingDtos;
      }

      await Recommendation.deleteMany(
        { courseId: courseOid, studentId: studentOid },
        buildSessionOption(options)
      ).exec();
      if (incoming.length === 0) return [];
      const docs = incoming.map((rec) => ({
        courseId: courseOid,
        studentId: studentOid,
        topicId: rec.topicId,
        severity: rec.severity,
        classification: rec.classification,
        masteryScore:
          rec.masteryScore !== undefined ? Number(rec.masteryScore) : undefined,
        recommendedDifficulty: rec.recommendedDifficulty,
        prerequisiteWarning: rec.prerequisiteWarning ?? null,
        message: rec.message,
        materialId: rec.materialId ? toObjectId(rec.materialId, "materialId") : null,
        ...(rec.recommendationType ? { recommendationType: rec.recommendationType } : {}),
        ...(rec.targetTopicId ? { targetTopicId: rec.targetTopicId } : {}),
        ...(rec.reason ? { reason: rec.reason } : {}),
        ...(rec.priority !== undefined ? { priority: Number(rec.priority) } : {}),
        ...(rec.evidenceSummary !== undefined ? { evidenceSummary: rec.evidenceSummary } : {}),
        ...(Array.isArray(rec.unmetPrerequisiteIds)
          ? { unmetPrerequisiteIds: rec.unmetPrerequisiteIds }
          : {}),
        ...(rec.actionTarget !== undefined ? { actionTarget: rec.actionTarget } : {}),
        generatedAt: rec.generatedAt ? new Date(rec.generatedAt) : new Date(),
      }));
      const inserted = await Recommendation.insertMany(
        docs,
        { ordered: true, ...buildSessionOption(options) }
      );
      return inserted.map((d) => toPlainDto(d));
    } catch (err) {
      throw mapMongoError(err, "recommendations.replaceForStudentAndCourse");
    }
  }
}

class NotificationRepository {
  async listByUser(userId, { unreadOnly = false, limit = 50, offset = 0 } = {}, options = {}) {
    ensureMongoConnected("notifications.listByUser");
    const userOid = toQueryObjectId(userId);
    if (!userOid) return [];
    try {
      const query = { userId: userOid };
      if (unreadOnly) query.read = false;
      const page = resolvePagination({ limit, offset });
      let q = Notification.find(query).sort({ createdAt: -1 });
      if (page.offset) q = q.skip(page.offset);
      if (page.limit) q = q.limit(page.limit);
      if (options.session) q = q.session(options.session);
      const docs = await q.lean().exec();
      return docs.map((d) => toPlainDto(d));
    } catch (err) {
      throw mapMongoError(err, "notifications.listByUser");
    }
  }

  async findByDedupKey(dedupKey, options = {}) {
    ensureMongoConnected("notifications.findByDedupKey");
    if (!dedupKey || typeof dedupKey !== "string" || !dedupKey.trim()) return null;
    try {
      let q = Notification.findOne({ dedupKey: dedupKey.trim() });
      if (options.session) q = q.session(options.session);
      const doc = await q.lean().exec();
      return toPlainDto(doc);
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
    try {
      const query = { courseId: courseOid };
      if (status) query.status = String(status);
      const page = resolvePagination({ limit, offset });
      let q = Feedback.find(query).sort({ createdAt: -1 });
      if (page.offset) q = q.skip(page.offset);
      if (page.limit) q = q.limit(page.limit);
      if (options.session) q = q.session(options.session);
      const docs = await q.lean().exec();
      return docs.map((d) => toPlainDto(d));
    } catch (err) {
      throw mapMongoError(err, "feedback.listByCourse");
    }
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
      const doc = await q.lean().exec();
      return toPlainDto(doc);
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
      const safePatch = { ...patch };
      delete safePatch.id;
      delete safePatch._id;
      delete safePatch.courseId;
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
    try {
      const query = {};
      if (action) query.action = String(action);
      if (courseId) {
        const courseOid = toQueryObjectId(courseId);
        if (!courseOid) return [];
        query.courseId = courseOid;
      }
      const page = resolvePagination({ limit, offset });
      let q = AuditLog.find(query).sort({ createdAt: -1 });
      if (page.offset) q = q.skip(page.offset);
      if (page.limit) q = q.limit(page.limit);
      if (options.session) q = q.session(options.session);
      const docs = await q.lean().exec();
      return docs.map((d) => toPlainDto(d));
    } catch (err) {
      throw mapMongoError(err, "auditLogs.list");
    }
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
  ActivityRepository,
  MasteryRecordRepository,
  RecommendationRepository,
  NotificationRepository,
  FeedbackRepository,
  AuditLogRepository,
};
