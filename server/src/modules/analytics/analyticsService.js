// server/src/modules/analytics/analyticsService.js
// Layer 3: Learning Analytics, Topic Mastery, Adaptive Difficulty & Dashboards
// (FR-16, FR-17, FR-18, FR-21, FR-22, FR-23, ADR-005)

const {
  AuthorizationError,
  ValidationError,
  NotFoundError,
  StudentNotFoundError,
} = require("../../models/domainErrors");
const { assertCourseAccess } = require("../courses/courseService");

const MASTERY_FORMULA_VERSION = "v2.0";
const MS_PER_DAY = 24 * 60 * 60 * 1000;

const DEFAULT_MASTERY_CONFIG = Object.freeze({
  halfLifeDays: Number(process.env.MASTERY_HALF_LIFE_DAYS) || 14,
  doubtWindowDays: Number(process.env.MASTERY_DOUBT_WINDOW_DAYS) || 14,
  quizWeight: 0.9,
  engagementWeight: 0.1,
  trendClampMin: -8,
  trendClampMax: 8,
  doubtPenaltyMax: 15,
  perExtraDoubtPenalty: 4,
  noAttemptMaxScore: 45,
  noAttemptDoubtPenaltyPerItem: 5,
  strongThreshold: 75,
  moderateThreshold: 50,
  completionThreshold: 60,
});

function clamp(min, max, val) {
  return Math.max(min, Math.min(max, val));
}

function resolveMasteryConfig(overrides = {}) {
  return {
    ...DEFAULT_MASTERY_CONFIG,
    ...(overrides && typeof overrides === "object" ? overrides : {}),
  };
}

function parseFilterDate(raw, endOfDayIfDateOnly = false, fieldName = "date") {
  if (raw === undefined || raw === null || raw === "") return null;
  const str = String(raw).trim();
  if (!str) return null;
  const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(str);
  const normalized = isDateOnly
    ? `${str}T${endOfDayIfDateOnly ? "23:59:59.999Z" : "00:00:00.000Z"}`
    : str;
  const d = new Date(normalized);
  if (!Number.isFinite(d.getTime())) {
    throw new ValidationError(`Invalid ${fieldName} query parameter`);
  }
  return d;
}

function parseAnalyticsFilters(raw = {}) {
  const topicId = raw.topicId ? String(raw.topicId).trim() : null;
  const studentId = raw.studentId ? String(raw.studentId).trim() : null;
  const difficulty = raw.difficulty ? String(raw.difficulty).trim().toLowerCase() : null;
  if (difficulty && !["easy", "medium", "hard"].includes(difficulty)) {
    throw new ValidationError("difficulty must be easy, medium, or hard");
  }
  const fromDate = parseFilterDate(raw.fromDate, false, "fromDate");
  const toDate = parseFilterDate(raw.toDate, true, "toDate");
  if (fromDate && toDate && fromDate.getTime() > toDate.getTime()) {
    throw new ValidationError("fromDate cannot be after toDate");
  }
  return { topicId, studentId, difficulty, fromDate, toDate };
}

function computeStudyConsistency(attempts = [], activities = [], nowMs = Date.now()) {
  const dayKeys = new Set();
  let maxTs = null;
  const recordTs = (tsRaw) => {
    if (!tsRaw) return;
    const ms = new Date(tsRaw).getTime();
    if (!Number.isFinite(ms)) return;
    dayKeys.add(new Date(ms).toISOString().slice(0, 10));
    if (maxTs === null || ms > maxTs) maxTs = ms;
  };
  for (const a of attempts) recordTs(a.submittedAt);
  for (const act of activities) recordTs(act.createdAt);

  const todayDate = new Date(nowMs);
  const todayUtcMs = Date.UTC(
    todayDate.getUTCFullYear(),
    todayDate.getUTCMonth(),
    todayDate.getUTCDate()
  );
  const toUtcDayKey = (offsetDays) =>
    new Date(todayUtcMs - offsetDays * MS_PER_DAY).toISOString().slice(0, 10);

  let activeDaysLast7 = 0;
  for (let d = 0; d < 7; d += 1) {
    if (dayKeys.has(toUtcDayKey(d))) activeDaysLast7 += 1;
  }
  let activeDaysLast30 = 0;
  for (let d = 0; d < 30; d += 1) {
    if (dayKeys.has(toUtcDayKey(d))) activeDaysLast30 += 1;
  }

  // Current streak counts consecutive UTC days ending today (or yesterday if today not yet logged)
  let streakOffset = dayKeys.has(toUtcDayKey(0)) ? 0 : dayKeys.has(toUtcDayKey(1)) ? 1 : -1;
  let currentStreakDays = 0;
  if (streakOffset !== -1) {
    while (dayKeys.has(toUtcDayKey(streakOffset + currentStreakDays))) {
      currentStreakDays += 1;
    }
  }

  return {
    totalActiveDays: dayKeys.size,
    activeDaysLast7,
    activeDaysLast30,
    currentStreakDays,
    lastActiveAt: maxTs !== null ? new Date(maxTs).toISOString() : null,
  };
}

