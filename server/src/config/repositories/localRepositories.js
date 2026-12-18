// server/src/config/repositories/localRepositories.js
// Layer 4: Course-Scoped LocalStore Repository Implementations (ADR-003, ADR-009 Option B)

const { ValidationError } = require("../../models/domainErrors");

function requireCourseId(courseId, operation) {
  if (!courseId || typeof courseId !== "string") {
    throw new ValidationError(`courseId is required for ${operation}`);
  }
}

function toMs(value) {
  if (!value) return null;
  const ms = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
}

function paginateItems(items, { limit = null, offset = 0 } = {}) {
  const start = Math.max(0, Number(offset) || 0);
  const lim = limit !== null && limit !== undefined ? Math.max(1, Number(limit) || 50) : null;
  return lim !== null ? items.slice(start, start + lim) : items.slice(start);
}

function createLocalRepositories(store) {
  if (!Array.isArray(store.data.masteryRecords)) {
    store.data.masteryRecords = [];
  }
  if (!Array.isArray(store.data.recommendations)) {
    store.data.recommendations = [];
  }
  return {
    users: {
      findByEmail(email) {
        return (
          store.data.users.find(
            (u) => u.email.toLowerCase() === String(email || "").toLowerCase()
          ) || null
        );
      },
      findById(id) {
        return store.data.users.find((u) => u.id === id) || null;
      },
      findByIds(ids = []) {
        const idSet = new Set((Array.isArray(ids) ? ids : []).filter(Boolean));
        if (idSet.size === 0) return [];
        return store.data.users
          .filter((u) => idSet.has(u.id))
          .map(({ passwordHash, ...safe }) => safe);
      },
      listAll() {
        return store.data.users.map(({ passwordHash, ...safe }) => safe);
      },
      create(user) {
        store.data.users.push({ tokenVersion: 1, ...user });
        store.save();
        return user;
      },
      update(id, patch) {
        const user = store.data.users.find((u) => u.id === id);
        if (!user) return null;
        Object.assign(user, patch);
        store.save();
        return user;
      },
    },
    courses: {
      findByIds(ids = []) {
        const idSet = new Set((Array.isArray(ids) ? ids : []).filter(Boolean));
        if (idSet.size === 0) return [];
        return store.data.users
          .filter((u) => idSet.has(u.id))
          .map(({ passwordHash, ...safe }) => safe);
      },
      listAll() {
        return store.data.courses;
      },
      findById(courseId) {
        return store.data.courses.find((c) => c.id === courseId) || null;
      },
      findByCode(code) {
        return (
          store.data.courses.find(
            (c) => c.code.toUpperCase() === String(code || "").toUpperCase()
          ) || null
        );
      },
      listByTeacher(teacherId) {
        return store.data.courses.filter((c) => c.teacherId === teacherId);
      },
      create(course) {
        store.data.courses.push(course);
        store.save();
        return course;
      },
      update(courseId, patch) {
        const course = store.data.courses.find((c) => c.id === courseId);
        if (!course) return null;
        Object.assign(course, patch);
        store.save();
        return course;
      },
    },
    enrolments: {
      listByStudent(studentId) {
        return store.data.enrolments.filter((e) => e.studentId === studentId);
      },
      listByCourse(courseId) {
        requireCourseId(courseId, "enrolments.listByCourse");
        return store.data.enrolments.filter((e) => e.courseId === courseId);
      },
      isEnrolled(courseId, studentId) {
        requireCourseId(courseId, "enrolments.isEnrolled");
        return store.data.enrolments.some(
          (e) => e.courseId === courseId && e.studentId === studentId
        );
      },
      create(enrolment) {
        store.data.enrolments.push(enrolment);
        store.save();
        return enrolment;
      },
    },
    materials: {
      listByCourse(courseId, { includeHidden = false } = {}) {
        requireCourseId(courseId, "materials.listByCourse");
        return store.data.materials.filter(
          (m) => m.courseId === courseId && (includeHidden || m.active === true)
        );
      },
      findById(materialId, courseId) {
        requireCourseId(courseId, "materials.findById");
        return (
          store.data.materials.find(
            (m) => m.id === materialId && m.courseId === courseId
          ) || null
        );
      },
      create(material) {
        store.data.materials.push(material);
        store.save();
        return material;
      },
      update(materialId, courseId, patch) {
        requireCourseId(courseId, "materials.update");
        const mat = store.data.materials.find(
          (m) => m.id === materialId && m.courseId === courseId
        );
        if (!mat) return null;
        Object.assign(mat, patch);
        store.save();
        return mat;
      },
    },
    jobs: {
      listByCourse(courseId) {
        requireCourseId(courseId, "jobs.listByCourse");
        return store.data.jobs.filter((j) => j.courseId === courseId);
      },
      findById(jobId) {
        return store.data.jobs.find((j) => j.id === jobId) || null;
      },
      listDuePending(nowIso = new Date().toISOString()) {
        return store.data.jobs.filter(
          (j) =>
            j.status === "PENDING" &&
            (!j.nextRunAt || String(j.nextRunAt) <= String(nowIso))
        );
      },
      listStaleProcessing(cutoffIso) {
        return store.data.jobs.filter(
          (j) =>
            j.status === "PROCESSING" &&
            j.lockedAt &&
            String(j.lockedAt) < String(cutoffIso)
        );
      },
      create(job) {
        store.data.jobs.push(job);
        store.save();
        return job;
      },
      update(jobId, patch) {
        const job = store.data.jobs.find((j) => j.id === jobId);
        if (!job) return null;
        Object.assign(job, patch);
        store.save();
        return job;
      },
    },
    conversations: {
      find(courseId, studentId) {
        requireCourseId(courseId, "conversations.find");
        return (
          store.data.conversations.find(
            (c) => c.courseId === courseId && c.studentId === studentId
          ) || null
        );
      },
      upsert(courseId, studentId, messages) {
        requireCourseId(courseId, "conversations.upsert");
        let conv = store.data.conversations.find(
          (c) => c.courseId === courseId && c.studentId === studentId
        );
        if (!conv) {
          conv = {
            id: `conv-${Date.now()}`,
            courseId,
            studentId,
            messages,
            updatedAt: new Date().toISOString(),
          };
          store.data.conversations.push(conv);
        } else {
          conv.messages = messages;
          conv.updatedAt = new Date().toISOString();
        }
        store.save();
        return conv;
      },
    },
    questions: {
      listByCourse(courseId, { topicId = null, status = null } = {}) {
        requireCourseId(courseId, "questions.listByCourse");
        return store.data.questions.filter(
          (q) =>
            q.courseId === courseId &&
            (!topicId || q.topicId === topicId) &&
            (!status || q.status === status)
        );
      },
      findById(questionId, courseId) {
        requireCourseId(courseId, "questions.findById");
        return (
          store.data.questions.find(
            (q) => q.id === questionId && q.courseId === courseId
          ) || null
        );
      },
      findByIds(questionIds = [], courseId) {
        requireCourseId(courseId, "questions.findByIds");
        const idSet = new Set((Array.isArray(questionIds) ? questionIds : []).filter(Boolean));
        if (idSet.size === 0) return [];
        return store.data.questions.filter(
          (q) => q.courseId === courseId && idSet.has(q.id)
        );
      },
      create(question) {
        store.data.questions.push(question);
        store.save();
        return question;
      },
      update(questionId, courseId, patch) {
        requireCourseId(courseId, "questions.update");
        const q = store.data.questions.find(
          (item) => item.id === questionId && item.courseId === courseId
        );
        if (!q) return null;
        Object.assign(q, patch);
        store.save();
        return q;
      },
    },
    attempts: {
      listByStudentAndCourse(
        studentId,
        courseId,
        {
          topicId = null,
          difficulty = null,
          fromDate = null,
          toDate = null,
          includeAnswers = true,
          limit = null,
          offset = 0,
        } = {}
      ) {
        requireCourseId(courseId, "attempts.listByStudentAndCourse");
        const fromMs = toMs(fromDate);
        const toMsVal = toMs(toDate);
        const filtered = store.data.quizAttempts
          .filter((a) => {
            if (a.studentId !== studentId || a.courseId !== courseId) return false;
            if (topicId && a.topicId !== topicId) return false;
            if (difficulty && a.difficulty !== difficulty) return false;
            const subMs = toMs(a.submittedAt);
            if (fromMs !== null && (subMs === null || subMs < fromMs)) return false;
            if (toMsVal !== null && (subMs === null || subMs > toMsVal)) return false;
            return true;
          })
          .sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt));
        const page = paginateItems(filtered, { limit, offset });
        return includeAnswers === false
          ? page.map(({ answers: _ignored, ...rest }) => rest)
          : page;
      },
      listByCourse(
        courseId,
        {
          topicId = null,
          studentId = null,
          difficulty = null,
          fromDate = null,
          toDate = null,
          includeAnswers = true,
          limit = null,
          offset = 0,
        } = {}
      ) {
        requireCourseId(courseId, "attempts.listByCourse");
        const fromMs = toMs(fromDate);
        const toMsVal = toMs(toDate);
        const filtered = store.data.quizAttempts
          .filter((a) => {
            if (a.courseId !== courseId) return false;
            if (topicId && a.topicId !== topicId) return false;
            if (studentId && a.studentId !== studentId) return false;
            if (difficulty && a.difficulty !== difficulty) return false;
            const subMs = toMs(a.submittedAt);
            if (fromMs !== null && (subMs === null || subMs < fromMs)) return false;
            if (toMsVal !== null && (subMs === null || subMs > toMsVal)) return false;
            return true;
          })
          .sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt));
        const page = paginateItems(filtered, { limit, offset });
        return includeAnswers === false
          ? page.map(({ answers: _ignored, ...rest }) => rest)
          : page;
      },
      findById(attemptId, courseId) {
        requireCourseId(courseId, "attempts.findById");
        return (
          store.data.quizAttempts.find(
            (a) => a.id === attemptId && a.courseId === courseId
          ) || null
        );
      },
      create(attempt) {
        store.data.quizAttempts.push(attempt);
        store.save();
        return attempt;
      },
    },
    activities: {
      listByStudentAndCourse(
        studentId,
        courseId,
        { topicId = null, type = null, since = null, fromDate = null, toDate = null, limit = null, offset = 0 } = {}
      ) {
        requireCourseId(courseId, "activities.listByStudentAndCourse");
        const fromMs = toMs(fromDate || since);
        const toMsVal = toMs(toDate);
        const filtered = store.data.activities
          .filter((a) => {
            if (a.studentId !== studentId || a.courseId !== courseId) return false;
            if (topicId && a.topicId !== topicId) return false;
            if (type && a.type !== type) return false;
            const createdMs = toMs(a.createdAt);
            if (fromMs !== null && (createdMs === null || createdMs < fromMs)) return false;
            if (toMsVal !== null && (createdMs === null || createdMs > toMsVal)) return false;
            return true;
          })
          .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        return paginateItems(filtered, { limit, offset });
      },
      countByStudentAndCourse(
        studentId,
        courseId,
        { topicId = null, type = null, since = null } = {}
      ) {
        requireCourseId(courseId, "activities.countByStudentAndCourse");
        const sinceMs = since ? new Date(since).getTime() : null;
        return store.data.activities.filter(
          (a) =>
            a.studentId === studentId &&
            a.courseId === courseId &&
            (!topicId || a.topicId === topicId) &&
            (!type || a.type === type) &&
            (!sinceMs || new Date(a.createdAt).getTime() >= sinceMs)
        ).length;
      },
      findRecentRead({ studentId, courseId, topicId, materialId = null, sinceDate }) {
        requireCourseId(courseId, "activities.findRecentRead");
        const sinceMs =
          sinceDate instanceof Date ? sinceDate.getTime() : new Date(sinceDate).getTime();
        const matches = store.data.activities
          .filter(
            (a) =>
              a.studentId === studentId &&
              a.courseId === courseId &&
              a.topicId === topicId &&
              a.type === "MATERIAL_READ" &&
              (materialId ? a.materialId === materialId : !a.materialId) &&
              new Date(a.createdAt).getTime() >= sinceMs
          )
          .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        return matches[0] || null;
      },
      listByCourse(
        courseId,
        { topicId = null, studentId = null, type = null, since = null, fromDate = null, toDate = null, limit = null, offset = 0 } = {}
      ) {
        requireCourseId(courseId, "activities.listByCourse");
        const fromMs = toMs(fromDate || since);
        const toMsVal = toMs(toDate);
        const filtered = store.data.activities
          .filter((a) => {
            if (a.courseId !== courseId) return false;
            if (topicId && a.topicId !== topicId) return false;
            if (studentId && a.studentId !== studentId) return false;
            if (type && a.type !== type) return false;
            const createdMs = toMs(a.createdAt);
            if (fromMs !== null && (createdMs === null || createdMs < fromMs)) return false;
            if (toMsVal !== null && (createdMs === null || createdMs > toMsVal)) return false;
            return true;
          })
          .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        return paginateItems(filtered, { limit, offset });
      },
      create(activity) {
        requireCourseId(activity && activity.courseId, "activities.create");
        store.data.activities.push(activity);
        store.save();
        return activity;
      },
    },
    masteryRecords: {
      listByStudentAndCourse(studentId, courseId) {
        requireCourseId(courseId, "masteryRecords.listByStudentAndCourse");
        return store.data.masteryRecords
          .filter((m) => m.courseId === courseId && m.studentId === studentId)
          .sort((a, b) => String(a.topicId).localeCompare(String(b.topicId)));
      },
      listByCourse(courseId, { classification = null } = {}) {
        requireCourseId(courseId, "masteryRecords.listByCourse");
        return store.data.masteryRecords
          .filter(
            (m) =>
              m.courseId === courseId &&
              (!classification || m.classification === classification)
          )
          .sort((a, b) => (a.masteryScore || 0) - (b.masteryScore || 0));
      },
      findByTopic(courseId, studentId, topicId) {
        requireCourseId(courseId, "masteryRecords.findByTopic");
        return (
          store.data.masteryRecords.find(
            (m) => m.courseId === courseId && m.studentId === studentId && m.topicId === topicId
          ) || null
        );
      },
      upsert(record) {
        requireCourseId(record && record.courseId, "masteryRecords.upsert");
        const idx = store.data.masteryRecords.findIndex(
          (m) =>
            m.courseId === record.courseId &&
            m.studentId === record.studentId &&
            m.topicId === record.topicId
        );
        const saved = {
          id:
            (idx >= 0 && store.data.masteryRecords[idx].id) ||
            record.id ||
            `mr-${record.courseId}-${record.studentId}-${record.topicId}`,
          ...record,
          computedAt: record.computedAt || new Date().toISOString(),
        };
        if (idx >= 0) {
          store.data.masteryRecords[idx] = { ...store.data.masteryRecords[idx], ...saved };
        } else {
          store.data.masteryRecords.push(saved);
        }
        store.save();
        return idx >= 0 ? store.data.masteryRecords[idx] : saved;
      },
    },
    recommendations: {
      listByStudentAndCourse(studentId, courseId, { severity = null } = {}) {
        requireCourseId(courseId, "recommendations.listByStudentAndCourse");
        return store.data.recommendations.filter(
          (r) =>
            r.courseId === courseId &&
            r.studentId === studentId &&
            (!severity || r.severity === severity)
        );
      },
      replaceForStudentAndCourse(courseId, studentId, recs = []) {
        requireCourseId(courseId, "recommendations.replaceForStudentAndCourse");
        const incoming = Array.isArray(recs) ? recs : [];
        const existing = store.data.recommendations.filter(
          (r) => r.courseId === courseId && r.studentId === studentId
        );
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
        if (
          existing.length === incoming.length &&
          existing.every((cur, idx) => normalizeRec(cur) === normalizeRec(incoming[idx]))
        ) {
          return existing;
        }
        store.data.recommendations = store.data.recommendations.filter(
          (r) => !(r.courseId === courseId && r.studentId === studentId)
        );
        const now = new Date().toISOString();
        const saved = incoming.map((rec) => ({
          ...rec,
          courseId,
          studentId,
          generatedAt: rec.generatedAt || now,
        }));
        store.data.recommendations.push(...saved);
        store.save();
        return saved;
      },
    },
    feedback: {
      listByCourse(courseId) {
        requireCourseId(courseId, "feedback.listByCourse");
        return store.data.feedback.filter((f) => f.courseId === courseId);
      },
      findById(feedbackId, courseId) {
        requireCourseId(courseId, "feedback.findById");
        return (
          store.data.feedback.find(
            (f) => f.id === feedbackId && f.courseId === courseId
          ) || null
        );
      },
      create(item) {
        store.data.feedback.push(item);
        store.save();
        return item;
      },
      update(feedbackId, courseId, patch) {
        requireCourseId(courseId, "feedback.update");
        const item = store.data.feedback.find(
          (f) => f.id === feedbackId && f.courseId === courseId
        );
        if (!item) return null;
        Object.assign(item, patch);
        store.save();
        return item;
      },
    },
    notifications: {
      listByUser(userId, { unreadOnly = false, limit = 50, offset = 0 } = {}) {
        const filtered = store.data.notifications
          .filter((n) => n.userId === userId && (!unreadOnly || !n.read))
          .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        const start = Math.max(0, Number(offset) || 0);
        const lim = Math.max(1, Number(limit) || 50);
        return filtered.slice(start, start + lim);
      },
      findByDedupKey(dedupKey) {
        if (!dedupKey || typeof dedupKey !== "string" || !dedupKey.trim()) return null;
        return (
          store.data.notifications.find(
            (n) => typeof n.dedupKey === "string" && n.dedupKey === dedupKey.trim()
          ) || null
        );
      },
      create(notification) {
        if (notification && notification.dedupKey) {
          const dup = store.data.notifications.find(
            (n) => n.dedupKey && n.dedupKey === notification.dedupKey.trim()
          );
          if (dup) {
            const { ConflictError } = require("../../models/domainErrors");
            throw new ConflictError("Duplicate notification dedupKey");
          }
        }
        store.data.notifications.push(notification);
        store.save();
        return notification;
      },
      createIdempotent(notification) {
        const dedupKey =
          notification && typeof notification.dedupKey === "string" && notification.dedupKey.trim()
            ? notification.dedupKey.trim()
            : null;
        if (dedupKey) {
          const existing = store.data.notifications.find((n) => n.dedupKey === dedupKey);
          if (existing) return { created: false, notification: existing };
        }
        const created = this.create(notification);
        return { created: true, notification: created };
      },
      markRead(notificationId, userId) {
        const n = store.data.notifications.find(
          (item) => item.id === notificationId && item.userId === userId
        );
        if (!n) return null;
        n.read = true;
        store.save();
        return n;
      },
      markAllRead(userId) {
        let updatedCount = 0;
        for (const n of store.data.notifications) {
          if (n.userId === userId && !n.read) {
            n.read = true;
            updatedCount += 1;
          }
        }
        if (updatedCount > 0) store.save();
        return { updatedCount };
      },
    },
    auditLogs: {
      list(limit = 50) {
        return store.data.auditLogs.slice(-limit).reverse();
      },
      create(entry) {
        store.data.auditLogs.push(entry);
        store.save();
        return entry;
      },
    },
    chunks: {
      listByCourse(courseId, { activeOnly = true, includeText = true } = {}) {
        requireCourseId(courseId, "chunks.listByCourse");
        const matched = store.data.chunks.filter(
          (c) =>
            c.courseId === courseId &&
            (!activeOnly || (c.active === true && c.approved === true))
        );
        return includeText === false
          ? matched.map(({ text: _ignored, ...rest }) => rest)
          : matched;
      },
    },
  };
}

module.exports = { createLocalRepositories };
