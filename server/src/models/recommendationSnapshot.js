// server/src/models/recommendationSnapshot.js
// Layer 3/4 shared canonical equality helper for no-op recommendation persistence checks

function serializeRecSnapshot(rec = {}) {
  return JSON.stringify({
    topicId: rec.topicId ? String(rec.topicId) : null,
    severity: rec.severity || null,
    classification: rec.classification || null,
    masteryScore:
      rec.masteryScore !== undefined && rec.masteryScore !== null
        ? Number(rec.masteryScore)
        : null,
    recommendedDifficulty: rec.recommendedDifficulty || null,
    prerequisiteWarning: rec.prerequisiteWarning ?? null,
    message: rec.message || null,
    materialId: rec.materialId ? String(rec.materialId) : null,
    recommendationType: rec.recommendationType || null,
    targetTopicId: rec.targetTopicId ? String(rec.targetTopicId) : null,
    reason: rec.reason || null,
    priority: rec.priority !== undefined && rec.priority !== null ? Number(rec.priority) : null,
    evidenceSummary: rec.evidenceSummary ?? null,
    unmetPrerequisiteIds: Array.isArray(rec.unmetPrerequisiteIds)
      ? rec.unmetPrerequisiteIds.map(String)
      : [],
    actionTarget: rec.actionTarget ?? null,
  });
}

function recommendationsMatch(existing = [], incoming = []) {
  return (
    existing.length === incoming.length &&
    existing.every((cur, idx) => serializeRecSnapshot(cur) === serializeRecSnapshot(incoming[idx]))
  );
}

module.exports = { recommendationsMatch };