function buildActivityTrendSeries(activities = [], nowMs = Date.now(), daysCount = 14, weeksCount = 4) {
  const todayDate = new Date(nowMs);
  const todayUtcMs = Date.UTC(
    todayDate.getUTCFullYear(),
    todayDate.getUTCMonth(),
    todayDate.getUTCDate()
  );

  const dailyMap = new Map();
  const dailySeries = [];
  for (let d = daysCount - 1; d >= 0; d -= 1) {
    const key = new Date(todayUtcMs - d * MS_PER_DAY).toISOString().slice(0, 10);
    const bucket = {
      date: key,
      label: key.slice(5),
      total: 0,
      MATERIAL_READ: 0,
      AI_DOUBT: 0,
      AI_FOLLOW_UP: 0,
      QUIZ_ATTEMPT: 0,
    };
    dailyMap.set(key, bucket);
    dailySeries.push(bucket);
  }

  const weeklySeries = [];
  for (let w = weeksCount - 1; w >= 0; w -= 1) {
    const endMs = todayUtcMs - w * 7 * MS_PER_DAY + (MS_PER_DAY - 1);
    const startMs = endMs - 7 * MS_PER_DAY + 1;
    weeklySeries.push({
      label: `W${weeksCount - w}`,
      weekStart: new Date(startMs).toISOString().slice(0, 10),
      weekEnd: new Date(endMs).toISOString().slice(0, 10),
      startMs,
      endMs,
      total: 0,
      MATERIAL_READ: 0,
      AI_DOUBT: 0,
      AI_FOLLOW_UP: 0,
      QUIZ_ATTEMPT: 0,
    });
  }

  for (const act of activities) {
    const ms = new Date(act.createdAt).getTime();
    if (!Number.isFinite(ms)) continue;
    const type = ALLOWED_ACTIVITY_TYPES.has(act.type) ? act.type : null;
    const dayKey = new Date(ms).toISOString().slice(0, 10);
    const daily = dailyMap.get(dayKey);
    if (daily) {
      daily.total += 1;
      if (type) daily[type] += 1;
    }
    const weekly = weeklySeries.find((wk) => ms >= wk.startMs && ms <= wk.endMs);
    if (weekly) {
      weekly.total += 1;
      if (type) weekly[type] += 1;
    }
  }

  return {
    daily14d: dailySeries,
    weekly4w: weeklySeries.map(({ startMs, endMs, ...rest }) => rest),
  };
}

function buildQuizAnalytics(attempts = []) {
  let totalCorrect = 0;
  let totalAnswered = 0;
  let totalQuizTimeSec = 0;
  const diffBuckets = {
    easy: { difficulty: "easy", attempts: 0, correctAnswers: 0, totalQuestions: 0, scoreSum: 0 },
    medium: { difficulty: "medium", attempts: 0, correctAnswers: 0, totalQuestions: 0, scoreSum: 0 },
    hard: { difficulty: "hard", attempts: 0, correctAnswers: 0, totalQuestions: 0, scoreSum: 0 },
  };

  for (const a of attempts) {
    const correct = Number(a.correctCount) || 0;
    const totalQ = Number(a.totalQuestions) || (Array.isArray(a.answers) ? a.answers.length : 0);
    totalCorrect += correct;
    totalAnswered += totalQ;
    totalQuizTimeSec += Number(a.timeTakenSec) || 0;

    const diff = diffBuckets[a.difficulty] ? a.difficulty : "medium";
    diffBuckets[diff].attempts += 1;
    diffBuckets[diff].correctAnswers += correct;
    diffBuckets[diff].totalQuestions += totalQ;
    diffBuckets[diff].scoreSum += Number(a.scorePercent) || 0;
  }

  return {
    totalAttempts: attempts.length,
    totalCorrect,
    totalAnswered,
    overallAccuracy: totalAnswered > 0 ? Math.round((totalCorrect / totalAnswered) * 100) : 0,
    totalQuizTimeSec,
    difficultyBreakdown: Object.values(diffBuckets).map((b) => ({
      difficulty: b.difficulty,
      attempts: b.attempts,
      correctAnswers: b.correctAnswers,
      totalQuestions: b.totalQuestions,
      accuracyPercent:
        b.totalQuestions > 0 ? Math.round((b.correctAnswers / b.totalQuestions) * 100) : null,
      avgScore: b.attempts > 0 ? Math.round(b.scoreSum / b.attempts) : null,
    })),
  };
}

function summarizeTopicAttemptStats(sortedAttempts = []) {
  if (sortedAttempts.length === 0) {
    return {
      averageAccuracy: null,
      bestScore: null,
      performanceTrendDirection: "no_data",
    };
  }
  const scores = sortedAttempts.map((a) =>
    Number.isFinite(Number(a.scorePercent)) ? Number(a.scorePercent) : 0
  );
  const averageAccuracy = Math.round(scores.reduce((sum, s) => sum + s, 0) / scores.length);
  const bestScore = Math.max(...scores);
  let performanceTrendDirection = "baseline";
  if (scores.length >= 2) {
    const delta = scores[scores.length - 1] - scores[scores.length - 2];
    if (delta >= 5) performanceTrendDirection = "improving";
    else if (delta <= -5) performanceTrendDirection = "declining";
    else performanceTrendDirection = "stable";
  }
  return { averageAccuracy, bestScore, performanceTrendDirection };
}

function classifySampleConfidence(attemptsCount, distinctStudentsCount) {
  return attemptsCount < 3 || distinctStudentsCount < 2 ? "low_sample" : "sufficient";
}

function computeTopicMasteryFromData(topics, attempts = [], activities = [], options = {}) {
  const attemptsByTopic = new Map();
  for (const a of attempts) {
    if (!a.topicId) continue;
    if (!attemptsByTopic.has(a.topicId)) attemptsByTopic.set(a.topicId, []);
    attemptsByTopic.get(a.topicId).push(a);
  }
  const activitiesByTopic = new Map();
  for (const act of activities) {
    if (!act.topicId) continue;
    if (!activitiesByTopic.has(act.topicId)) activitiesByTopic.set(act.topicId, []);
    activitiesByTopic.get(act.topicId).push(act);
  }
  return topics.map((topic) =>
    computeSingleTopicMastery(
      topic,
      attemptsByTopic.get(topic.id) || [],
      activitiesByTopic.get(topic.id) || [],
      options
    )
  );
}

function flattenCourseTopics(course) {
  const topics = [];
  for (const unit of course.units || []) {
    for (const topic of unit.topics || []) {
      const canonicalTopicId = topic.topicId || topic.id;
      const prereqIds = Array.isArray(topic.prerequisiteTopicIds)
        ? topic.prerequisiteTopicIds.filter(Boolean).map(String)
        : topic.prerequisiteTopicId
        ? [String(topic.prerequisiteTopicId)]
        : [];
      topics.push({
        ...topic,
        id: canonicalTopicId,
        topicId: canonicalTopicId,
        prerequisiteTopicIds: prereqIds,
        prerequisiteTopicId: prereqIds[0] || null,
        unitId: unit.unitId || unit.id,
        unitTitle: unit.title,
      });
    }
  }
  return topics;
}

