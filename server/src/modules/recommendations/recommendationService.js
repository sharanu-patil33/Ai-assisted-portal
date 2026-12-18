// server/src/modules/recommendations/recommendationService.js
// Layer 3: Adaptive & Personalized Recommendation domain service (FR-19, FR-20, SG-11, ADR-005)

const { assertCourseAccess } = require("../courses/courseService");
const { computeTopicMasteryForStudent, determineAdaptiveDifficulty } = require("../analytics/analyticsService");

function detectPrerequisiteCycle(masteryById) {
  const state = new Map(); // 0=unvisited, 1=visiting, 2=done
  const cycleTopicIds = new Set();

  function dfs(topicId) {
    const st = state.get(topicId) || 0;
    if (st === 1) {
      cycleTopicIds.add(topicId);
      return true;
    }
    if (st === 2) return false;
    state.set(topicId, 1);

    const item = masteryById.get(topicId);
    const prereqs =
      item && Array.isArray(item.prerequisiteTopicIds) ? item.prerequisiteTopicIds : [];
    for (const pid of prereqs) {
      if (masteryById.has(pid) && dfs(pid)) {
        cycleTopicIds.add(topicId);
      }
    }
    state.set(topicId, 2);
    return false;
  }

  for (const tid of masteryById.keys()) {
    if ((state.get(tid) || 0) === 0) dfs(tid);
  }
  return cycleTopicIds;
}

function collectOrderedPrerequisites(topicId, masteryById, visited = new Set(), stack = new Set()) {
  if (visited.has(topicId) || stack.has(topicId)) return [];
  const item = masteryById.get(topicId);
  if (!item) return [];

  stack.add(topicId);
  const unmet = [];
  const directPrereqs = Array.isArray(item.prerequisiteTopicIds)
    ? item.prerequisiteTopicIds
    : item.prerequisiteTopicId
    ? [item.prerequisiteTopicId]
    : [];

  for (const pid of directPrereqs) {
    const prereq = masteryById.get(pid);
    if (!prereq) continue;
    // Traverse transitive unmet prerequisites depth-first so deepest foundation appears first
    if (prereq.classification !== "strong") {
      unmet.push(...collectOrderedPrerequisites(pid, masteryById, visited, stack));
      if (!unmet.some((u) => u.topicId === prereq.topicId)) {
        unmet.push(prereq);
      }
    }
  }
  stack.delete(topicId);
  visited.add(topicId);
  return unmet;
}

