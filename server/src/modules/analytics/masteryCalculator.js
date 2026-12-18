// server/src/modules/analytics/masteryCalculator.js
// Layer 3: Topic Mastery v2.0 Formula & Adaptive Difficulty Engine (FR-16, FR-17, FR-18, ADR-005)

const {
  MS_PER_DAY,
  clamp,
  summarizeTopicAttemptStats,
} = require("./analyticsMetrics");

const MASTERY_FORMULA_VERSION = "v2.0";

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

function resolveMasteryConfig(overrides = {}) {
  return {
    ...DEFAULT_MASTERY_CONFIG,
    ...(overrides && typeof overrides === "object" ? overrides : {}),
  };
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

async function computeTopicMasteryForStudent(course, studentId, repos, options = {}) {
  const topics = flattenCourseTopics(course);
  const [attempts, activities] = await Promise.all([
    Array.isArray(options.preloadedAttempts)
      ? options.preloadedAttempts
      : repos.attempts.listByStudentAndCourse(studentId, course.id, {
          includeAnswers: false,
        }),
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
    : await repos.attempts.listByStudentAndCourse(studentId, courseId, {
        includeAnswers: false,
      });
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

module.exports = {
  MASTERY_FORMULA_VERSION,
  DEFAULT_MASTERY_CONFIG,
  resolveMasteryConfig,
  flattenCourseTopics,
  classifyMastery,
  computeSingleTopicMastery,
  computeTopicMasteryFromData,
  computeTopicMasteryForStudent,
  syncTopicMastery,
  determineAdaptiveDifficulty,
};
