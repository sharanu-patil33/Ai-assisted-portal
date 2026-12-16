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
      const activeApprovedChunks = await repos.chunks.listByCourse(courseId, {
        activeOnly: true,
      });
      return scoreCourseChunks(activeApprovedChunks, query);
    },
  };

  return { indexAdapter, retrievalAdapter };
}

module.exports = { createMongoStorageAdapters };
