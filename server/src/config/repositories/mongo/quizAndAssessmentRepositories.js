// server/src/config/repositories/mongo/quizAndAssessmentRepositories.js
// Layer 4 MongoDB Repositories (#10 questions, #11 quiz_attempts)

const { Question, QuizAttempt } = require("./models/quizAndAssessmentModels");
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

class QuestionRepository {
  async listByCourse(
    courseId,
    { topicId = null, status = null, difficulty = null, limit, offset } = {},
    options = {}
  ) {
    requireCourseId(courseId, "questions.listByCourse");
    ensureMongoConnected("questions.listByCourse");
    const courseOid = toQueryObjectId(courseId);
    if (!courseOid) return [];
    try {
      const query = { courseId: courseOid };
      if (topicId) query.topicId = String(topicId);
      if (status) query.status = String(status);
      if (difficulty) query.difficulty = String(difficulty);

      const page = resolvePagination({ limit, offset });
      let q = Question.find(query).sort({ createdAt: -1 });
      if (page.offset) q = q.skip(page.offset);
      if (page.limit) q = q.limit(page.limit);
      if (options.session) q = q.session(options.session);
      const docs = await q.lean().exec();
      return docs.map((d) => toPlainDto(d));
    } catch (err) {
      throw mapMongoError(err, "questions.listByCourse");
    }
  }

  async findById(questionId, courseId, options = {}) {
    requireCourseId(courseId, "questions.findById");
    ensureMongoConnected("questions.findById");
    const qOid = toQueryObjectId(questionId);
    const courseOid = toQueryObjectId(courseId);
    if (!qOid || !courseOid) return null;
    try {
      const q = Question.findOne({ _id: qOid, courseId: courseOid });
      if (options.session) q.session(options.session);
      const doc = await q.lean().exec();
      return toPlainDto(doc);
    } catch (err) {
      throw mapMongoError(err, "questions.findById");
    }
  }

  async findByIds(questionIds = [], courseId, options = {}) {
    requireCourseId(courseId, "questions.findByIds");
    ensureMongoConnected("questions.findByIds");
    const courseOid = toQueryObjectId(courseId);
    if (!courseOid) return [];
    const qOids = [];
    const seen = new Set();
    for (const rawId of Array.isArray(questionIds) ? questionIds : []) {
      const oid = toQueryObjectId(rawId);
      if (!oid) continue;
      const key = oid.toHexString();
      if (!seen.has(key)) {
        seen.add(key);
        qOids.push(oid);
      }
    }
    if (qOids.length === 0) return [];
    try {
      let q = Question.find({ _id: { $in: qOids }, courseId: courseOid });
      if (options.session) q = q.session(options.session);
      const docs = await q.lean().exec();
      return docs.map((d) => toPlainDto(d));
    } catch (err) {
      throw mapMongoError(err, "questions.findByIds");
    }
  }

  async create(question, options = {}) {
    ensureMongoConnected("questions.create");
    requireCourseId(question && question.courseId, "questions.create");
    try {
      const payload = {
        ...(question.id ? { _id: optionalIdToMongoDoc(question.id) } : {}),
        courseId: toObjectId(question.courseId, "courseId"),
        topicId: question.topicId,
        prompt: question.prompt,
        options: question.options,
        correctIndex: Number(question.correctIndex),
        explanation: question.explanation,
        difficulty: question.difficulty,
        status: question.status || "PENDING_REVIEW",
        sourceFile: question.sourceFile,
        sourcePage: Number(question.sourcePage),
        ...(question.materialId
          ? { materialId: toObjectId(question.materialId, "materialId") }
          : {}),
        ...(question.materialVersion
          ? { materialVersion: Number(question.materialVersion) }
          : {}),
        ...(question.createdBy
          ? { createdBy: toObjectId(question.createdBy, "createdBy") }
          : {}),
        reviewedBy: question.reviewedBy
          ? toObjectId(question.reviewedBy, "reviewedBy")
          : null,
        reviewedAt: question.reviewedAt ? new Date(question.reviewedAt) : null,
        ...(question.createdAt ? { createdAt: new Date(question.createdAt) } : {}),
      };
      const [created] = await Question.create([payload], buildSessionOption(options));
      return toPlainDto(created);
    } catch (err) {
      throw mapMongoError(err, "questions.create");
    }
  }

