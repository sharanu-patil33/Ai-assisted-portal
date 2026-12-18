// server/src/config/repositories/mongo/materialAndIngestionRepositories.js
// Layer 4 MongoDB Repositories (#4 materials, #5 material_versions, #6 material_chunks, #7 ingestion_jobs)

const {
  Material,
  MaterialVersion,
  MaterialChunk,
  IngestionJob,
} = require("./models/materialAndIngestionModels");
const { mapMongoError } = require("./mongoErrors");
const {
  ensureMongoConnected,
  requireCourseId,
  toObjectId,
  toQueryObjectId,
  optionalIdToMongoDoc,
  toPlainDto,
  buildSessionOption,
  resolvePagination,
} = require("./mongoMappers");

class MaterialRepository {
  async listByCourse(
    courseId,
    { includeHidden = false, includeDeleted = false, topicId = null, limit, offset } = {},
    options = {}
  ) {
    requireCourseId(courseId, "materials.listByCourse");
    ensureMongoConnected("materials.listByCourse");
    const courseOid = toQueryObjectId(courseId);
    if (!courseOid) return [];
    try {
      const query = { courseId: courseOid };
      if (!includeDeleted) query.deletedAt = null;
      if (!includeHidden) query.active = true;
      if (topicId) query.topicId = String(topicId);

      const page = resolvePagination({ limit, offset });
      let q = Material.find(query).sort({ createdAt: -1 });
      if (page.offset) q = q.skip(page.offset);
      if (page.limit) q = q.limit(page.limit);
      if (options.session) q = q.session(options.session);
      const docs = await q.lean().exec();
      return docs.map((d) => toPlainDto(d));
    } catch (err) {
      throw mapMongoError(err, "materials.listByCourse");
    }
  }

  async findById(materialId, courseId, options = {}) {
    requireCourseId(courseId, "materials.findById");
    ensureMongoConnected("materials.findById");
    const matOid = toQueryObjectId(materialId);
    const courseOid = toQueryObjectId(courseId);
    if (!matOid || !courseOid) return null;
    try {
      let q = Material.findOne({ _id: matOid, courseId: courseOid });
      if (options.session) q = q.session(options.session);
      const doc = await q.lean().exec();
      return toPlainDto(doc);
    } catch (err) {
      throw mapMongoError(err, "materials.findById");
    }
  }

  async create(material, options = {}) {
    ensureMongoConnected("materials.create");
    requireCourseId(material && material.courseId, "materials.create");
    try {
      const payload = {
        ...(material.id ? { _id: optionalIdToMongoDoc(material.id) } : {}),
        courseId: toObjectId(material.courseId, "courseId"),
        topicId: material.topicId,
        fileName: material.fileName,
        fileType: material.fileType,
        isScanned: Boolean(material.isScanned),
        currentVersion: Number(material.currentVersion ?? material.version ?? 1),
        status: material.status || "PENDING",
        active: material.active !== undefined ? Boolean(material.active) : true,
        approved: material.approved !== undefined ? Boolean(material.approved) : true,
        chunkCount: Number(material.chunkCount || 0),
        errorReason: material.errorReason ?? null,
        uploadedBy: toObjectId(material.uploadedBy, "uploadedBy"),
        deletedAt: material.deletedAt || null,
        ...(material.createdAt ? { createdAt: new Date(material.createdAt) } : {}),
        ...(material.updatedAt ? { updatedAt: new Date(material.updatedAt) } : {}),
      };
      const [created] = await Material.create([payload], buildSessionOption(options));
      return toPlainDto(created);
    } catch (err) {
      throw mapMongoError(err, "materials.create");
    }
  }

  async update(materialId, courseId, patch = {}, options = {}) {
    requireCourseId(courseId, "materials.update");
    ensureMongoConnected("materials.update");
    const matOid = toQueryObjectId(materialId);
    const courseOid = toQueryObjectId(courseId);
    if (!matOid || !courseOid) return null;
    try {
      const safePatch = { ...patch };
      delete safePatch.id;
      delete safePatch._id;
      delete safePatch.courseId;
      if (safePatch.version !== undefined && safePatch.currentVersion === undefined) {
        safePatch.currentVersion = safePatch.version;
        delete safePatch.version;
      }
      const updated = await Material.findOneAndUpdate(
        { _id: matOid, courseId: courseOid },
        { $set: safePatch },
        { returnDocument: "after", runValidators: true, ...buildSessionOption(options) }
      )
        .lean()
        .exec();
      return toPlainDto(updated);
    } catch (err) {
      throw mapMongoError(err, "materials.update");
    }
  }

