// server/src/modules/assessment/assessmentService.js
// Layer 3: Assessment domain service (FR-15, FR-17, ADR-004)

const {
  ValidationError,
  AuthorizationError,
  ConflictError,
  NotFoundError,
} = require("../../models/domainErrors");
const { assertCourseAccess } = require("../courses/courseService");
const { computeTopicMasteryForStudent } = require("../analytics/analyticsService");

async function submitQuizAttempt(
  { courseId, topicId = null, difficulty = "medium", answers, timeTakenSec = 0, clientAttemptId = null },
  user,
  repos
) {
  const course = await assertCourseAccess(courseId, user, repos);
  if (!user || user.role !== "Student") {
    throw new AuthorizationError("Only enrolled students can submit graded quiz attempts");
  }

  if (!Array.isArray(answers) || answers.length === 0) {
    throw new ValidationError("answers must be a non-empty array");
  }

  // Prevent duplicate quiz submission (FM-06)
  if (clientAttemptId) {
    let existing = null;
    if (typeof repos.attempts.findByClientAttemptId === "function") {
      existing = await repos.attempts.findByClientAttemptId(
        user.id,
        courseId,
        clientAttemptId
      );
    } else {
      const priorAttempts = await repos.attempts.listByStudentAndCourse(user.id, courseId);
      existing = priorAttempts.find((a) => a.clientAttemptId === clientAttemptId) || null;
    }
    if (existing) {
      throw new ConflictError("This quiz attempt has already been submitted", {
        attemptId: existing.id,
      });
    }
  }

  const gradedAnswers = [];
  for (const entry of answers) {
    if (!entry || !entry.questionId) {
      throw new ValidationError("Each answer must specify questionId");
    }
    const question = await repos.questions.findById(entry.questionId, courseId);
    if (!question || question.status !== "APPROVED") {
      throw new NotFoundError(
        `Approved question ${entry.questionId} not found in this course`
      );
    }

    const selectedIndex = Number(entry.selectedIndex);
    const isCorrect = selectedIndex === question.correctIndex;
    gradedAnswers.push({
      questionId: question.id,
      snapshotStatus: "complete",
      topicId: question.topicId,
      prompt: question.prompt,
      options: question.options,
      selectedIndex,
      correctIndex: question.correctIndex,
      isCorrect,
      explanation: question.explanation,
      sourceFile: question.sourceFile,
      sourcePage: question.sourcePage,
      materialVersion: question.materialVersion || null,
    });
  }

  const correctCount = gradedAnswers.filter((a) => a.isCorrect).length;
  const totalQuestions = gradedAnswers.length;
  const scorePercent = Math.round((correctCount / totalQuestions) * 100);
  const resolvedTopicId = topicId || gradedAnswers[0].topicId || null;
  const submittedAt = new Date().toISOString();

  const attemptPayload = {
    ...(repos.driver === "mongo"
      ? {}
      : { id: `att-${Date.now()}-${Math.floor(Math.random() * 1000)}` }),
    clientAttemptId: clientAttemptId || null,
    courseId,
    topicId: resolvedTopicId,
    studentId: user.id,
    difficulty,
    totalQuestions,
    correctCount,
    scorePercent,
    timeTakenSec: Math.max(0, Number(timeTakenSec) || 0),
    answers: gradedAnswers,
    submittedAt,
  };

  const activityPayload = resolvedTopicId
    ? {
        ...(repos.driver === "mongo" ? {} : { id: `act-${Date.now()}` }),
        studentId: user.id,
        courseId,
        topicId: resolvedTopicId,
        type: "QUIZ_ATTEMPT",
        scorePercent,
        createdAt: submittedAt,
      }
    : null;

  if (repos.transactions && typeof repos.transactions.submitQuizAttemptTx === "function") {
    let masteryRecord = null;
    if (resolvedTopicId && repos.masteryRecords) {
      const priorMasteryList = await computeTopicMasteryForStudent(
        course,
        user.id,
        {
          attempts: {
            listByStudentAndCourse: async (sId, cId) => [
              ...(await repos.attempts.listByStudentAndCourse(sId, cId)),
              attemptPayload,
            ],
          },
          activities: repos.activities,
        }
      );
      const topicMastery = priorMasteryList.find((m) => m.topicId === resolvedTopicId);
      if (topicMastery) {
        masteryRecord = {
          courseId,
          studentId: user.id,
          topicId: resolvedTopicId,
          masteryScore: topicMastery.masteryScore,
          classification: topicMastery.classification,
          attemptsCount: topicMastery.attemptsCount,
          doubtCount: topicMastery.doubtCount,
          materialReads: topicMastery.materialReads,
          completed: topicMastery.completed,
          formulaVersion: topicMastery.formulaVersion,
        };
      }
    }

    const txRes = await repos.transactions.submitQuizAttemptTx({
      attempt: attemptPayload,
      activity: activityPayload,
      masteryRecord,
    });
    return txRes.attempt;
  }

  const savedAttempt = await repos.attempts.create(attemptPayload);
  if (activityPayload) {
    await repos.activities.create(activityPayload);
  }
  return savedAttempt;
}

async function listAttemptsForStudent(courseId, user, repos) {
  await assertCourseAccess(courseId, user, repos);
  const attempts = await repos.attempts.listByStudentAndCourse(user.id, courseId);
  return [...attempts].sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt));
}

module.exports = {
  submitQuizAttempt,
  listAttemptsForStudent,
};