  async update(questionId, courseId, patch = {}, options = {}) {
    requireCourseId(courseId, "questions.update");
    ensureMongoConnected("questions.update");
    const qOid = toQueryObjectId(questionId);
    const courseOid = toQueryObjectId(courseId);
    if (!qOid || !courseOid) return null;
    try {
      const safePatch = { ...patch };
      delete safePatch.id;
      delete safePatch._id;
      delete safePatch.courseId;
      if (safePatch.reviewedBy !== undefined && safePatch.reviewedBy !== null) {
        safePatch.reviewedBy = toObjectId(safePatch.reviewedBy, "reviewedBy");
      }
      if (safePatch.reviewedAt) safePatch.reviewedAt = new Date(safePatch.reviewedAt);
      const updated = await Question.findOneAndUpdate(
        { _id: qOid, courseId: courseOid },
        { $set: safePatch },
        { returnDocument: "after", runValidators: true, ...buildSessionOption(options) }
      )
        .lean()
        .exec();
      return toPlainDto(updated);
    } catch (err) {
      throw mapMongoError(err, "questions.update");
    }
  }

  async delete(questionId, courseId, options = {}) {
    requireCourseId(courseId, "questions.delete");
    ensureMongoConnected("questions.delete");
    const qOid = toQueryObjectId(questionId);
    const courseOid = toQueryObjectId(courseId);
    if (!qOid || !courseOid) return false;
    try {
      const res = await Question.deleteOne(
        { _id: qOid, courseId: courseOid },
        buildSessionOption(options)
      ).exec();
      return res.deletedCount > 0;
    } catch (err) {
      throw mapMongoError(err, "questions.delete");
    }
  }
}

class QuizAttemptRepository {
  async listByStudentAndCourse(
    studentId,
    courseId,
    {
      topicId = null,
      difficulty = null,
      fromDate = null,
      toDate = null,
      includeAnswers = true,
      limit,
      offset,
    } = {},
    options = {}
  ) {
    requireCourseId(courseId, "attempts.listByStudentAndCourse");
    ensureMongoConnected("attempts.listByStudentAndCourse");
    const studentOid = toQueryObjectId(studentId);
    const courseOid = toQueryObjectId(courseId);
    if (!studentOid || !courseOid) return [];
    try {
      const query = { courseId: courseOid, studentId: studentOid };
      if (topicId) query.topicId = String(topicId);
      if (difficulty) query.difficulty = String(difficulty);
      const dateRange = buildDateRangeFilter({ fromDate, toDate });
      if (dateRange) query.submittedAt = dateRange;

      const page = resolvePagination({ limit, offset });
      let q = QuizAttempt.find(query).sort({ submittedAt: -1 });
      if (includeAnswers === false) q = q.select("-answers");
      if (page.offset) q = q.skip(page.offset);
      if (page.limit) q = q.limit(page.limit);
      if (options.session) q = q.session(options.session);
      const docs = await q.lean().exec();
      return docs.map((d) => toPlainDto(d));
    } catch (err) {
      throw mapMongoError(err, "attempts.listByStudentAndCourse");
    }
  }

  async listByCourse(
    courseId,
    {
      topicId = null,
      studentId = null,
      difficulty = null,
      fromDate = null,
      toDate = null,
      includeAnswers = true,
      limit,
      offset,
    } = {},
    options = {}
  ) {
    requireCourseId(courseId, "attempts.listByCourse");
    ensureMongoConnected("attempts.listByCourse");
    const courseOid = toQueryObjectId(courseId);
    if (!courseOid) return [];
    try {
      const query = { courseId: courseOid };
      if (topicId) query.topicId = String(topicId);
      if (difficulty) query.difficulty = String(difficulty);
      if (studentId) {
        const studentOid = toQueryObjectId(studentId);
        if (!studentOid) return [];
        query.studentId = studentOid;
      }
      const dateRange = buildDateRangeFilter({ fromDate, toDate });
      if (dateRange) query.submittedAt = dateRange;

      const page = resolvePagination({ limit, offset });
      let q = QuizAttempt.find(query).sort({ submittedAt: -1 });
      if (includeAnswers === false) q = q.select("-answers");
      if (page.offset) q = q.skip(page.offset);
      if (page.limit) q = q.limit(page.limit);
      if (options.session) q = q.session(options.session);
      const docs = await q.lean().exec();
      return docs.map((d) => toPlainDto(d));
    } catch (err) {
      throw mapMongoError(err, "attempts.listByCourse");
    }
  }

