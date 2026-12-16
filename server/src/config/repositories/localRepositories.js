// server/src/config/repositories/localRepositories.js
// Layer 4: Course-Scoped LocalStore Repository Implementations (ADR-003, ADR-009 Option B)

const { ValidationError } = require("../../models/domainErrors");

function requireCourseId(courseId, operation) {
  if (!courseId || typeof courseId !== "string") {
    throw new ValidationError(`courseId is required for ${operation}`);
  }
}

function createLocalRepositories(store) {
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
      listByStudentAndCourse(studentId, courseId) {
        requireCourseId(courseId, "attempts.listByStudentAndCourse");
        return store.data.quizAttempts.filter(
          (a) => a.studentId === studentId && a.courseId === courseId
        );
      },
      listByCourse(courseId) {
        requireCourseId(courseId, "attempts.listByCourse");
        return store.data.quizAttempts.filter((a) => a.courseId === courseId);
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
      listByStudentAndCourse(studentId, courseId) {
        requireCourseId(courseId, "activities.listByStudentAndCourse");
        return store.data.activities.filter(
          (a) => a.studentId === studentId && a.courseId === courseId
        );
      },
      listByCourse(courseId) {
        requireCourseId(courseId, "activities.listByCourse");
        return store.data.activities.filter((a) => a.courseId === courseId);
      },
      create(activity) {
        store.data.activities.push(activity);
        store.save();
        return activity;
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
      listByUser(userId) {
        return store.data.notifications.filter((n) => n.userId === userId);
      },
      create(notification) {
        store.data.notifications.push(notification);
        store.save();
        return notification;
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
      listByCourse(courseId, { activeOnly = true } = {}) {
        requireCourseId(courseId, "chunks.listByCourse");
        return store.data.chunks.filter(
          (c) =>
            c.courseId === courseId &&
            (!activeOnly || (c.active === true && c.approved === true))
        );
      },
    },
  };
}

module.exports = { createLocalRepositories };
