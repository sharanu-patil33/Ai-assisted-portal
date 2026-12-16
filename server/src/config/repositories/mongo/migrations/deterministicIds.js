// server/src/config/repositories/mongo/migrations/deterministicIds.js
// Stage 3C: Deterministic Legacy String ID -> 24-hex MongoDB ObjectId Conversion (Decision 1)
// Formula: SHA-256("ai-learning:" + collectionName + ":" + legacyId).slice(0, 24)

const crypto = require("crypto");
const { ConflictError, ValidationError } = require("../../../../models/domainErrors");

function legacyIdToObjectIdHex(collectionName, legacyId) {
  if (!collectionName || typeof collectionName !== "string") {
    throw new ValidationError("collectionName is required for deterministic ID generation");
  }
  if (!legacyId || typeof legacyId !== "string") {
    throw new ValidationError(`legacyId is required for collection "${collectionName}"`);
  }
  return crypto
    .createHash("sha256")
    .update(`ai-learning:${collectionName}:${legacyId}`, "utf8")
    .digest("hex")
    .slice(0, 24);
}

function buildDeterministicIdRegistry(backupData) {
  const byKey = new Map();
  const reverseSeen = new Map(); // hex24 -> "collectionName:legacyId"
  const mappingByCollection = {};

  function register(collectionName, legacyId) {
    const composite = `${collectionName}:${legacyId}`;
    if (byKey.has(composite)) {
      return byKey.get(composite);
    }
    const hex = legacyIdToObjectIdHex(collectionName, String(legacyId));
    const prior = reverseSeen.get(hex);
    if (prior && prior !== composite) {
      throw new ConflictError(
        `Deterministic ObjectId hash collision detected between "${prior}" and "${composite}" (${hex})`
      );
    }
    reverseSeen.set(hex, composite);
    byKey.set(composite, hex);
    if (!mappingByCollection[collectionName]) {
      mappingByCollection[collectionName] = {};
    }
    mappingByCollection[collectionName][String(legacyId)] = hex;
    return hex;
  }

  for (const u of backupData.users || []) register("users", u.id);
  for (const c of backupData.courses || []) register("courses", c.id);
  for (const e of backupData.enrolments || []) register("enrolments", e.id);
  for (const m of backupData.materials || []) {
    register("materials", m.id);
    for (const v of m.versions || []) {
      register("material_versions", `${m.id}:v${v.version}`);
    }
  }
  for (const ch of backupData.chunks || []) {
    register("material_chunks", ch.chunkId);
  }
  for (const j of backupData.jobs || []) register("ingestion_jobs", j.id);
  for (const conv of backupData.conversations || []) register("conversations", conv.id);
  for (const q of backupData.questions || []) register("questions", q.id);
  for (const att of backupData.quizAttempts || []) register("quiz_attempts", att.id);
  for (const act of backupData.activities || []) register("activities", act.id);
  for (const rec of backupData.recommendations || []) register("recommendations", rec.id);
  for (const fb of backupData.feedback || []) register("feedback", fb.id);
  for (const n of backupData.notifications || []) register("notifications", n.id);
  for (const aud of backupData.auditLogs || []) register("audit_logs", aud.id);

  return {
    get(collectionName, legacyId) {
      if (legacyId === null || legacyId === undefined) return null;
      const composite = `${collectionName}:${legacyId}`;
      if (byKey.has(composite)) return byKey.get(composite);
      throw new ValidationError(
        `Unregistered foreign key reference "${composite}" in source data`
      );
    },
    has(collectionName, legacyId) {
      return byKey.has(`${collectionName}:${legacyId}`);
    },
    toJSON() {
      return {
        formula: 'SHA-256("ai-learning:" + collectionName + ":" + legacyId).slice(0, 24)',
        totalMappedIds: byKey.size,
        collisionCheckPassed: true,
        collections: mappingByCollection,
      };
    },
  };
}

module.exports = {
  legacyIdToObjectIdHex,
  buildDeterministicIdRegistry,
};