function classifyMastery(score, hasActivityOrAttempts, config = DEFAULT_MASTERY_CONFIG) {
  if (!hasActivityOrAttempts) return "not_started";
  if (score >= config.strongThreshold) return "strong";
  if (score >= config.moderateThreshold) return "moderate";
  return "weak";
}

function computeSingleTopicMastery(topic, topicAttempts = [], topicActivities = [], options = {}) {
  const cfg = resolveMasteryConfig(options.config);
  const referenceMs = options.now ? new Date(options.now).getTime() : Date.now();
  const doubtWindowCutoffMs = referenceMs - cfg.doubtWindowDays * MS_PER_DAY;

  const sortedAttempts = [...topicAttempts].sort(
    (a, b) => new Date(a.submittedAt) - new Date(b.submittedAt)
  );
  const initialDoubts = topicActivities.filter(
    (act) => act.type === "AI_DOUBT" && act.interactionKind !== "FOLLOW_UP"
  );
  const recentDoubts = initialDoubts.filter((act) => {
    const ts = new Date(act.createdAt).getTime();
    return Number.isFinite(ts) ? ts >= doubtWindowCutoffMs : true;
  });
  const followUps = topicActivities.filter(
    (act) => act.type === "AI_FOLLOW_UP" || act.interactionKind === "FOLLOW_UP"
  );
  const reads = topicActivities.filter((act) => act.type === "MATERIAL_READ");

  // Material engagement M normalized to [0, 10]: 1 distinct read = 5, 2+ distinct reads = 10
  const distinctReadKeys = new Set(
    reads.map((r) =>
      r.materialId
        ? `mat:${String(r.materialId)}`
        : `day:${new Date(r.createdAt || referenceMs).toISOString().slice(0, 10)}`
    )
  );
  const materialEngagement = clamp(0, 10, distinctReadKeys.size * 5);

  const allTimestamps = [
    ...sortedAttempts.map((a) => new Date(a.submittedAt).getTime()),
    ...topicActivities.map((act) => new Date(act.createdAt).getTime()),
  ].filter((ms) => Number.isFinite(ms));
  const lastActivityAt =
    allTimestamps.length > 0 ? new Date(Math.max(...allTimestamps)).toISOString() : null;

  if (sortedAttempts.length === 0) {
    const hasRelevantActivity =
      reads.length > 0 || initialDoubts.length > 0 || followUps.length > 0;
    if (!hasRelevantActivity) {
      const factorBreakdown = {
        quizAccuracy: 0,
        learningTrend: 0,
        materialEngagement: 0,
        aiDoubtPenalty: 0,
        masteryScore: 0,
        masteryStatus: "not_started",
        formulaVersion: MASTERY_FORMULA_VERSION,
      };
      return {
        topicId: topic.id,
        topicTitle: topic.title,
        unitTitle: topic.unitTitle,
        prerequisiteTopicId: topic.prerequisiteTopicId || null,
        prerequisiteTopicIds: topic.prerequisiteTopicIds || [],
        masteryScore: 0,
        classification: "not_started",
        attemptsCount: 0,
        latestScore: null,
        doubtCount: 0,
        followUpCount: 0,
        materialReads: 0,
        completed: false,
        lastActivityAt: null,
        averageAccuracy: null,
        bestScore: null,
        performanceTrendDirection: "no_data",
        formulaVersion: MASTERY_FORMULA_VERSION,
        factorBreakdown,
      };
    }

    const aiDoubtPenalty = clamp(
      0,
      cfg.doubtPenaltyMax,
      recentDoubts.length * cfg.noAttemptDoubtPenaltyPerItem
    );
    const engagementScore = Math.round(materialEngagement * 4.5);
    const masteryScore = Math.round(
      clamp(0, cfg.noAttemptMaxScore, engagementScore - aiDoubtPenalty)
    );
    const factorBreakdown = {
      quizAccuracy: 0,
      learningTrend: 0,
      materialEngagement: Number(materialEngagement.toFixed(2)),
      aiDoubtPenalty: Number(aiDoubtPenalty.toFixed(2)),
      masteryScore,
      masteryStatus: "weak",
      formulaVersion: MASTERY_FORMULA_VERSION,
    };

    return {
      topicId: topic.id,
      topicTitle: topic.title,
      unitTitle: topic.unitTitle,
      prerequisiteTopicId: topic.prerequisiteTopicId || null,
      prerequisiteTopicIds: topic.prerequisiteTopicIds || [],
      masteryScore,
      classification: "weak",
      attemptsCount: 0,
      latestScore: null,
      averageAccuracy: null,
      bestScore: null,
      performanceTrendDirection: "no_data",
      doubtCount: initialDoubts.length,
      followUpCount: followUps.length,
      materialReads: reads.length,
      completed: false,
      lastActivityAt,
      formulaVersion: MASTERY_FORMULA_VERSION,
      factorBreakdown,
    };
  }

  // Time-decayed quiz accuracy A using 14-day half-life
  let weightedSum = 0;
  let totalWeight = 0;
  for (const att of sortedAttempts) {
    const score = Number.isFinite(Number(att.scorePercent)) ? Number(att.scorePercent) : 0;
    const attMs = new Date(att.submittedAt).getTime();
    const ageDays = Number.isFinite(attMs) ? Math.max(0, (referenceMs - attMs) / MS_PER_DAY) : 0;
    const weight = Math.pow(0.5, ageDays / cfg.halfLifeDays);
    weightedSum += score * weight;
    totalWeight += weight;
  }
  const quizAccuracy = totalWeight > 0 ? weightedSum / totalWeight : 0;

  // Learning trend T: difference between latest and previous quiz performance, clamped [-8, +8]
  const latest = sortedAttempts[sortedAttempts.length - 1];
  const prev = sortedAttempts.length > 1 ? sortedAttempts[sortedAttempts.length - 2] : null;
  const learningTrend = prev
    ? clamp(cfg.trendClampMin, cfg.trendClampMax, (latest.scorePercent - prev.scorePercent) * 0.2)
    : 0;

  // AI Doubt Penalty D over 14-day window (AI_FOLLOW_UP excluded)
  const aiDoubtPenalty = clamp(
    0,
    cfg.doubtPenaltyMax,
    Math.max(0, recentDoubts.length - 1) * cfg.perExtraDoubtPenalty
  );

  const rawMastery =
    cfg.quizWeight * quizAccuracy +
    cfg.engagementWeight * materialEngagement * 10 +
    learningTrend -
    aiDoubtPenalty;
  const masteryScore = Math.round(clamp(0, 100, rawMastery));
  const classification = classifyMastery(masteryScore, true, cfg);
  const completed = masteryScore >= cfg.completionThreshold && sortedAttempts.length >= 1;

  const factorBreakdown = {
    quizAccuracy: Number(quizAccuracy.toFixed(2)),
    learningTrend: Number(learningTrend.toFixed(2)),
    materialEngagement: Number(materialEngagement.toFixed(2)),
    aiDoubtPenalty: Number(aiDoubtPenalty.toFixed(2)),
    masteryScore,
    masteryStatus: classification,
    formulaVersion: MASTERY_FORMULA_VERSION,
  };

  const attemptStats = summarizeTopicAttemptStats(sortedAttempts);

  return {
    topicId: topic.id,
    topicTitle: topic.title,
    unitTitle: topic.unitTitle,
    prerequisiteTopicId: topic.prerequisiteTopicId || null,
    prerequisiteTopicIds: topic.prerequisiteTopicIds || [],
    masteryScore,
    classification,
    attemptsCount: sortedAttempts.length,
    latestScore: latest.scorePercent,
    averageAccuracy: attemptStats.averageAccuracy,
    bestScore: attemptStats.bestScore,
    performanceTrendDirection: attemptStats.performanceTrendDirection,
    doubtCount: initialDoubts.length,
    followUpCount: followUps.length,
    materialReads: reads.length,
    completed,
    lastActivityAt,
    formulaVersion: MASTERY_FORMULA_VERSION,
    factorBreakdown,
  };
}