  async softDelete(materialId, courseId, options = {}) {
    requireCourseId(courseId, "materials.softDelete");
    return this.update(
      materialId,
      courseId,
      { active: false, deletedAt: new Date() },
      options
    );
  }
}

class MaterialVersionRepository {
  async listByMaterial(materialId, courseId, { limit, offset } = {}, options = {}) {
    requireCourseId(courseId, "materialVersions.listByMaterial");
    ensureMongoConnected("materialVersions.listByMaterial");
    const matOid = toQueryObjectId(materialId);
    const courseOid = toQueryObjectId(courseId);
    if (!matOid || !courseOid) return [];
    try {
      const page = resolvePagination({ limit, offset });
      let q = MaterialVersion.find({ courseId: courseOid, materialId: matOid }).sort({
        version: -1,
      });
      if (page.offset) q = q.skip(page.offset);
      if (page.limit) q = q.limit(page.limit);
      if (options.session) q = q.session(options.session);
      const docs = await q.lean().exec();
      return docs.map((d) => toPlainDto(d));
    } catch (err) {
      throw mapMongoError(err, "materialVersions.listByMaterial");
    }
  }

  async findByMaterialAndVersion(materialId, version, courseId, options = {}) {
    requireCourseId(courseId, "materialVersions.findByMaterialAndVersion");
    ensureMongoConnected("materialVersions.findByMaterialAndVersion");
    const matOid = toQueryObjectId(materialId);
    const courseOid = toQueryObjectId(courseId);
    if (!matOid || !courseOid) return null;
    try {
      let q = MaterialVersion.findOne({
        courseId: courseOid,
        materialId: matOid,
        version: Number(version),
      });
      if (options.session) q = q.session(options.session);
      const doc = await q.lean().exec();
      return toPlainDto(doc);
    } catch (err) {
      throw mapMongoError(err, "materialVersions.findByMaterialAndVersion");
    }
  }

  async create(versionRecord, options = {}) {
    ensureMongoConnected("materialVersions.create");
    requireCourseId(versionRecord && versionRecord.courseId, "materialVersions.create");
    try {
      const sourceKind = versionRecord.sourceKind || "upload";
      const payload = {
        ...(versionRecord.id ? { _id: optionalIdToMongoDoc(versionRecord.id) } : {}),
        materialId: toObjectId(versionRecord.materialId, "materialId"),
        courseId: toObjectId(versionRecord.courseId, "courseId"),
        version: Number(versionRecord.version),
        fileName: versionRecord.fileName,
        sourceKind,
        storageStatus:
          versionRecord.storageStatus ||
          (sourceKind === "legacy_seed_without_binary" ? "missing" : "available"),
        mimeType: versionRecord.mimeType ?? null,
        sizeBytes:
          versionRecord.sizeBytes !== undefined && versionRecord.sizeBytes !== null
            ? Number(versionRecord.sizeBytes)
            : null,
        storageKey: versionRecord.storageKey ?? null,
        checksumSha256: versionRecord.checksumSha256 ?? null,
        status: versionRecord.status || "PENDING",
        errorReason: versionRecord.errorReason ?? null,
        uploadedBy: toObjectId(versionRecord.uploadedBy, "uploadedBy"),
        ...(versionRecord.createdAt ? { createdAt: new Date(versionRecord.createdAt) } : {}),
      };
      const [created] = await MaterialVersion.create([payload], buildSessionOption(options));
      return toPlainDto(created);
    } catch (err) {
      throw mapMongoError(err, "materialVersions.create");
    }
  }

  async updateStatus(materialId, version, courseId, { status, errorReason = null }, options = {}) {
    requireCourseId(courseId, "materialVersions.updateStatus");
    ensureMongoConnected("materialVersions.updateStatus");
    const matOid = toQueryObjectId(materialId);
    const courseOid = toQueryObjectId(courseId);
    if (!matOid || !courseOid) return null;
    try {
      const updated = await MaterialVersion.findOneAndUpdate(
        { courseId: courseOid, materialId: matOid, version: Number(version) },
        { $set: { status, errorReason } },
        { returnDocument: "after", runValidators: true, ...buildSessionOption(options) }
      )
        .lean()
        .exec();
      return toPlainDto(updated);
    } catch (err) {
      throw mapMongoError(err, "materialVersions.updateStatus");
    }
  }

