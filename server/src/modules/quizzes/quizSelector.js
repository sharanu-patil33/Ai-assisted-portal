// server/src/modules/quizzes/quizSelector.js
// Layer 3: Adaptive Question Selection & Option Shuffling (FR-15, FR-16, SG-08, SG-09)

const { AuthorizationError } = require("../../models/domainErrors");
const { assertCourseAccess } = require("../courses/courseService");
const { determineAdaptiveDifficulty } = require("../analytics/analyticsService");

const ALLOWED_DIFFICULTIES = new Set(["easy", "medium", "hard"]);

function shuffleArray(items = [], rng = Math.random) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function shuffleQuestionOptions(options = [], rng = Math.random) {
  const perm = shuffleArray(
    options.map((_opt, idx) => idx),
    rng
  );
  return {
    options: perm.map((idx) => options[idx]),
    optionOrder: perm,
  };
}

function getFallbackDifficulties(requested) {
  if (requested === "hard") return ["medium", "easy"];
  if (requested === "medium") return ["easy", "hard"];
  return ["medium", "hard"];
}

function applyStudentHistoryFilter(pool, { attempts, topicId, retryMissedOnly, avoidRecentPassedCount, requestedCount }) {
  const topicFilteredAttempts = attempts
    .filter((a) => !topicId || a.topicId === topicId)
    .sort((a, b) => new Date(a.submittedAt) - new Date(b.submittedAt));

  if (retryMissedOnly) {
    const missedIds = new Set();
    for (const att of topicFilteredAttempts) {
      for (const ans of att.answers || []) {
        if (!ans.isCorrect && ans.questionId) missedIds.add(String(ans.questionId));
      }
    }
    const missedPool = pool.filter((q) => missedIds.has(String(q.id)));
    return { pool: missedPool.length > 0 ? missedPool : pool, avoidedRecentRepeatCount: 0 };
  }

  if (avoidRecentPassedCount > 0 && topicFilteredAttempts.length > 0) {
    const recentWindow = topicFilteredAttempts.slice(-avoidRecentPassedCount);
    const recentlyPassedIds = new Set();
    for (const att of recentWindow) {
      for (const ans of att.answers || []) {
        if (ans.isCorrect && ans.questionId) recentlyPassedIds.add(String(ans.questionId));
      }
    }
    if (recentlyPassedIds.size > 0) {
      const freshPool = pool.filter((q) => !recentlyPassedIds.has(String(q.id)));
      const stalePassedPool = pool.filter((q) => recentlyPassedIds.has(String(q.id)));
      if (freshPool.length >= requestedCount) {
        return { pool: freshPool, avoidedRecentRepeatCount: stalePassedPool.length };
      }
      if (freshPool.length > 0) {
        return { pool: [...freshPool, ...stalePassedPool], avoidedRecentRepeatCount: freshPool.length };
      }
    }
  }

  return { pool, avoidedRecentRepeatCount: 0 };
}