async function computeTopicMasteryForStudent(course, studentId, repos, options = {}) {
  const topics = flattenCourseTopics(course);
  const [attempts, activities] = await Promise.all([
    Array.isArray(options.preloadedAttempts)
      ? options.preloadedAttempts
      : repos.attempts.listByStudentAndCourse(studentId, course.id),
    Array.isArray(options.preloadedActivities)
      ? options.preloadedActivities
      : repos.activities.listByStudentAndCourse(studentId, course.id),
  ]);

  return computeTopicMasteryFromData(topics, attempts, activities, options);
}

async function syncTopicMastery(courseOrId, studentId, topicId, repos, options = {}) {
  if (!topicId || !repos || !repos.masteryRecords) return null;
  const course =
    typeof courseOrId === "string"
      ? await repos.courses.findById(courseOrId)
      : courseOrId;
  if (!course) return null;

  const list = await computeTopicMasteryForStudent(course, studentId, repos, options);
  const record = list.find((m) => m.topicId === topicId);
  if (!record) return null;

  const existing =
    typeof repos.masteryRecords.findByTopic === "function"
      ? await repos.masteryRecords.findByTopic(course.id, studentId, topicId)
      : null;

  const existingFb = existing && existing.factorBreakdown ? existing.factorBreakdown : null;
  const unchanged =
    existing &&
    existing.masteryScore === record.masteryScore &&
    existing.classification === record.classification &&
    existing.attemptsCount === record.attemptsCount &&
    existing.doubtCount === record.doubtCount &&
    existing.materialReads === record.materialReads &&
    Boolean(existing.completed) === Boolean(record.completed) &&
    existing.formulaVersion === record.formulaVersion &&
    String(existing.lastActivityAt || "") === String(record.lastActivityAt || "") &&
    existingFb &&
    existingFb.quizAccuracy === record.factorBreakdown.quizAccuracy &&
    existingFb.learningTrend === record.factorBreakdown.learningTrend &&
    existingFb.materialEngagement === record.factorBreakdown.materialEngagement &&
    existingFb.aiDoubtPenalty === record.factorBreakdown.aiDoubtPenalty;

  if (unchanged) {
    return existing;
  }

  return repos.masteryRecords.upsert({
    courseId: course.id,
    studentId,
    topicId,
    masteryScore: record.masteryScore,
    classification: record.classification,
    attemptsCount: record.attemptsCount,
    doubtCount: record.doubtCount,
    materialReads: record.materialReads,
    completed: record.completed,
    formulaVersion: record.formulaVersion,
    factorBreakdown: record.factorBreakdown,
    lastActivityAt: record.lastActivityAt,
  });
}

async function determineAdaptiveDifficulty(
  { courseId, topicId, studentId, preloadedAttempts = null },
  repos
) {
  const allAttempts = Array.isArray(preloadedAttempts)
    ? preloadedAttempts
    : await repos.attempts.listByStudentAndCourse(studentId, courseId);
  const attempts = allAttempts
    .filter((a) => !topicId || a.topicId === topicId)
    .sort((a, b) => new Date(a.submittedAt) - new Date(b.submittedAt));

  if (attempts.length === 0) {
    return {
      difficulty: "easy",
      adaptiveScore: 0,
      windowSize: 0,
      basedOnAttemptIds: [],
      reason: "No prior attempts on this topic; starting with foundational difficulty (0%).",
    };
  }

  const latest = attempts[attempts.length - 1];
  const previous = attempts.length >= 2 ? attempts[attempts.length - 2] : null;
  const adaptiveScore = previous
    ? Math.round((0.65 * Number(latest.scorePercent) + 0.35 * Number(previous.scorePercent)) * 100) / 100
    : Number(latest.scorePercent);
  const basedOnAttemptIds = previous ? [previous.id, latest.id] : [latest.id];

  if (adaptiveScore >= 80) {
    return {
      difficulty: "hard",
      adaptiveScore,
      windowSize: basedOnAttemptIds.length,
      basedOnAttemptIds,
      reason: `Rolling performance (${adaptiveScore}%) across last ${basedOnAttemptIds.length} attempt(s) meets >= 80%; advancing to hard questions.`,
    };
  }
  if (adaptiveScore >= 50) {
    return {
      difficulty: "medium",
      adaptiveScore,
      windowSize: basedOnAttemptIds.length,
      basedOnAttemptIds,
      reason: `Rolling performance (${adaptiveScore}%) across last ${basedOnAttemptIds.length} attempt(s) is in 50-79%; selecting medium difficulty.`,
    };
  }
  return {
    difficulty: "easy",
    adaptiveScore,
    windowSize: basedOnAttemptIds.length,
    basedOnAttemptIds,
    reason: `Rolling performance (${adaptiveScore}%) across last ${basedOnAttemptIds.length} attempt(s) is below 50%; assigning easy difficulty.`,
  };
}

