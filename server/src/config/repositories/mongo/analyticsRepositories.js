// server/src/config/repositories/mongo/analyticsRepositories.js
// Layer 4 MongoDB Repositories (#12 activities, #13 mastery_records, #14 recommendations)

const {
  Activity,
  MasteryRecord,
  Recommendation,
} = require("./models/analyticsAndGovernanceModels");
const { mapMongoError } = require("./mongoErrors");
const { recommendationsMatch } = require("../../../models/recommendationSnapshot");
const {
  ensureMongoConnected,
  requireCourseId,
  toObjectId,
  toQueryObjectId,
  optionalIdToMongoDoc,
  toPlainDto,
  buildSessionOption,
  buildDateRangeFilter,
  executeLeanList,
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

    const query = { courseId: courseOid, studentId: studentOid };
    if (topicId) query.topicId = String(topicId);
    if (type) query.type = String(type);
    const dateRange = buildDateRangeFilter({ since, fromDate, toDate });
    if (dateRange) query.createdAt = dateRange;

    return executeLeanList(Activity, query, {
      sort: { createdAt: -1 },
      pagination: { limit, offset },
      session: options.session,
      operation: "activities.listByStudentAndCourse",
    });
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
      return toPlainDto(await q.lean().exec());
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

    return executeLeanList(Activity, query, {
      sort: { createdAt: -1 },
      pagination: { limit, offset },
      session: options.session,
      operation: "activities.listByCourse",
    });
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

    return executeLeanList(
      MasteryRecord,
      { courseId: courseOid, studentId: studentOid },
      {
        sort: { topicId: 1 },
        pagination: filterOrOpts,
        session: options.session || filterOrOpts.session,
        operation: "masteryRecords.listByStudentAndCourse",
      }
    );
  }

  async listByCourse(courseId, { classification = null, limit, offset } = {}, options = {}) {
    requireCourseId(courseId, "masteryRecords.listByCourse");
    ensureMongoConnected("masteryRecords.listByCourse");
    const courseOid = toQueryObjectId(courseId);
    if (!courseOid) return [];

    const query = { courseId: courseOid };
    if (classification) query.classification = String(classification);
    return executeLeanList(MasteryRecord, query, {
      sort: { masteryScore: 1 },
      pagination: { limit, offset },
      session: options.session,
      operation: "masteryRecords.listByCourse",
    });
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
      return toPlainDto(await q.lean().exec());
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

function mapRecommendationPayload(rec, courseOid, studentOid, { includeId = false } = {}) {
  return {
    ...(includeId && rec.id ? { _id: optionalIdToMongoDoc(rec.id) } : {}),
    courseId: courseOid,
    studentId: studentOid,
    topicId: rec.topicId,
    severity: rec.severity,
    classification: rec.classification,
    masteryScore: rec.masteryScore !== undefined ? Number(rec.masteryScore) : undefined,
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
  };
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

    const query = { courseId: courseOid, studentId: studentOid };
    if (severity) query.severity = String(severity);
    return executeLeanList(Recommendation, query, {
      sort: { generatedAt: -1 },
      pagination: { limit, offset },
      session: options.session,
      operation: "recommendations.listByStudentAndCourse",
    });
  }

  async create(recommendation, options = {}) {
    ensureMongoConnected("recommendations.create");
    requireCourseId(recommendation && recommendation.courseId, "recommendations.create");
    try {
      const courseOid = toObjectId(recommendation.courseId, "courseId");
      const studentOid = toObjectId(recommendation.studentId, "studentId");
      const payload = mapRecommendationPayload(recommendation, courseOid, studentOid, {
        includeId: true,
      });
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

    try {
      const existingDtos = await executeLeanList(
        Recommendation,
        { courseId: courseOid, studentId: studentOid },
        {
          sort: { _id: 1 },
          session: options.session,
          operation: "recommendations.replaceForStudentAndCourse",
        }
      );

      if (recommendationsMatch(existingDtos, incoming)) {
        return existingDtos;
      }

      await Recommendation.deleteMany(
        { courseId: courseOid, studentId: studentOid },
        buildSessionOption(options)
      ).exec();
      if (incoming.length === 0) return [];
      const docs = incoming.map((rec) =>
        mapRecommendationPayload(rec, courseOid, studentOid)
      );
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

module.exports = {
  ActivityRepository,
  MasteryRecordRepository,
  RecommendationRepository,
};