  async findById(attemptId, courseId, options = {}) {
    requireCourseId(courseId, "attempts.findById");
    ensureMongoConnected("attempts.findById");
    const attOid = toQueryObjectId(attemptId);
    const courseOid = toQueryObjectId(courseId);
    if (!attOid || !courseOid) return null;
    try {
      let q = QuizAttempt.findOne({ _id: attOid, courseId: courseOid });
      if (options.session) q = q.session(options.session);
      const doc = await q.lean().exec();
      return toPlainDto(doc);
    } catch (err) {
      throw mapMongoError(err, "attempts.findById");
    }
  }

  async findByClientAttemptId(studentId, courseId, clientAttemptId, options = {}) {
    requireCourseId(courseId, "attempts.findByClientAttemptId");
    ensureMongoConnected("attempts.findByClientAttemptId");
    if (!clientAttemptId || typeof clientAttemptId !== "string") return null;
    const studentOid = toQueryObjectId(studentId);
    const courseOid = toQueryObjectId(courseId);
    if (!studentOid || !courseOid) return null;
    try {
      let q = QuizAttempt.findOne({
        studentId: studentOid,
        courseId: courseOid,
        clientAttemptId: clientAttemptId.trim(),
      });
      if (options.session) q = q.session(options.session);
      const doc = await q.lean().exec();
      return toPlainDto(doc);
    } catch (err) {
      throw mapMongoError(err, "attempts.findByClientAttemptId");
    }
  }

  async create(attempt, options = {}) {
    ensureMongoConnected("attempts.create");
    requireCourseId(attempt && attempt.courseId, "attempts.create");
    try {
      const answers = Array.isArray(attempt.answers)
        ? attempt.answers.map((ans) => {
            const snapshotStatus = ans.snapshotStatus || "complete";
            const isLegacyIncomplete = snapshotStatus === "legacy_incomplete";
            return {
              questionId: toObjectId(ans.questionId, "answers.questionId"),
              snapshotStatus,
              topicId: isLegacyIncomplete ? null : ans.topicId,
              prompt: isLegacyIncomplete ? null : ans.prompt,
              ...(isLegacyIncomplete
                ? {}
                : { options: ans.options }),
              selectedIndex: Number(ans.selectedIndex),
              correctIndex: Number(ans.correctIndex),
              isCorrect: Boolean(ans.isCorrect),
              explanation: isLegacyIncomplete ? null : ans.explanation,
              sourceFile: isLegacyIncomplete ? null : ans.sourceFile,
              sourcePage:
                isLegacyIncomplete || ans.sourcePage === null || ans.sourcePage === undefined
                  ? null
                  : Number(ans.sourcePage),
              materialVersion: ans.materialVersion ? Number(ans.materialVersion) : null,
            };
          })
        : [];
      const payload = {
        ...(attempt.id ? { _id: optionalIdToMongoDoc(attempt.id) } : {}),
        ...(typeof attempt.clientAttemptId === "string" && attempt.clientAttemptId.trim()
          ? { clientAttemptId: attempt.clientAttemptId.trim() }
          : {}),
        courseId: toObjectId(attempt.courseId, "courseId"),
        topicId: attempt.topicId ?? null,
        studentId: toObjectId(attempt.studentId, "studentId"),
        difficulty: attempt.difficulty,
        totalQuestions: Number(attempt.totalQuestions),
        correctCount: Number(attempt.correctCount),
        scorePercent: Number(attempt.scorePercent),
        timeTakenSec: Math.max(0, Number(attempt.timeTakenSec || 0)),
        answers,
        ...(attempt.submittedAt ? { submittedAt: new Date(attempt.submittedAt) } : {}),
      };
      const [created] = await QuizAttempt.create([payload], buildSessionOption(options));
      return toPlainDto(created);
    } catch (err) {
      throw mapMongoError(err, "attempts.create");
    }
  }
}

module.exports = {
  QuestionRepository,
  QuizAttemptRepository,
};