const ALLOWED_ACTIVITY_TYPES = new Set([
  "MATERIAL_READ",
  "AI_DOUBT",
  "AI_FOLLOW_UP",
  "QUIZ_ATTEMPT",
]);

async function listStudentActivities(
  courseId,
  { topicId = null, type = null, fromDate = null, toDate = null, limit = 25, offset = 0, studentId = null } = {},
  user,
  repos
) {
  await assertCourseAccess(courseId, user, repos);
  if (studentId && studentId !== user.id) {
    throw new AuthorizationError("Students can only access their own learning activity records");
  }
  if (type && !ALLOWED_ACTIVITY_TYPES.has(String(type))) {
    throw new ValidationError(
      "type must be MATERIAL_READ, AI_DOUBT, AI_FOLLOW_UP, or QUIZ_ATTEMPT"
    );
  }
  const parsedDates = parseAnalyticsFilters({ fromDate, toDate });
  const safeLimit = Math.min(Math.max(Number(limit) || 25, 1), 100);
  const safeOffset = Math.max(Number(offset) || 0, 0);
  const filter = {
    topicId: topicId ? String(topicId) : null,
    type: type ? String(type) : null,
    fromDate: parsedDates.fromDate,
    toDate: parsedDates.toDate,
    limit: safeLimit,
    offset: safeOffset,
  };

  const activities = await repos.activities.listByStudentAndCourse(user.id, courseId, filter);
  let total;
  if (!parsedDates.fromDate && !parsedDates.toDate && typeof repos.activities.countByStudentAndCourse === "function") {
    total = await repos.activities.countByStudentAndCourse(user.id, courseId, {
      topicId: filter.topicId,
      type: filter.type,
    });
  } else if (parsedDates.fromDate || parsedDates.toDate) {
    const allFiltered = await repos.activities.listByStudentAndCourse(user.id, courseId, {
      topicId: filter.topicId,
      type: filter.type,
      fromDate: filter.fromDate,
      toDate: filter.toDate,
    });
    total = allFiltered.length;
  } else {
    total = activities.length;
  }

  return {
    activities,
    pagination: {
      total,
      limit: safeLimit,
      offset: safeOffset,
      hasMore: safeOffset + activities.length < total,
    },
  };
}

async function getStudentOverview(user, repos) {
  if (!user || user.role !== "Student") {
    throw new AuthorizationError("Student role is required for student overview analytics");
  }
  const enrolments = await repos.enrolments.listByStudent(user.id);
  const allAttempts = [];
  const allActivities = [];
  const courses = [];
  let totalCompletedTopics = 0;
  let totalTopics = 0;

  for (const enr of enrolments) {
    const course = await repos.courses.findById(enr.courseId);
    if (!course) continue;
    const flatTopics = flattenCourseTopics(course);
    const courseAttempts = await repos.attempts.listByStudentAndCourse(user.id, course.id);
    const courseActivities = await repos.activities.listByStudentAndCourse(user.id, course.id);
    allAttempts.push(...courseAttempts);
    allActivities.push(...courseActivities);

    const mastery = computeTopicMasteryFromData(flatTopics, courseAttempts, courseActivities);
    const completed = mastery.filter((t) => t.completed).length;
    totalCompletedTopics += completed;
    totalTopics += mastery.length;

    const avgQuizScore =
      courseAttempts.length > 0
        ? Math.round(
            courseAttempts.reduce((sum, a) => sum + (Number(a.scorePercent) || 0), 0) /
              courseAttempts.length
          )
        : 0;
    const consistency = computeStudyConsistency(courseAttempts, courseActivities);

    courses.push({
      courseId: course.id,
      courseCode: course.code,
      courseTitle: course.title,
      progressPercent: mastery.length > 0 ? Math.round((completed / mastery.length) * 100) : 0,
      completedTopics: completed,
      totalTopics: mastery.length,
      avgQuizScore,
      attemptsCount: courseAttempts.length,
      weakTopicsCount: mastery.filter((t) => t.classification === "weak").length,
      strongTopicsCount: mastery.filter((t) => t.classification === "strong").length,
      lastActivityAt: consistency.lastActiveAt,
    });
  }

  const overallAvgQuizScore =
    allAttempts.length > 0
      ? Math.round(
          allAttempts.reduce((sum, a) => sum + (Number(a.scorePercent) || 0), 0) /
            allAttempts.length
        )
      : 0;

  return {
    studentId: user.id,
    totalCoursesEnrolled: courses.length,
    overallCompletionPercent:
      totalTopics > 0 ? Math.round((totalCompletedTopics / totalTopics) * 100) : 0,
    totalCompletedTopics,
    totalTopics,
    overallAvgQuizScore,
    totalAttempts: allAttempts.length,
    studyConsistency: computeStudyConsistency(allAttempts, allActivities),
    courses,
  };
}

