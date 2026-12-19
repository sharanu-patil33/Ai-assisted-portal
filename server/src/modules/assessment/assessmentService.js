// server/src/modules/assessment/assessmentService.js
// Layer 3: Assessment domain service (FR-15, FR-17, ADR-004)

const {
  ValidationError,
  AuthorizationError,
  ConflictError,
  NotFoundError,
} = require("../../models/domainErrors");
const { assertCourseAccess } = require("../courses/courseService");
const {
  computeTopicMasteryForStudent,
  determineAdaptiveDifficulty,
  parseAnalyticsFilters,
} = require("../analytics/analyticsService");
const notificationService = require("../notifications/notificationService");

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
  let priorAttempts = null;
  if (clientAttemptId) {
    let existing = null;
    if (typeof repos.attempts.findByClientAttemptId === "function") {
      existing = await repos.attempts.findByClientAttemptId(
        user.id,
        courseId,
        clientAttemptId
      );
    } else {
      priorAttempts = await repos.attempts.listByStudentAndCourse(user.id, courseId);
      existing = priorAttempts.find((a) => a.clientAttemptId === clientAttemptId) || null;
    }
    if (existing) {
      throw new ConflictError("This quiz attempt has already been submitted", {
        attemptId: existing.id,
      });
    }
  }

  const gradedAnswers = [];
  const uniqueQuestionIds = [];
  const seenQuestionIds = new Set();
  for (const entry of answers) {
    if (!entry || !entry.questionId) {
      throw new ValidationError("Each answer must specify questionId");
    }
    if (!seenQuestionIds.has(entry.questionId)) {
      seenQuestionIds.add(entry.questionId);
      uniqueQuestionIds.push(entry.questionId);
    }
  }

  const fetchedQuestions =
    typeof repos.questions.findByIds === "function"
      ? await repos.questions.findByIds(uniqueQuestionIds, courseId)
      : await Promise.all(
          uniqueQuestionIds.map((qId) => repos.questions.findById(qId, courseId))
        );
  const questionMap = new Map(
    (fetchedQuestions || []).filter(Boolean).map((q) => [q.id, q])
  );

  for (const entry of answers) {
    const question = questionMap.get(entry.questionId) || null;
    if (!question || question.status !== "APPROVED") {
      throw new NotFoundError(
        `Approved question ${entry.questionId} not found in this course`
      );
    }

    let selectedIndex = Number(entry.selectedIndex);
    if (
      Array.isArray(entry.optionOrder) &&
      entry.optionOrder.length === question.options.length &&
      Number.isInteger(selectedIndex) &&
      selectedIndex >= 0 &&
      selectedIndex < entry.optionOrder.length &&
      new Set(entry.optionOrder).size === question.options.length &&
      entry.optionOrder.every(
        (idx) => Number.isInteger(idx) && idx >= 0 && idx < question.options.length
      )
    ) {
      selectedIndex = entry.optionOrder[selectedIndex];
    } else if (typeof entry.selectedOption === "string" && entry.selectedOption.trim()) {
      const matchedOptIdx = question.options.findIndex((o) => o === entry.selectedOption);
      if (matchedOptIdx !== -1) {
        selectedIndex = matchedOptIdx;
      }
    }

    const isCorrect = Number.isInteger(selectedIndex) && selectedIndex === question.correctIndex;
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
        difficulty,
        correctCount,
        totalQuestions,
        scorePercent,
        createdAt: submittedAt,
      }
    : null;

  let masteryRecord = null;
  if (resolvedTopicId) {
    if (!Array.isArray(priorAttempts)) {
      priorAttempts = await repos.attempts.listByStudentAndCourse(user.id, courseId, {
        includeAnswers: false,
      });
    }
    const computedList = await computeTopicMasteryForStudent(
      course,
      user.id,
      {
        attempts: {
          listByStudentAndCourse: async () => [...priorAttempts, attemptPayload],
        },
        activities: repos.activities,
      }
    );
    const topicMastery = computedList.find((m) => m.topicId === resolvedTopicId);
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
        factorBreakdown: topicMastery.factorBreakdown,
        lastActivityAt: submittedAt,
      };
    }
  }

  let savedAttempt;
  if (repos.transactions && typeof repos.transactions.submitQuizAttemptTx === "function") {
    const txRes = await repos.transactions.submitQuizAttemptTx({
      attempt: attemptPayload,
      activity: activityPayload,
      masteryRecord: repos.masteryRecords ? masteryRecord : null,
    });
    savedAttempt = txRes.attempt;
  } else {
    savedAttempt = await repos.attempts.create(attemptPayload);
    if (activityPayload) {
      await repos.activities.create({
        ...activityPayload,
        attemptId: savedAttempt.id,
      });
    }
    if (masteryRecord && repos.masteryRecords && typeof repos.masteryRecords.upsert === "function") {
      await repos.masteryRecords.upsert(masteryRecord);
    }
  }

  // Trigger idempotent revision reminder when performance indicates weak/struggling mastery
  if (
    resolvedTopicId &&
    (scorePercent < 60 || (masteryRecord && masteryRecord.classification === "weak"))
  ) {
    try {
      const courseTopic = (course.units || [])
        .flatMap((u) => u.topics || [])
        .find((t) => (t.topicId || t.id) === resolvedTopicId);
      const mats = repos.materials
        ? await repos.materials.listByCourse(courseId, { includeHidden: false })
        : [];
      const linkedMat =
        mats.find((m) => m.topicId === resolvedTopicId && m.status === "INDEXED") || null;
      const combinedAttempts = Array.isArray(priorAttempts)
        ? [...priorAttempts, { ...attemptPayload, id: savedAttempt.id }]
        : null;
      const nextAdaptive = await determineAdaptiveDifficulty(
        {
          courseId,
          topicId: resolvedTopicId,
          studentId: user.id,
          preloadedAttempts: combinedAttempts,
        },
        repos
      );
      await notificationService.createRevisionReminder(
        {
          studentId: user.id,
          courseId,
          courseTitle: course.code || course.title,
          topicId: resolvedTopicId,
          topicTitle: courseTopic ? courseTopic.title : resolvedTopicId,
          masteryScore: masteryRecord ? masteryRecord.masteryScore : scorePercent,
          recommendedDifficulty: nextAdaptive.difficulty,
          materialId: linkedMat ? linkedMat.id : null,
          reason: `Recent quiz score (${scorePercent}%) on ${
            courseTopic ? courseTopic.title : resolvedTopicId
          } fell below 60%. Review material and retry a ${nextAdaptive.difficulty} quiz.`,
          preverifiedStudent: user.active !== false,
          preverifiedEnrolled: true,
        },
        repos
      );
    } catch (_reminderErr) {
      // Non-fatal: committed quiz attempt must never fail because of optional reminder dispatch
    }
  }

  return savedAttempt;
}

async function listAttemptsForStudent(courseId, user, repos, rawFilters = {}) {
  await assertCourseAccess(courseId, user, repos);
  const filters = parseAnalyticsFilters(rawFilters);
  if (filters.studentId && filters.studentId !== user.id) {
    throw new AuthorizationError("Students can only access their own quiz attempts");
  }
  const queryFilter = {
    topicId: filters.topicId,
    difficulty: filters.difficulty,
    fromDate: filters.fromDate,
    toDate: filters.toDate,
  };
  const attempts = await repos.attempts.listByStudentAndCourse(user.id, courseId, queryFilter);
  return [...attempts].sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt));
}

module.exports = {
  submitQuizAttempt,
  listAttemptsForStudent,
};