  async update(materialId, version, courseId, patch = {}, options = {}) {
    requireCourseId(courseId, "materialVersions.update");
    ensureMongoConnected("materialVersions.update");
    const matOid = toQueryObjectId(materialId);
    const courseOid = toQueryObjectId(courseId);
    if (!matOid || !courseOid) return null;
    try {
      const updated = await MaterialVersion.findOneAndUpdate(
        { courseId: courseOid, materialId: matOid, version: Number(version) },
        { $set: patch },
        { returnDocument: "after", runValidators: true, ...buildSessionOption(options) }
      )
        .lean()
        .exec();
      return toPlainDto(updated);
    } catch (err) {
      throw mapMongoError(err, "materialVersions.update");
    }
  }

  async delete(materialId, version, courseId, options = {}) {
    requireCourseId(courseId, "materialVersions.delete");
    ensureMongoConnected("materialVersions.delete");
    const matOid = toQueryObjectId(materialId);
    const courseOid = toQueryObjectId(courseId);
    if (!matOid || !courseOid) return false;
    try {
      await MaterialVersion.deleteOne(
        { courseId: courseOid, materialId: matOid, version: Number(version) },
        buildSessionOption(options)
      ).exec();
      return false;
    } catch (err) {
      throw mapMongoError(err, "materialVersions.delete");
    }
  }
}

class MaterialChunkRepository {
  async listByCourse(
    courseId,
    { activeOnly = true, topicId = null, materialId = null, includeText = true, limit, offset } = {},
    options = {}
  ) {
    requireCourseId(courseId, "chunks.listByCourse");
    ensureMongoConnected("chunks.listByCourse");
    const courseOid = toQueryObjectId(courseId);
    if (!courseOid) return [];
    try {
      const query = { courseId: courseOid };
      if (activeOnly) {
        query.active = true;
        query.approved = true;
      }
      if (topicId) query.topicId = String(topicId);
      if (materialId) {
        const matOid = toQueryObjectId(materialId);
        if (!matOid) return [];
        query.materialId = matOid;
      }

      const page = resolvePagination({ limit, offset });
      let q = MaterialChunk.find(query).sort({ materialId: 1, version: -1, pageNumber: 1 });
      if (includeText === false) q = q.select("-text");
      if (page.offset) q = q.skip(page.offset);
      if (page.limit) q = q.limit(page.limit);
      if (options.session) q = q.session(options.session);
      const docs = await q.lean().exec();
      return docs.map((d) => toPlainDto(d));
    } catch (err) {
      throw mapMongoError(err, "chunks.listByCourse");
    }
  }

  async searchByCourseText(
    courseId,
    queryText,
    { topicId = null, limit = 20, offset = 0 } = {},
    options = {}
  ) {
    requireCourseId(courseId, "chunks.searchByCourseText");
    ensureMongoConnected("chunks.searchByCourseText");
    const courseOid = toQueryObjectId(courseId);
    if (!courseOid) return [];
    const cleanQuery = typeof queryText === "string" ? queryText.trim() : "";
    if (!cleanQuery) return [];
    try {
      const filter = {
        courseId: courseOid,
        active: true,
        approved: true,
        $text: { $search: cleanQuery },
      };
      if (topicId) filter.topicId = String(topicId);
      const page = resolvePagination({ limit, offset });
      let q = MaterialChunk.find(filter, { score: { $meta: "textScore" } }).sort({
        score: { $meta: "textScore" },
      });
      if (page.offset) q = q.skip(page.offset);
      if (page.limit) q = q.limit(page.limit);
      if (options.session) q = q.session(options.session);
      const docs = await q.lean().exec();
      return docs.map((d) => toPlainDto(d));
    } catch (err) {
      throw mapMongoError(err, "chunks.searchByCourseText");
    }
  }

