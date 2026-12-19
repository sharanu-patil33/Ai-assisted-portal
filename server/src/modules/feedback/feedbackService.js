// server/src/modules/feedback/feedbackService.js
// Layer 3: Feedback and Human-in-the-Loop Review domain service (FR-24)

const { ValidationError, NotFoundError } = require("../../models/domainErrors");
const { buildAuditEntry } = require("../../models/auditEntry");
const { assertCourseAccess } = require("../courses/courseService");

const ALLOWED_TARGET_TYPES = new Set(["AI_ANSWER", "QUIZ_QUESTION"]);
const ALLOWED_RATINGS = new Set(["up", "down", "flag"]);
const ALLOWED_REVIEW_STATUSES = new Set(["RESOLVED", "CORRECTED", "DISMISSED"]);

async function submitFeedback(
  { courseId, targetType, targetId, rating = "flag", reason = "", excerpt = "" },
  user,
  repos
) {
  await assertCourseAccess(courseId, user, repos);

  if (!ALLOWED_TARGET_TYPES.has(targetType)) {
    throw new ValidationError('targetType must be "AI_ANSWER" or "QUIZ_QUESTION"');
  }
  if (!targetId || typeof targetId !== "string") {
    throw new ValidationError("targetId is required");
  }
  if (!ALLOWED_RATINGS.has(rating)) {
    throw new ValidationError('rating must be "up", "down", or "flag"');
  }

  return repos.feedback.create({
    ...(repos.driver === "mongo"
      ? {}
      : { id: `fb-${Date.now()}-${Math.floor(Math.random() * 1000)}` }),
    courseId,
    targetType,
    targetId,
    studentId: user.id,
    rating,
    reason: String(reason || "").trim(),
    excerpt: String(excerpt || "").trim(),
    status: rating === "up" ? "ACKNOWLEDGED" : "PENDING",
    teacherNote: "",
    reviewedBy: null,
    createdAt: new Date().toISOString(),
    reviewedAt: null,
  });
}

async function listCourseFeedback(courseId, user, repos) {
  await assertCourseAccess(courseId, user, repos, { requireTeacherOwnership: true });
  const items = await repos.feedback.listByCourse(courseId);
  return [...items].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

async function reviewFeedback(
  { courseId, feedbackId, status, teacherNote = "", disableTarget = false },
  user,
  repos
) {
  await assertCourseAccess(courseId, user, repos, { requireTeacherOwnership: true });
  if (!ALLOWED_REVIEW_STATUSES.has(status)) {
    throw new ValidationError('status must be "RESOLVED", "CORRECTED", or "DISMISSED"');
  }

  const existing = await repos.feedback.findById(feedbackId, courseId);
  if (!existing) {
    throw new NotFoundError("Feedback item not found in this course");
  }

  const now = new Date().toISOString();
  const feedbackPatch = {
    status,
    teacherNote: String(teacherNote || "").trim(),
    reviewedBy: user.id,
    reviewedAt: now,
  };
  const shouldRejectQuestion = Boolean(
    disableTarget && existing.targetType === "QUIZ_QUESTION"
  );
  const questionPatch = shouldRejectQuestion
    ? { status: "REJECTED", reviewedBy: user.id, reviewedAt: now }
    : null;
  const auditEntry = buildAuditEntry(repos, {
    action: "FEEDBACK_REVIEWED",
    actorId: user.id,
    targetId: feedbackId,
    details: { courseId, status, disableTarget: Boolean(disableTarget) },
    createdAt: now,
  });

  if (
    repos.transactions &&
    typeof repos.transactions.reviewFeedbackAndRejectQuestionTx === "function"
  ) {
    const txRes = await repos.transactions.reviewFeedbackAndRejectQuestionTx({
      courseId,
      feedbackId,
      feedbackPatch,
      questionId: shouldRejectQuestion ? existing.targetId : null,
      questionPatch,
      auditEntry,
    });
    return txRes.feedback;
  }

  const updated = await repos.feedback.update(feedbackId, courseId, feedbackPatch);
  if (shouldRejectQuestion) {
    await repos.questions.update(existing.targetId, courseId, questionPatch);
  }
  await repos.auditLogs.create(auditEntry);
  return updated;
}

module.exports = {
  submitFeedback,
  listCourseFeedback,
  reviewFeedback,
};

