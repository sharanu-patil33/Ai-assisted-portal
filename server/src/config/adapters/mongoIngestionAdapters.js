// server/src/config/adapters/mongoIngestionAdapters.js
// Layer 4: Repository-backed MongoDB Index & Retrieval Adapters (ADR-003, ADR-004)
// Enforces courseId isolation, active === true && approved === true filtering, and zero Mongoose leaks.

const { scoreCourseChunks } = require("./textUtils");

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

  const retrievalAdapter = {
    async searchApprovedChunks({ courseId, query }) {
      if (!courseId) return [];
      const [activeMaterials, activeApprovedChunks] = await Promise.all([
        repos.materials.listByCourse(courseId, { includeHidden: false }),
        repos.chunks.listByCourse(courseId, { activeOnly: true }),
      ]);

      // Defense in depth: only retrieve chunks belonging to active, approved, non-deleted materials
      // at their latest active version (never stale/hidden/unapproved material content).
      const allowedVersions = new Map();
      for (const m of activeMaterials) {
        if (m.active === true && m.approved !== false && !m.deletedAt) {
          allowedVersions.set(m.id, Number(m.currentVersion ?? m.version ?? 1));
        }
      }

      const eligibleChunks = activeApprovedChunks.filter((ch) => {
        if (ch.courseId !== courseId || ch.active !== true || ch.approved !== true) {
          return false;
        }
        const expectedVer = allowedVersions.get(ch.materialId);
        return expectedVer !== undefined && Number(ch.version) === expectedVer;
      });

      return scoreCourseChunks(eligibleChunks, query);
    },
  };

  return { indexAdapter, retrievalAdapter };
}

module.exports = { createMongoStorageAdapters };
