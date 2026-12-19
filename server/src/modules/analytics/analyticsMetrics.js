// server/src/modules/analytics/analyticsMetrics.js
// Pure Layer 3 Analytics Aggregation, Filter Validation & CSV Export Helpers

const { ValidationError } = require("../../models/domainErrors");

const MS_PER_DAY = 24 * 60 * 60 * 1000;

const ALLOWED_ACTIVITY_TYPES = new Set([
  "MATERIAL_READ",
  "AI_DOUBT",
  "AI_FOLLOW_UP",
  "QUIZ_ATTEMPT",
]);

function clamp(min, max, val) {
  return Math.max(min, Math.min(max, val));
}

function averageScorePercent(attempts = []) {
  if (!Array.isArray(attempts) || attempts.length === 0) return 0;
  const total = attempts.reduce((sum, a) => sum + (Number(a.scorePercent) || 0), 0);
  return Math.round(total / attempts.length);
}

function formatAvailableTopics(fullTopics = []) {
  return fullTopics.map((t) => ({
    topicId: t.id,
    title: t.title,
    unitTitle: t.unitTitle,
  }));
}

async function mapWithConcurrency(items, concurrency, mapper) {
  const list = Array.isArray(items) ? items : [];
  if (list.length === 0) return [];
  const workerCount = Math.min(Math.max(1, Number(concurrency) || 4), list.length);
  const results = new Array(list.length);
  let nextIdx = 0;

  async function worker() {
    while (true) {
      const idx = nextIdx;
      nextIdx += 1;
      if (idx >= list.length) break;
      results[idx] = await mapper(list[idx], idx);
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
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
  const streakOffset = dayKeys.has(toUtcDayKey(0)) ? 0 : dayKeys.has(toUtcDayKey(1)) ? 1 : -1;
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
  MS_PER_DAY,
  ALLOWED_ACTIVITY_TYPES,
  clamp,
  averageScorePercent,
  formatAvailableTopics,
  mapWithConcurrency,
  parseFilterDate,
  parseAnalyticsFilters,
  computeStudyConsistency,
  buildActivityTrendSeries,
  buildQuizAnalytics,
  summarizeTopicAttemptStats,
  classifySampleConfidence,
  buildTeacherCsvExport,
};