async function generateRecommendations(courseId, user, repos) {
  const course = await assertCourseAccess(courseId, user, repos);
  if (!user || user.role !== "Student") {
    return [];
  }

  const [studentAttempts, studentActivities, materials] = await Promise.all([
    repos.attempts.listByStudentAndCourse(user.id, courseId),
    repos.activities.listByStudentAndCourse(user.id, courseId),
    repos.materials.listByCourse(courseId, { includeHidden: false }),
  ]);
  const masteryList = await computeTopicMasteryForStudent(course, user.id, repos, {
    preloadedAttempts: studentAttempts,
    preloadedActivities: studentActivities,
  });
  const masteryById = new Map(masteryList.map((m) => [m.topicId, m]));
  const cycleTopicIds = detectPrerequisiteCycle(masteryById);

  const candidatesByTopic = new Map();
  const orderedTopicSequence = [];

  function resolveTopicMaterial(topicId) {
    return (
      materials.find((m) => m.topicId === topicId && m.status === "INDEXED") ||
      materials.find((m) => m.topicId === topicId && m.status !== "FAILED") ||
      null
    );
  }

  async function buildRecEntry(topicItem, recommendationType, unmetPrereqs = [], dependents = []) {
    const linkedMaterial = resolveTopicMaterial(topicItem.topicId);
    const adaptive = await determineAdaptiveDifficulty(
      {
        courseId,
        topicId: topicItem.topicId,
        studentId: user.id,
        preloadedAttempts: studentAttempts,
      },
      repos
    );

    const unmetTitles = unmetPrereqs.map((u) => u.topicTitle);
    const unmetIds = unmetPrereqs.map((u) => u.topicId);
    const hasCycle = cycleTopicIds.has(topicItem.topicId);

    const severity =
      recommendationType === "PREREQUISITE_REVIEW" || topicItem.classification === "weak"
        ? "HIGH"
        : topicItem.classification === "moderate"
        ? "MEDIUM"
        : "LOW";

    let reason;
    if (recommendationType === "PREREQUISITE_REVIEW") {
      reason = `${topicItem.topicTitle} (${topicItem.masteryScore}% mastery) is an unmet prerequisite for ${dependents.join(
        ", "
      )}. Revise ${linkedMaterial ? linkedMaterial.fileName : "topic materials"} first.`;
    } else if (topicItem.classification === "weak") {
      reason =
        unmetTitles.length > 0
          ? `Weak mastery in ${topicItem.topicTitle} (${topicItem.masteryScore}%). Review prerequisite(s) [${unmetTitles.join(
              ", "
            )}] and ${linkedMaterial ? linkedMaterial.fileName : "course notes"}.`
          : `Weak mastery in ${topicItem.topicTitle} (${topicItem.masteryScore}% across ${topicItem.attemptsCount} attempt(s), ${topicItem.doubtCount} doubt(s)). Revise ${
              linkedMaterial ? linkedMaterial.fileName : "course notes"
            } before the next ${adaptive.difficulty} quiz.`;
    } else if (topicItem.classification === "moderate") {
      reason =
        unmetTitles.length > 0
          ? `Strengthen prerequisite(s) [${unmetTitles.join(
              ", "
            )}] and consolidate ${topicItem.topicTitle} (${topicItem.masteryScore}%) with a ${adaptive.difficulty} quiz.`
          : `Consolidate ${topicItem.topicTitle} (${topicItem.masteryScore}% mastery) with a ${adaptive.difficulty}-level practice quiz.`;
    } else {
      reason = `Start ${topicItem.topicTitle} by studying ${
        linkedMaterial ? linkedMaterial.fileName : "topic materials"
      } and taking an introductory ${adaptive.difficulty} quiz.`;
    }

    const prerequisiteWarning =
      unmetTitles.length > 0
        ? `Unmet prerequisite(s): ${unmetTitles.join(", ")} should be reviewed first.`
        : hasCycle
        ? "Prerequisite graph contains a cycle and was resolved safely."
        : null;

    const actionTab =
      recommendationType === "PREREQUISITE_REVIEW" ||
      topicItem.classification === "weak" ||
      topicItem.classification === "not_started"
        ? linkedMaterial
          ? "materials"
          : "quizzes"
        : "quizzes";

    const actionTarget = {
      tab: actionTab,
      courseId,
      topicId: topicItem.topicId,
      materialId: linkedMaterial ? linkedMaterial.id : null,
      recommendedDifficulty: adaptive.difficulty,
      retryMissedOnly: topicItem.classification === "weak",
      suggestedPrompt: `Explain core concepts of ${topicItem.topicTitle} based on course materials.`,
    };

    return {
      id: `rec-${courseId}-${topicItem.topicId}`,
      courseId,
      topicId: topicItem.topicId,
      targetTopicId: topicItem.topicId,
      topicTitle: topicItem.topicTitle,
      recommendationType,
      severity,
      classification: topicItem.classification,
      masteryScore: topicItem.masteryScore,
      recommendedDifficulty: adaptive.difficulty,
      prerequisiteWarning,
      reason,
      message: reason,
      unmetPrerequisiteIds: unmetIds,
      evidenceSummary: {
        attemptsCount: topicItem.attemptsCount,
        latestScore: topicItem.latestScore,
        masteryScore: topicItem.masteryScore,
        classification: topicItem.classification,
        doubtCount: topicItem.doubtCount,
        followUpCount: topicItem.followUpCount || 0,
        materialReads: topicItem.materialReads,
        factorBreakdown: topicItem.factorBreakdown || null,
        lastActivityAt: topicItem.lastActivityAt || null,
        cycleDetected: hasCycle,
      },
      materialId: linkedMaterial ? linkedMaterial.id : null,
      actionTarget,
      materialLink: linkedMaterial
        ? {
            materialId: linkedMaterial.id,
            fileName: linkedMaterial.fileName,
            topicId: linkedMaterial.topicId,
            version: linkedMaterial.version || linkedMaterial.currentVersion || 1,
          }
        : null,
      practiceQuizLink: {
        courseId,
        topicId: topicItem.topicId,
        difficulty: adaptive.difficulty,
        retryMissedOnly: topicItem.classification === "weak",
      },
      aiTutorLink: {
        courseId,
        topicId: topicItem.topicId,
        suggestedPrompt: actionTarget.suggestedPrompt,
      },
    };
  }

  for (const item of masteryList) {
    if (item.classification === "strong") continue;

    // 1. Ensure unmet prerequisites appear cleanly FIRST without discarding the downstream topic
    const unmetPrereqs = collectOrderedPrerequisites(item.topicId, masteryById);
    for (const prereq of unmetPrereqs) {
      if (!candidatesByTopic.has(prereq.topicId)) {
        const entry = await buildRecEntry(prereq, "PREREQUISITE_REVIEW", [], [item.topicTitle]);
        candidatesByTopic.set(prereq.topicId, entry);
        orderedTopicSequence.push(prereq.topicId);
      } else {
        const existing = candidatesByTopic.get(prereq.topicId);
        if (existing.recommendationType !== "PREREQUISITE_REVIEW") {
          const upgraded = await buildRecEntry(
            prereq,
            "PREREQUISITE_REVIEW",
            existing.unmetPrerequisiteIds
              .map((id) => masteryById.get(id))
              .filter(Boolean),
            [item.topicTitle]
          );
          candidatesByTopic.set(prereq.topicId, upgraded);
        }
      }
    }

    // 2. Always preserve the target weak / moderate / not_started topic itself
    const targetType =
      item.classification === "weak"
        ? "REVISE_WEAK_TOPIC"
        : item.classification === "moderate"
        ? "PRACTICE_QUIZ"
        : "START_TOPIC";

    if (!candidatesByTopic.has(item.topicId)) {
      const entry = await buildRecEntry(item, targetType, unmetPrereqs, []);
      candidatesByTopic.set(item.topicId, entry);
      orderedTopicSequence.push(item.topicId);
    }
  }

  // Sort strictly: HIGH priority / prerequisites before dependent downstream targets, then MEDIUM, LOW
  const severityRank = { HIGH: 0, MEDIUM: 1, LOW: 2 };
  const topologicalPos = new Map(orderedTopicSequence.map((tid, idx) => [tid, idx]));

  const ranked = [...candidatesByTopic.values()]
    .sort((a, b) => {
      if (b.unmetPrerequisiteIds.includes(a.topicId)) return -1;
      if (a.unmetPrerequisiteIds.includes(b.topicId)) return 1;
      const sevDiff = (severityRank[a.severity] ?? 3) - (severityRank[b.severity] ?? 3);
      if (sevDiff !== 0) return sevDiff;
      return (topologicalPos.get(a.topicId) ?? 0) - (topologicalPos.get(b.topicId) ?? 0);
    })
    .map((rec, index) => ({
      ...rec,
      priority: index + 1,
    }));

  if (repos.recommendations && typeof repos.recommendations.replaceForStudentAndCourse === "function") {
    await repos.recommendations.replaceForStudentAndCourse(courseId, user.id, ranked);
  }

  return ranked;
}

module.exports = {
  generateRecommendations,
  detectPrerequisiteCycle,
  collectOrderedPrerequisites,
};

