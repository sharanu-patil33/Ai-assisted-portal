// server/src/models/auditEntry.js
// Shared audit payload builder and logger for Layer 3 domain services

const crypto = require("crypto");

function buildAuditEntry(
  repos,
  { action, actorId = null, targetId = null, details = {}, createdAt = new Date().toISOString() }
) {
  return {
    ...(repos && repos.driver === "mongo" ? {} : { id: `aud-${crypto.randomUUID()}` }),
    action,
    actorId,
    targetId,
    details,
    createdAt,
  };
}

async function recordAuditEntry(repos, entry) {
  if (!repos || !repos.auditLogs) return null;
  return repos.auditLogs.create(buildAuditEntry(repos, entry));
}

module.exports = {
  buildAuditEntry,
  recordAuditEntry,
};
