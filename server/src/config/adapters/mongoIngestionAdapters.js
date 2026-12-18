// server/src/config/adapters/mongoIngestionAdapters.js
// Layer 4: Repository-backed MongoDB Index & Retrieval Adapters (ADR-003, ADR-004)
// Enforces courseId isolation, active === true && approved === true filtering, and zero Mongoose leaks.

const { scoreCourseChunks, tokenize, extractTechnicalTokens } = require("./textUtils");

function buildSafeMongoTextQuery(rawQuery) {
  const query = String(rawQuery || "").trim();
  if (!query) return null;
  const techTokens = extractTechnicalTokens(query);
  const plainTokens = tokenize(query).filter(
    (tok) => /^[a-z0-9]{3,}$/i.test(tok) && !techTokens.includes(tok)
  );
  // Short/symbolic technical queries (e.g., "C++", "O(1)", "2-3", "ER") bypass Mongo $text
  // because MongoDB strips symbols and short tokens.
  if (plainTokens.length === 0) return null;
  return plainTokens.join(" ");
}

function createMongoStorageAdapters(repos) {
  const indexAdapter = {
    async upsertChunks(chunks) {
      if (!Array.isArray(chunks) || chunks.length === 0) return;
      const materialId = chunks[0].materialId;
      const courseId = chunks[0].courseId;
      const mat = await repos.materials.findById(materialId, courseId);
      const isApproved = mat ? mat.approved !== false : true;

      await repos.chunks.deactivateByMaterial(materialId, courseId);

      const docs = chunks.map((chunk, idx) => ({
        ...chunk,
        chunkId: `${chunk.materialId}_v${chunk.version}_p${chunk.pageNumber}_${idx}`,
        approved: isApproved,
      }));
      await repos.chunks.insertManyForVersion(docs);
    },

    async deactivateMaterialChunks({ materialId, courseId }) {
      await repos.chunks.deactivateByMaterial(materialId, courseId);
    },

    async removeMaterialChunks({ materialId, courseId }) {
      await repos.chunks.deleteByMaterial(materialId, courseId);
    },

    async setMaterialApproval({ materialId, courseId, approved }) {
      await repos.chunks.setApprovalByMaterial(materialId, courseId, Boolean(approved));
    },
  };

  function filterEligibleChunks(chunks, courseId, allowedVersions) {
    return (chunks || []).filter((ch) => {
      if (ch.courseId !== courseId || ch.active !== true || ch.approved !== true) {
        return false;
      }
      const expectedVer = allowedVersions.get(ch.materialId);
      return expectedVer !== undefined && Number(ch.version) === expectedVer;
    });
  }

  const retrievalAdapter = {
    async searchApprovedChunks({ courseId, query, minRelevanceScore = 0.15 }) {
      if (!courseId) return [];
      const textSearchQuery =
        typeof repos.chunks.searchByCourseText === "function"
          ? buildSafeMongoTextQuery(query)
          : null;

      const [activeMaterials, candidateChunks] = await Promise.all([
        repos.materials.listByCourse(courseId, { includeHidden: false }),
        textSearchQuery
          ? repos.chunks.searchByCourseText(courseId, textSearchQuery, { limit: 40 })
          : repos.chunks.listByCourse(courseId, { activeOnly: true }),
      ]);

      // Defense in depth: only retrieve chunks belonging to active, approved, non-deleted materials
      // at their latest active version (never stale/hidden/unapproved material content).
      const allowedVersions = new Map();
      for (const m of activeMaterials) {
        if (m.active === true && m.approved !== false && !m.deletedAt) {
          allowedVersions.set(m.id, Number(m.currentVersion ?? m.version ?? 1));
        }
      }

      const eligibleCandidates = filterEligibleChunks(candidateChunks, courseId, allowedVersions);
      const scoredCandidates = scoreCourseChunks(eligibleCandidates, query);

      // Hybrid fallback: if $text candidate lookup returns no candidates >= relevance threshold,
      // safely scan active course chunks so technical/partial substrings are never silently dropped.
      if (
        textSearchQuery &&
        (scoredCandidates.length === 0 || (scoredCandidates[0].score || 0) < minRelevanceScore)
      ) {
        const allActiveApprovedChunks = await repos.chunks.listByCourse(courseId, {
          activeOnly: true,
        });
        const eligibleAll = filterEligibleChunks(
          allActiveApprovedChunks,
          courseId,
          allowedVersions
        );
        return scoreCourseChunks(eligibleAll, query);
      }

      return scoredCandidates;
    },
  };

  return { indexAdapter, retrievalAdapter };
}

module.exports = { createMongoStorageAdapters, buildSafeMongoTextQuery };