async function getStudentDashboard(courseId, user, repos, rawFilters = {}) {
  const course = await assertCourseAccess(courseId, user, repos);
  const filters = parseAnalyticsFilters(rawFilters);
  if (filters.studentId && filters.studentId !== user.id) {
    throw new AuthorizationError("Students can only access their own learning analytics");
  }

  const fullTopics = flattenCourseTopics(course);
  const activeTopics = filters.topicId
    ? fullTopics.filter((t) => t.id === filters.topicId)
    : fullTopics;
  const topicTitleMap = new Map(fullTopics.map((t) => [t.id, t.title]));

  const queryFilter = {
    topicId: filters.topicId,
    fromDate: filters.fromDate,
    toDate: filters.toDate,
  };
  const rawAttempts = await repos.attempts.listByStudentAndCourse(user.id, courseId, queryFilter);
  const attempts = [...rawAttempts].sort(
    (a, b) => new Date(a.submittedAt) - new Date(b.submittedAt)
  );
  const activities = await repos.activities.listByStudentAndCourse(user.id, courseId, queryFilter);

  const topicMastery = computeTopicMasteryFromData(activeTopics, attempts, activities);

  const completedTopics = topicMastery.filter((t) => t.completed).length;
  const totalTopics = topicMastery.length;
  const topicsInProgressCount = topicMastery.filter(
    (t) => !t.completed && t.classification !== "not_started"
  ).length;
  const topicsNotStartedCount = topicMastery.filter(
    (t) => t.classification === "not_started"
  ).length;
  const overallProgress = totalTopics > 0 ? Math.round((completedTopics / totalTopics) * 100) : 0;

  const avgQuizScore =
    attempts.length > 0
      ? Math.round(
          attempts.reduce((sum, a) => sum + (Number(a.scorePercent) || 0), 0) / attempts.length
        )
      : 0;

  const weakAreas = topicMastery.filter((t) => t.classification === "weak");
  const strongAreas = topicMastery.filter((t) => t.classification === "strong");

  const scoreTrend = attempts.map((a, idx) => ({
    attemptNumber: idx + 1,
    attemptId: a.id,
    topicId: a.topicId,
    topicTitle: topicTitleMap.get(a.topicId) || a.topicId,
    difficulty: a.difficulty || "medium",
    scorePercent: a.scorePercent,
    submittedAt: a.submittedAt,
  }));

  const studentEnrolments =
    user.role === "Student" && repos.enrolments && typeof repos.enrolments.listByStudent === "function"
      ? await repos.enrolments.listByStudent(user.id)
      : [];

  const visibleMaterials =
    repos.materials && typeof repos.materials.listByCourse === "function"
      ? await repos.materials.listByCourse(courseId, { includeHidden: false })
      : [];
  const scopedMaterials = filters.topicId
    ? visibleMaterials.filter((m) => m.topicId === filters.topicId)
    : visibleMaterials;
  const scopedMatIds = new Set(scopedMaterials.map((m) => m.id));
  const readMaterialIds = new Set(
    activities
      .filter((act) => act.type === "MATERIAL_READ" && act.materialId && scopedMatIds.has(act.materialId))
      .map((act) => act.materialId)
  );

  return {
    courseId: course.id,
    courseCode: course.code,
    courseTitle: course.title,
    appliedFilters: {
      topicId: filters.topicId,
      fromDate: filters.fromDate ? filters.fromDate.toISOString() : null,
      toDate: filters.toDate ? filters.toDate.toISOString() : null,
    },
    availableTopics: fullTopics.map((t) => ({
      topicId: t.id,
      title: t.title,
      unitTitle: t.unitTitle,
    })),
    totalCoursesEnrolled: studentEnrolments.length,
    overallProgress,
    completedTopics,
    topicsInProgressCount,
    topicsNotStartedCount,
    totalTopics,
    avgQuizScore,
    totalAttempts: attempts.length,
    studyConsistency: computeStudyConsistency(attempts, activities),
    quizAnalytics: buildQuizAnalytics(attempts),
    activityTrends: buildActivityTrendSeries(activities),
    materialCoverage: {
      readCount: readMaterialIds.size,
      totalMaterials: scopedMaterials.length,
      coveragePercent:
        scopedMaterials.length > 0
          ? Math.round((readMaterialIds.size / scopedMaterials.length) * 100)
          : 0,
    },
    topicMastery,
    weakAreas,
    strongAreas,
    scoreTrend,
  };
}

