// server/src/modules/analytics/analyticsService.js
// Layer 3: Learning Analytics, Topic Mastery, Adaptive Difficulty & Dashboards
// (FR-16, FR-17, FR-18, FR-21, FR-22, FR-23, ADR-005)

const { AuthorizationError, ValidationError } = require("../../models/domainErrors");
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
  const attempts = await repos.attempts.listByStudentAndCourse(studentId, course.id);
  const activities = await repos.activities.listByStudentAndCourse(studentId, course.id);

  return topics.map((topic) =>
    computeSingleTopicMastery(
      topic,
      attempts.filter((a) => a.topicId === topic.id),
      activities.filter((act) => act.topicId === topic.id),
      options
    )
  );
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

async function determineAdaptiveDifficulty({ courseId, topicId, studentId }, repos) {
  const allAttempts = await repos.attempts.listByStudentAndCourse(studentId, courseId);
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
  { topicId = null, type = null, limit = 25, offset = 0, studentId = null } = {},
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
  const safeLimit = Math.min(Math.max(Number(limit) || 25, 1), 100);
  const safeOffset = Math.max(Number(offset) || 0, 0);
  const filter = {
    topicId: topicId ? String(topicId) : null,
    type: type ? String(type) : null,
    limit: safeLimit,
    offset: safeOffset,
  };

  const activities = await repos.activities.listByStudentAndCourse(user.id, courseId, filter);
  const total =
    typeof repos.activities.countByStudentAndCourse === "function"
      ? await repos.activities.countByStudentAndCourse(user.id, courseId, {
          topicId: filter.topicId,
          type: filter.type,
        })
      : activities.length;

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

async function getStudentDashboard(courseId, user, repos) {
  const course = await assertCourseAccess(courseId, user, repos);
  const topicMastery = await computeTopicMasteryForStudent(course, user.id, repos);
  const rawAttempts = await repos.attempts.listByStudentAndCourse(user.id, courseId);
  const attempts = [...rawAttempts].sort(
    (a, b) => new Date(a.submittedAt) - new Date(b.submittedAt)
  );

  const completedTopics = topicMastery.filter((t) => t.completed).length;
  const totalTopics = topicMastery.length;
  const overallProgress = totalTopics > 0 ? Math.round((completedTopics / totalTopics) * 100) : 0;

  const avgQuizScore =
    attempts.length > 0
      ? Math.round(attempts.reduce((sum, a) => sum + a.scorePercent, 0) / attempts.length)
      : 0;

  const weakAreas = topicMastery.filter((t) => t.classification === "weak");
  const strongAreas = topicMastery.filter((t) => t.classification === "strong");

  const scoreTrend = attempts.map((a, idx) => ({
    attemptNumber: idx + 1,
    attemptId: a.id,
    topicId: a.topicId,
    scorePercent: a.scorePercent,
    submittedAt: a.submittedAt,
  }));

  return {
    courseId: course.id,
    courseCode: course.code,
    courseTitle: course.title,
    overallProgress,
    completedTopics,
    totalTopics,
    avgQuizScore,
    totalAttempts: attempts.length,
    topicMastery,
    weakAreas,
    strongAreas,
    scoreTrend,
  };
}

async function getTeacherDashboard(courseId, user, repos) {
  const course = await assertCourseAccess(courseId, user, repos, {
    requireTeacherOwnership: true,
  });
  const enrolments = await repos.enrolments.listByCourse(courseId);
  const attempts = await repos.attempts.listByCourse(courseId);
  const activities = await repos.activities.listByCourse(courseId);
  const topics = flattenCourseTopics(course);

  const classAverage =
    attempts.length > 0
      ? Math.round(attempts.reduce((sum, a) => sum + a.scorePercent, 0) / attempts.length)
      : 0;

  const scoreDistribution = {
    "0-39": 0,
    "40-59": 0,
    "60-79": 0,
    "80-100": 0,
  };
  for (const a of attempts) {
    if (a.scorePercent < 40) scoreDistribution["0-39"] += 1;
    else if (a.scorePercent < 60) scoreDistribution["40-59"] += 1;
    else if (a.scorePercent < 80) scoreDistribution["60-79"] += 1;
    else scoreDistribution["80-100"] += 1;
  }

  const topicPerformance = topics.map((topic) => {
    const topicAttempts = attempts.filter((a) => a.topicId === topic.id);
    const avgScore =
      topicAttempts.length > 0
        ? Math.round(
            topicAttempts.reduce((sum, a) => sum + a.scorePercent, 0) / topicAttempts.length
          )
        : null;
    const lowCount = topicAttempts.filter((a) => a.scorePercent < 60).length;
    const lowRatio = topicAttempts.length > 0 ? lowCount / topicAttempts.length : 0;
    const doubtCount = activities.filter(
      (act) => act.topicId === topic.id && act.type === "AI_DOUBT"
    ).length;

    return {
      topicId: topic.id,
      topicTitle: topic.title,
      unitTitle: topic.unitTitle,
      attemptsCount: topicAttempts.length,
      averageScore: avgScore,
      lowScorePercent: Math.round(lowRatio * 100),
      struggling: topicAttempts.length > 0 && lowRatio >= 0.4,
      doubtCount,
    };
  });

  const strugglingTopics = topicPerformance.filter((t) => t.struggling);

  const rawStudentsNeedingAttention = await Promise.all(
    enrolments.map(async (enr) => {
      const student = await repos.users.findById(enr.studentId);
      const mastery = await computeTopicMasteryForStudent(course, enr.studentId, repos);
      const weakTopics = mastery.filter((m) => m.classification === "weak");
      const studentAttempts = attempts.filter((a) => a.studentId === enr.studentId);
      const avgScore =
        studentAttempts.length > 0
          ? Math.round(
              studentAttempts.reduce((s, a) => s + a.scorePercent, 0) / studentAttempts.length
            )
          : 0;

      return {
        studentId: enr.studentId,
        studentName: student ? student.name : enr.studentId,
        studentEmail: student ? student.email : "",
        avgScore,
        weakTopicCount: weakTopics.length,
        weakTopicTitles: weakTopics.map((w) => w.topicTitle),
      };
    })
  );
  const studentsNeedingAttention = rawStudentsNeedingAttention.filter(
    (s) => s.weakTopicCount > 0 || (s.avgScore > 0 && s.avgScore < 60)
  );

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
    enrolledStudents: enrolments.length,
    totalAttempts: attempts.length,
    classAverage,
    scoreDistribution,
    topicPerformance,
    strugglingTopics,
    studentsNeedingAttention,
    mostAskedDoubts,
  };
}

function escapeCsvCell(value) {
  const str = String(value ?? "");
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

function buildTeacherCsvExport(dashboard) {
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
  flattenCourseTopics,
  computeSingleTopicMastery,
  computeTopicMasteryForStudent,
  syncTopicMastery,
  determineAdaptiveDifficulty,
  listStudentActivities,
  getStudentDashboard,
  getTeacherDashboard,
  buildTeacherCsvExport,
};