async function selectQuizQuestions(
  {
    courseId,
    topicId = null,
    count = 5,
    difficulty = null,
    retryMissedOnly = false,
    shuffleQuestions = true,
    shuffleOptions = true,
    avoidRecentPassedCount = 2,
    rng = Math.random,
    _skipAccessCheck = false,
    _preloadedAttempts = null,
  },
  user,
  repos
) {
  if (!_skipAccessCheck) {
    await assertCourseAccess(courseId, user, repos);
  }
  if (user.role !== "Student" && user.role !== "Teacher" && user.role !== "Admin") {
    throw new AuthorizationError("Unauthorized role");
  }

  const requestedCount = Math.min(Math.max(Number(count) || 5, 1), 20);
  const rawPool = await repos.questions.listByCourse(courseId, {
    topicId: topicId || null,
    status: "APPROVED",
  });

  const dedupMap = new Map();
  for (const q of rawPool) {
    if (q && q.id && !dedupMap.has(q.id)) dedupMap.set(q.id, q);
  }
  let pool = [...dedupMap.values()];

  let avoidedRecentRepeatCount = 0;
  if (user.role === "Student") {
    const attempts = Array.isArray(_preloadedAttempts)
      ? _preloadedAttempts
      : await repos.attempts.listByStudentAndCourse(user.id, courseId);
    const filtered = applyStudentHistoryFilter(pool, {
      attempts,
      topicId,
      retryMissedOnly,
      avoidRecentPassedCount,
      requestedCount,
    });
    pool = filtered.pool;
    avoidedRecentRepeatCount = filtered.avoidedRecentRepeatCount;
  }

  const orderedPool = (baseList) => (shuffleQuestions ? shuffleArray(baseList, rng) : [...baseList]);
  const requestedDifficulty =
    difficulty && ALLOWED_DIFFICULTIES.has(difficulty) ? difficulty : null;

  let chosen = [];
  let fallbackApplied = false;
  let fallbackReason = null;

  if (requestedDifficulty) {
    const exactMatches = orderedPool(pool.filter((q) => q.difficulty === requestedDifficulty));
    if (exactMatches.length >= requestedCount) {
      chosen = exactMatches.slice(0, requestedCount);
    } else {
      chosen = [...exactMatches];
      const chosenIds = new Set(chosen.map((q) => q.id));
      const remainingPool = orderedPool(pool.filter((q) => !chosenIds.has(q.id)));

      for (const altDiff of getFallbackDifficulties(requestedDifficulty)) {
        if (chosen.length >= requestedCount) break;
        for (const item of remainingPool.filter((q) => q.difficulty === altDiff)) {
          if (chosen.length >= requestedCount) break;
          if (!chosenIds.has(item.id)) {
            chosen.push(item);
            chosenIds.add(item.id);
          }
        }
      }

      fallbackApplied = chosen.some((q) => q.difficulty !== requestedDifficulty);
      if (fallbackApplied) {
        fallbackReason = `Insufficient approved "${requestedDifficulty}" questions (${exactMatches.length}/${requestedCount}); supplemented transparently from available difficulties.`;
      }
    }
  } else {
    chosen = orderedPool(pool).slice(0, requestedCount);
  }

  const finalSeen = new Set();
  const dedupedChosen = [];
  for (const q of chosen) {
    if (!finalSeen.has(q.id)) {
      finalSeen.add(q.id);
      dedupedChosen.push(q);
    }
  }

  const deliveredDifficulties = [...new Set(dedupedChosen.map((q) => q.difficulty))];
  const actualDifficulty =
    deliveredDifficulties.length === 1
      ? deliveredDifficulties[0]
      : deliveredDifficulties.length > 1
      ? requestedDifficulty || deliveredDifficulties[0]
      : requestedDifficulty || "easy";

  const questions = dedupedChosen.map((q) => {
    const optPayload = shuffleOptions
      ? shuffleQuestionOptions(q.options || [], rng)
      : { options: [...(q.options || [])], optionOrder: (q.options || []).map((_o, i) => i) };
    return {
      id: q.id,
      courseId: q.courseId,
      topicId: q.topicId,
      prompt: q.prompt,
      options: optPayload.options,
      optionOrder: optPayload.optionOrder,
      difficulty: q.difficulty,
      sourceFile: q.sourceFile,
      sourcePage: q.sourcePage,
    };
  });

  return {
    questions,
    requestedDifficulty,
    actualDifficulty,
    deliveredDifficulties,
    fallbackApplied,
    fallbackReason,
    avoidedRecentRepeatCount,
  };
}

async function buildQuizForStudent(params, user, repos) {
  const selected = await selectQuizQuestions(params, user, repos);
  return selected.questions;
}

async function buildAdaptiveQuizForStudent(
  { courseId, topicId = null, count = 5, difficulty = null, retryMissedOnly = false },
  user,
  repos
) {
  await assertCourseAccess(courseId, user, repos);
  const studentAttempts =
    !difficulty && user.role === "Student"
      ? await repos.attempts.listByStudentAndCourse(user.id, courseId)
      : null;

  const adaptive = difficulty
    ? { difficulty, adaptiveScore: null, windowSize: 0, reason: "Selected manually" }
    : await determineAdaptiveDifficulty(
        { courseId, topicId, studentId: user.id, preloadedAttempts: studentAttempts },
        repos
      );

  const selected = await selectQuizQuestions(
    {
      courseId,
      topicId,
      count,
      difficulty: adaptive.difficulty,
      retryMissedOnly: Boolean(retryMissedOnly),
      _skipAccessCheck: true,
      _preloadedAttempts: studentAttempts,
    },
    user,
    repos
  );

  return {
    difficulty: selected.actualDifficulty,
    requestedDifficulty: selected.requestedDifficulty,
    actualDifficulty: selected.actualDifficulty,
    deliveredDifficulties: selected.deliveredDifficulties,
    fallbackApplied: selected.fallbackApplied,
    fallbackReason: selected.fallbackReason,
    avoidedRecentRepeatCount: selected.avoidedRecentRepeatCount,
    adaptiveScore: adaptive.adaptiveScore ?? null,
    adaptiveWindowSize: adaptive.windowSize ?? 0,
    adaptiveReason: adaptive.reason,
    questions: selected.questions,
  };
}

module.exports = {
  ALLOWED_DIFFICULTIES,
  shuffleArray,
  shuffleQuestionOptions,
  selectQuizQuestions,
  buildQuizForStudent,
  buildAdaptiveQuizForStudent,
};