async function getTeacherDashboard(courseId, user, repos, rawFilters = {}) {
  const course = await assertCourseAccess(courseId, user, repos, {
    requireTeacherOwnership: true,
  });
  const filters = parseAnalyticsFilters(rawFilters);
  const enrolments = await repos.enrolments.listByCourse(courseId);
  if (filters.studentId && !enrolments.some((e) => e.studentId === filters.studentId)) {
    throw new StudentNotFoundError("Student not found. Please check the student details.");
  }

  const queryFilter = {
    topicId: filters.topicId,
    studentId: filters.studentId,
    fromDate: filters.fromDate,
    toDate: filters.toDate,
  };

  const fullTopics = flattenCourseTopics(course);
  const activeTopics = filters.topicId
    ? fullTopics.filter((t) => t.id === filters.topicId)
    : fullTopics;
  const scopedEnrolments = filters.studentId
    ? enrolments.filter((e) => e.studentId === filters.studentId)
    : enrolments;

  const enrolledIds = enrolments.map((e) => e.studentId);
  const usersList =
    typeof repos.users.findByIds === "function"
      ? await repos.users.findByIds(enrolledIds)
      : await Promise.all(enrolledIds.map((id) => repos.users.findById(id)));
  const userMap = new Map(usersList.filter(Boolean).map((u) => [u.id, u]));

  const attempts = await repos.attempts.listByCourse(courseId, queryFilter);
  const activities = await repos.activities.listByCourse(courseId, queryFilter);
  const materials =
    repos.materials && typeof repos.materials.listByCourse === "function"
      ? await repos.materials.listByCourse(courseId, { includeHidden: false })
      : [];
  const scopedMaterials = filters.topicId
    ? materials.filter((m) => m.topicId === filters.topicId)
    : materials;

  const classAverage =
    attempts.length > 0
      ? Math.round(
          attempts.reduce((sum, a) => sum + (Number(a.scorePercent) || 0), 0) / attempts.length
        )
      : 0;

  const scoreDistribution = {
    "0-39": 0,
    "40-59": 0,
    "60-79": 0,
    "80-100": 0,
  };
  const classTrendMap = new Map();
  for (const a of attempts) {
    const sc = Number(a.scorePercent) || 0;
    if (sc < 40) scoreDistribution["0-39"] += 1;
    else if (sc < 60) scoreDistribution["40-59"] += 1;
    else if (sc < 80) scoreDistribution["60-79"] += 1;
    else scoreDistribution["80-100"] += 1;

    if (a.submittedAt) {
      const dateKey = new Date(a.submittedAt).toISOString().slice(0, 10);
      if (!classTrendMap.has(dateKey)) {
        classTrendMap.set(dateKey, { date: dateKey, sum: 0, attemptsCount: 0 });
      }
      const bucket = classTrendMap.get(dateKey);
      bucket.sum += sc;
      bucket.attemptsCount += 1;
    }
  }
  const classTrendSeries = [...classTrendMap.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((b) => ({
      date: b.date,
      label: b.date.slice(5),
      averageScore: Math.round(b.sum / b.attemptsCount),
      attemptsCount: b.attemptsCount,
    }));

  const topicPerformance = activeTopics.map((topic) => {
    const topicAttempts = attempts.filter((a) => a.topicId === topic.id);
    const distinctStudents = new Set(topicAttempts.map((a) => a.studentId));
    const avgScore =
      topicAttempts.length > 0
        ? Math.round(
            topicAttempts.reduce((sum, a) => sum + (Number(a.scorePercent) || 0), 0) /
              topicAttempts.length
          )
        : null;
    const lowCount = topicAttempts.filter((a) => a.scorePercent < 60).length;
    const lowRatio = topicAttempts.length > 0 ? lowCount / topicAttempts.length : 0;
    const doubtCount = activities.filter(
      (act) => act.topicId === topic.id && act.type === "AI_DOUBT"
    ).length;
    const readCount = activities.filter(
      (act) => act.topicId === topic.id && act.type === "MATERIAL_READ"
    ).length;
    const sampleConfidence = classifySampleConfidence(
      topicAttempts.length,
      distinctStudents.size
    );

    return {
      topicId: topic.id,
      topicTitle: topic.title,
      unitTitle: topic.unitTitle,
      attemptsCount: topicAttempts.length,
      distinctStudentsCount: distinctStudents.size,
      averageScore: avgScore,
      lowScorePercent: Math.round(lowRatio * 100),
      struggling: topicAttempts.length > 0 && lowRatio >= 0.4,
      sampleConfidence,
      doubtCount,
      readCount,
    };
  });

  const strugglingTopics = topicPerformance.filter((t) => t.struggling);

  const difficultyGaps = topicPerformance.map((t) => {
    let severity = "normal";
    if (t.attemptsCount > 0 && (t.lowScorePercent >= 60 || (t.averageScore !== null && t.averageScore < 45))) {
      severity = "high";
    } else if (t.struggling || (t.averageScore !== null && t.averageScore < 60)) {
      severity = "moderate";
    } else if (t.doubtCount >= 3) {
      severity = "watch";
    }

    const measuredFacts = `${t.attemptsCount} attempt(s) across ${t.distinctStudentsCount} student(s); avg score ${
      t.averageScore === null ? "N/A" : `${t.averageScore}%`
    }; ${t.lowScorePercent}% below 60%; ${t.doubtCount} AI doubt(s); ${t.readCount} read(s).`;

    let inferredInsight = "No performance gaps detected yet in this topic.";
    if (t.attemptsCount === 0 && t.doubtCount > 0) {
      inferredInsight =
        "[Low sample] Students are asking AI doubts without completed quiz attempts; add formative practice.";
    } else if (t.sampleConfidence === "low_sample" && t.struggling) {
      inferredInsight =
        "[Low sample] Below 60% score rate observed, but sample size (< 3 attempts or < 2 students) is too small to generalize class-wide.";
    } else if (severity === "high") {
      inferredInsight =
        "Class-wide difficulty signal: high low-score ratio and doubts suggest reviewing core explanations and prerequisites.";
    } else if (severity === "moderate") {
      inferredInsight =
        "Moderate difficulty signal: consider reinforcing worked examples or targeting weak sub-concepts.";
    } else if (severity === "watch") {
      inferredInsight =
        "Elevated AI doubt volume despite passing scores; clarify common misconceptions in lecture notes.";
    }

    return {
      ...t,
      severity,
      measuredFacts,
      inferredInsight,
    };
  });

  // Group attempts & activities by student once (eliminating N+1 repository round-trips)
  const attemptsByStudent = new Map();
  for (const a of attempts) {
    if (!attemptsByStudent.has(a.studentId)) attemptsByStudent.set(a.studentId, []);
    attemptsByStudent.get(a.studentId).push(a);
  }
  const activitiesByStudent = new Map();
  for (const act of activities) {
    if (!activitiesByStudent.has(act.studentId)) activitiesByStudent.set(act.studentId, []);
    activitiesByStudent.get(act.studentId).push(act);
  }

  const studentPerformanceTable = scopedEnrolments
    .map((enr) => {
      const student = userMap.get(enr.studentId) || null;
      const studentAttempts = attemptsByStudent.get(enr.studentId) || [];
      const studentActivities = activitiesByStudent.get(enr.studentId) || [];
      const mastery = computeTopicMasteryFromData(activeTopics, studentAttempts, studentActivities);
      const weakTopics = mastery.filter((m) => m.classification === "weak");
      const strongTopics = mastery.filter((m) => m.classification === "strong");
      const completedTopics = mastery.filter((m) => m.completed).length;
      const overallMastery =
        mastery.length > 0
          ? Math.round(mastery.reduce((s, m) => s + m.masteryScore, 0) / mastery.length)
          : 0;
      const avgScore =
        studentAttempts.length > 0
          ? Math.round(
              studentAttempts.reduce((s, a) => s + (Number(a.scorePercent) || 0), 0) /
                studentAttempts.length
            )
          : 0;
      const consistency = computeStudyConsistency(studentAttempts, studentActivities);
      const needsAttention = weakTopics.length > 0 || (avgScore > 0 && avgScore < 60);

      return {
        studentId: enr.studentId,
        studentName: student ? student.name : enr.studentId,
        studentEmail: student ? student.email : "",
        avgScore,
        overallMastery,
        attemptsCount: studentAttempts.length,
        activitiesCount: studentActivities.length,
        completedTopics,
        weakTopicCount: weakTopics.length,
        weakTopicTitles: weakTopics.map((w) => w.topicTitle),
        strongTopicCount: strongTopics.length,
        lastActiveAt: consistency.lastActiveAt,
        needsAttention,
      };
    })
    .sort((a, b) => b.weakTopicCount - a.weakTopicCount || a.avgScore - b.avgScore);

  const studentsNeedingAttention = studentPerformanceTable
    .filter((s) => s.needsAttention)
    .map((s) => ({
      studentId: s.studentId,
      studentName: s.studentName,
      studentEmail: s.studentEmail,
      avgScore: s.avgScore,
      weakTopicCount: s.weakTopicCount,
      weakTopicTitles: s.weakTopicTitles,
    }));

  const activeStudentsCount = studentPerformanceTable.filter(
    (s) => s.attemptsCount > 0 || s.activitiesCount > 0
  ).length;
  const studentsWithQuiz = studentPerformanceTable.filter((s) => s.attemptsCount > 0).length;
  const quizParticipationPercent =
    scopedEnrolments.length > 0
      ? Math.round((studentsWithQuiz / scopedEnrolments.length) * 100)
      : 0;
  const classMasteryAverage =
    studentPerformanceTable.length > 0
      ? Math.round(
          studentPerformanceTable.reduce((sum, s) => sum + s.overallMastery, 0) /
            studentPerformanceTable.length
        )
      : 0;

  const topicPerfMap = new Map(topicPerformance.map((tp) => [tp.topicId, tp]));
  const materialEffectiveness = scopedMaterials.map((mat) => {
    const reads = activities.filter(
      (act) => act.type === "MATERIAL_READ" && act.materialId === mat.id
    );
    const uniqueReaders = new Set(reads.map((r) => r.studentId));
    const linkedTopic = topicPerfMap.get(mat.topicId) || null;
    return {
      materialId: mat.id,
      title: mat.title,
      topicId: mat.topicId || null,
      topicTitle: linkedTopic ? linkedTopic.topicTitle : mat.topicId || "Unassigned",
      status: mat.status,
      readsCount: reads.length,
      uniqueReadersCount: uniqueReaders.size,
      doubtCountOnTopic: linkedTopic ? linkedTopic.doubtCount : 0,
      topicAverageScore: linkedTopic ? linkedTopic.averageScore : null,
    };
  });

  const mostAskedDoubts = topicPerformance
    .filter((t) => t.doubtCount > 0)
    .sort((a, b) => b.doubtCount - a.doubtCount)
    .map((t) => ({
      topicId: t.topicId,
      topicTitle: t.topicTitle,
      doubtCount: t.doubtCount,
    }));

  return {
    courseId: course.id,
    courseCode: course.code,
    courseTitle: course.title,
    appliedFilters: {
      topicId: filters.topicId,
      studentId: filters.studentId,
      fromDate: filters.fromDate ? filters.fromDate.toISOString() : null,
      toDate: filters.toDate ? filters.toDate.toISOString() : null,
    },
    availableTopics: fullTopics.map((t) => ({
      topicId: t.id,
      title: t.title,
      unitTitle: t.unitTitle,
    })),
    availableStudents: enrolments.map((enr) => {
      const u = userMap.get(enr.studentId);
      return {
        studentId: enr.studentId,
        studentName: u ? u.name : enr.studentId,
        studentEmail: u ? u.email : "",
      };
    }),
    enrolledStudents: enrolments.length,
    activeStudentsCount,
    lowMasteryStudentsCount: studentsNeedingAttention.length,
    quizParticipationPercent,
    classMasteryAverage,
    totalAttempts: attempts.length,
    classAverage,
    scoreDistribution,
    classTrendSeries,
    topicPerformance,
    difficultyGaps,
    strugglingTopics,
    studentsNeedingAttention,
    studentPerformanceTable,
    materialEffectiveness,
    mostAskedDoubts,
  };
}

function escapeCsvCell(value) {
  const str = String(value ?? "");
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

function buildTeacherCsvExport(dashboard, section = "topics") {
  if (section === "students") {
    const rows = dashboard.studentPerformanceTable || [];
    const lines = [
      "Student Name,Student Email,Average Score (%),Overall Mastery (%),Attempts,Completed Topics,Weak Topic Count,Weak Topics,Needs Attention,Last Active",
      ...rows.map((s) =>
        [
          escapeCsvCell(s.studentName),
          escapeCsvCell(s.studentEmail),
          s.avgScore,
          s.overallMastery,
          s.attemptsCount,
          s.completedTopics,
          s.weakTopicCount,
          escapeCsvCell((s.weakTopicTitles || []).join("; ")),
          s.needsAttention ? "YES" : "NO",
          escapeCsvCell(s.lastActiveAt || "Never"),
        ].join(",")
      ),
    ];
    return lines.join("\n");
  }

  const lines = [
    "Topic,Unit,Attempts,Average Score (%),Low Score (%),Struggling,AI Doubts",
    ...dashboard.topicPerformance.map((t) =>
      [
        escapeCsvCell(t.topicTitle),
        escapeCsvCell(t.unitTitle),
        t.attemptsCount,
        t.averageScore === null ? "N/A" : t.averageScore,
        t.lowScorePercent,
        t.struggling ? "YES" : "NO",
        t.doubtCount,
      ].join(",")
    ),
  ];
  return lines.join("\n");
}

module.exports = {
  MASTERY_FORMULA_VERSION,
  DEFAULT_MASTERY_CONFIG,
  parseFilterDate,
  parseAnalyticsFilters,
  computeStudyConsistency,
  buildActivityTrendSeries,
  buildQuizAnalytics,
  flattenCourseTopics,
  computeSingleTopicMastery,
  computeTopicMasteryFromData,
  computeTopicMasteryForStudent,
  syncTopicMastery,
  determineAdaptiveDifficulty,
  listStudentActivities,
  getStudentOverview,
  getStudentDashboard,
  getTeacherDashboard,
  buildTeacherCsvExport,
};