  async insertManyForVersion(chunks = [], options = {}) {
    ensureMongoConnected("chunks.insertManyForVersion");
    if (!Array.isArray(chunks) || chunks.length === 0) return [];
    try {
      const docsToInsert = chunks.map((chunk, idx) => {
        requireCourseId(chunk.courseId, "chunks.insertManyForVersion");
        return {
          chunkId:
            chunk.chunkId ||
            `${chunk.materialId}_v${chunk.version}_p${chunk.pageNumber}_${idx}`,
          courseId: toObjectId(chunk.courseId, "courseId"),
          topicId: chunk.topicId,
          materialId: toObjectId(chunk.materialId, "materialId"),
          fileName: chunk.fileName,
          version: Number(chunk.version),
          pageNumber: Number(chunk.pageNumber),
          active: chunk.active !== undefined ? Boolean(chunk.active) : true,
          approved: chunk.approved !== undefined ? Boolean(chunk.approved) : true,
          text: chunk.text,
          ...(chunk.createdAt ? { createdAt: new Date(chunk.createdAt) } : {}),
        };
      });
      const inserted = await MaterialChunk.insertMany(
        docsToInsert,
        { ordered: true, ...buildSessionOption(options) }
      );
      return inserted.map((d) => toPlainDto(d));
    } catch (err) {
      throw mapMongoError(err, "chunks.insertManyForVersion");
    }
  }

  async deactivateByMaterial(materialId, courseId, options = {}) {
    requireCourseId(courseId, "chunks.deactivateByMaterial");
    ensureMongoConnected("chunks.deactivateByMaterial");
    const matOid = toQueryObjectId(materialId);
    const courseOid = toQueryObjectId(courseId);
    if (!matOid || !courseOid) return 0;
    try {
      const res = await MaterialChunk.updateMany(
        { courseId: courseOid, materialId: matOid, active: true },
        { $set: { active: false } },
        buildSessionOption(options)
      ).exec();
      return res.modifiedCount || 0;
    } catch (err) {
      throw mapMongoError(err, "chunks.deactivateByMaterial");
    }
  }

  async setApprovalByMaterial(materialId, courseId, approved, options = {}) {
    requireCourseId(courseId, "chunks.setApprovalByMaterial");
    ensureMongoConnected("chunks.setApprovalByMaterial");
    const matOid = toQueryObjectId(materialId);
    const courseOid = toQueryObjectId(courseId);
    if (!matOid || !courseOid) return 0;
    try {
      const res = await MaterialChunk.updateMany(
        { courseId: courseOid, materialId: matOid },
        { $set: { approved: Boolean(approved) } },
        buildSessionOption(options)
      ).exec();
      return res.modifiedCount || 0;
    } catch (err) {
      throw mapMongoError(err, "chunks.setApprovalByMaterial");
    }
  }

  async deleteByMaterial(materialId, courseId, options = {}) {
    requireCourseId(courseId, "chunks.deleteByMaterial");
    ensureMongoConnected("chunks.deleteByMaterial");
    const matOid = toQueryObjectId(materialId);
    const courseOid = toQueryObjectId(courseId);
    if (!matOid || !courseOid) return 0;
    try {
      const res = await MaterialChunk.deleteMany(
        { courseId: courseOid, materialId: matOid },
        buildSessionOption(options)
      ).exec();
      return res.deletedCount || 0;
    } catch (err) {
      throw mapMongoError(err, "chunks.deleteByMaterial");
    }
  }
}

class IngestionJobRepository {
  async listByCourse(courseId, { status = null, limit, offset } = {}, options = {}) {
    requireCourseId(courseId, "jobs.listByCourse");
    ensureMongoConnected("jobs.listByCourse");
    const courseOid = toQueryObjectId(courseId);
    if (!courseOid) return [];
    try {
      const query = { courseId: courseOid };
      if (status) query.status = status;
      const page = resolvePagination({ limit, offset });
      let q = IngestionJob.find(query).sort({ createdAt: -1 });
      if (page.offset) q = q.skip(page.offset);
      if (page.limit) q = q.limit(page.limit);
      if (options.session) q = q.session(options.session);
      const docs = await q.lean().exec();
      return docs.map((d) => toPlainDto(d));
    } catch (err) {
      throw mapMongoError(err, "jobs.listByCourse");
    }
  }

  async findById(jobId, options = {}) {
    ensureMongoConnected("jobs.findById");
    const jobOid = toQueryObjectId(jobId);
    if (!jobOid) return null;
    try {
      let q = IngestionJob.findById(jobOid);
      if (options.session) q = q.session(options.session);
      const doc = await q.lean().exec();
      return toPlainDto(doc);
    } catch (err) {
      throw mapMongoError(err, "jobs.findById");
    }
  }

  async listDuePending(now = new Date(), { limit = 50 } = {}, options = {}) {
    ensureMongoConnected("jobs.listDuePending");
    try {
      const nowDate = now instanceof Date ? now : new Date(now);
      let q = IngestionJob.find({
        status: "PENDING",
        nextRunAt: { $lte: nowDate },
      })
        .sort({ nextRunAt: 1 })
        .limit(Math.min(Math.max(Number(limit) || 50, 1), 200));
      if (options.session) q = q.session(options.session);
      const docs = await q.lean().exec();
      return docs.map((d) => toPlainDto(d));
    } catch (err) {
      throw mapMongoError(err, "jobs.listDuePending");
    }
  }

  async listStaleProcessing(cutoff = new Date(), options = {}) {
    ensureMongoConnected("jobs.listStaleProcessing");
    try {
      const cutoffDate = cutoff instanceof Date ? cutoff : new Date(cutoff);
      let q = IngestionJob.find({
        status: "PROCESSING",
        lockedAt: { $ne: null, $lt: cutoffDate },
      }).sort({ lockedAt: 1 });
      if (options.session) q = q.session(options.session);
      const docs = await q.lean().exec();
      return docs.map((d) => toPlainDto(d));
    } catch (err) {
      throw mapMongoError(err, "jobs.listStaleProcessing");
    }
  }

  async claimNextDueJob(now = new Date(), options = {}) {
    ensureMongoConnected("jobs.claimNextDueJob");
    try {
      const nowDate = now instanceof Date ? now : new Date(now);
      const claimed = await IngestionJob.findOneAndUpdate(
        {
          status: "PENDING",
          nextRunAt: { $lte: nowDate },
        },
        {
          $set: { status: "PROCESSING", lockedAt: nowDate },
          $inc: { attempts: 1 },
        },
        {
          sort: { nextRunAt: 1 },
          returnDocument: "after",
          runValidators: true,
          ...buildSessionOption(options),
        }
      )
        .lean()
        .exec();
      return toPlainDto(claimed);
    } catch (err) {
      throw mapMongoError(err, "jobs.claimNextDueJob");
    }
  }

  async create(job, options = {}) {
    ensureMongoConnected("jobs.create");
    requireCourseId(job && job.courseId, "jobs.create");
    try {
      const payload = {
        ...(job.id ? { _id: optionalIdToMongoDoc(job.id) } : {}),
        courseId: toObjectId(job.courseId, "courseId"),
        materialId: toObjectId(job.materialId, "materialId"),
        version: Number(job.version || 1),
        status: job.status || "PENDING",
        attempts: Number(job.attempts || 0),
        maxRetries: Number(job.maxRetries ?? 3),
        storageKey: job.storageKey || (job.payload && job.payload.storageKey),
        isScanned: Boolean(
          job.isScanned !== undefined
            ? job.isScanned
            : job.payload && job.payload.isScanned
        ),
        fileType: job.fileType || (job.payload && job.payload.fileType),
        errorReason: job.errorReason ?? null,
        nextRunAt: job.nextRunAt ? new Date(job.nextRunAt) : new Date(),
        lockedAt: job.lockedAt ? new Date(job.lockedAt) : null,
      };
      const [created] = await IngestionJob.create([payload], buildSessionOption(options));
      return toPlainDto(created);
    } catch (err) {
      throw mapMongoError(err, "jobs.create");
    }
  }

  async update(jobId, patch = {}, options = {}) {
    ensureMongoConnected("jobs.update");
    const jobOid = toQueryObjectId(jobId);
    if (!jobOid) return null;
    try {
      const safePatch = { ...patch };
      delete safePatch.id;
      delete safePatch._id;
      if (safePatch.nextRunAt) safePatch.nextRunAt = new Date(safePatch.nextRunAt);
      if (safePatch.lockedAt !== undefined && safePatch.lockedAt !== null) {
        safePatch.lockedAt = new Date(safePatch.lockedAt);
      }
      const updated = await IngestionJob.findByIdAndUpdate(
        jobOid,
        { $set: safePatch },
        { returnDocument: "after", runValidators: true, ...buildSessionOption(options) }
      )
        .lean()
        .exec();
      return toPlainDto(updated);
    } catch (err) {
      throw mapMongoError(err, "jobs.update");
    }
  }
}

module.exports = {
  MaterialRepository,
  MaterialVersionRepository,
  MaterialChunkRepository,
  IngestionJobRepository,
};
