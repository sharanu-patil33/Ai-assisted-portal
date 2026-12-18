// server/src/modules/ingestion/ingestionOrchestrator.js
// Layer 3: Ingestion Job Lifecycle, Idempotency, Retry Backoff & Stale-Lock Recovery (ADR-002, SG-17)
// Calls Lab 4's verbatim ingestAndIndexMaterial without modifying ingestionService.js.

const crypto = require("crypto");
const { ingestAndIndexMaterial } = require("./ingestionService");

const DEFAULT_WORKER_BACKOFF_MS = [1000, 5000, 15000];
const NON_RETRYABLE_REASON_RE =
  /Missing required|Unsupported file type|not supported|not a valid|empty|no extractable text|Invalid .*signature|Executable binaries|MIME type|OCR engine unavailable|scanned PDF/i;

function sanitizeMaterialFailureReason(rawReason) {
  const raw = String(rawReason || "").trim();
  if (!raw) return "Material processing failed. Please try uploading the file again.";
  if (/OCR engine unavailable|OCR.*not enabled|scanned PDF/i.test(raw)) {
    return "This scanned PDF cannot be processed automatically yet because OCR is not configured.";
  }
  if (/ECONNREFUSED|ETIMEDOUT|Mongo|TypeError|ReferenceError|SyntaxError|at\s+\S+\s+\(|[A-Za-z]:\\/i.test(raw)) {
    return "Material processing failed. Please try again later.";
  }
  return raw;
}

function updateMaterialVersionStatus(material, status) {
  if (!Array.isArray(material.versions)) return [];
  return material.versions.map((v) =>
    v.version === material.version ? { ...v, status } : v
  );
}

function isDeterministicFailure(reason) {
  return NON_RETRYABLE_REASON_RE.test(String(reason || ""));
}

async function recordIngestionAudit(repos, { action, actorId = null, targetId, details }) {
  if (!repos || !repos.auditLogs) return;
  await repos.auditLogs.create({
    ...(repos.driver === "mongo" ? {} : { id: `aud-${crypto.randomUUID()}` }),
    action,
    actorId,
    targetId,
    details,
    createdAt: new Date().toISOString(),
  });
}

async function markTerminalFailure(job, material, reason, repos, now = new Date().toISOString()) {
  await repos.jobs.update(job.id, {
    status: "FAILED",
    chunkCount: 0,
    errorReason: reason,
    lockedAt: null,
    updatedAt: now,
  });

  if (material) {
    const publicReason = sanitizeMaterialFailureReason(reason);
    await repos.materials.update(material.id, material.courseId, {
      status: "FAILED",
      chunkCount: 0,
      errorReason: publicReason,
      ...(Array.isArray(material.versions)
        ? { versions: updateMaterialVersionStatus(material, "FAILED") }
        : {}),
      updatedAt: now,
    });
  }

  if (repos.materialVersions) {
    await repos.materialVersions.updateStatus(
      job.materialId,
      job.version,
      job.courseId,
      { status: "FAILED", errorReason: reason }
    );
  }

  await recordIngestionAudit(repos, {
    action: "INGESTION_FAILED",
    actorId: material ? material.uploadedBy || null : null,
    targetId: job.materialId,
    details: { courseId: job.courseId, jobId: job.id, version: job.version, reason },
  });
}

async function resolveIngestionPayload(job, adapters) {
  if (job.payload) return job.payload;
  const material = await adapters.repos.materials.findById(job.materialId, job.courseId);
  const stored =
    adapters.fileStorageAdapter && job.storageKey
      ? await adapters.fileStorageAdapter.readMaterialPayload(job.storageKey)
      : null;
  return {
    materialId: job.materialId,
    courseId: job.courseId,
    topicId: material ? material.topicId : "",
    fileName: material ? material.fileName : "",
    fileType: job.fileType || (material ? material.fileType : ""),
    isScanned: Boolean(job.isScanned),
    version: Number(job.version || 1),
    contentText: stored ? stored.contentText : "",
    buffer: stored ? stored.buffer : null,
    pages: stored ? stored.pages : null,
    simulateFailure: stored ? Boolean(stored.simulateFailure) : false,
  };
}

async function processJob(jobId, adapters, options = {}) {
  const { repos } = adapters;
  const backoffSchedule = Array.isArray(options.backoffMs)
    ? options.backoffMs
    : DEFAULT_WORKER_BACKOFF_MS;

  const job = await repos.jobs.findById(jobId);
  if (!job) return null;

  // Idempotency guard: do not re-run an already INDEXED job
  if (job.status === "INDEXED") {
    return { skipped: true, status: "INDEXED" };
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const attemptNumber = (job.attempts || 0) + 1;

  await repos.jobs.update(jobId, {
    status: "PROCESSING",
    attempts: attemptNumber,
    lockedAt: nowIso,
    updatedAt: nowIso,
  });

  const payload = await resolveIngestionPayload(job, adapters);

  let result;
  let unexpectedError = null;
  try {
    result = await ingestAndIndexMaterial(payload, {
      textExtractor: adapters.textExtractor,
      ocrAdapter: adapters.ocrAdapter,
      indexAdapter: adapters.indexAdapter,
    });
  } catch (err) {
    unexpectedError = err;
    result = {
      indexed: false,
      status: "FAILED",
      chunkCount: 0,
      reason: (err && err.message) || "Unexpected ingestion failure",
    };
  }

  const doneIso = new Date().toISOString();
  const material = await repos.materials.findById(job.materialId, job.courseId);

  if (result.indexed && result.status === "INDEXED") {
    await repos.jobs.update(jobId, {
      status: "INDEXED",
      chunkCount: result.chunkCount,
      errorReason: null,
      lockedAt: null,
      updatedAt: doneIso,
    });
    if (material) {
      await repos.materials.update(material.id, material.courseId, {
        status: "INDEXED",
        currentVersion: Number(job.version),
        chunkCount: result.chunkCount,
        errorReason: null,
        ...(Array.isArray(material.versions)
          ? { versions: updateMaterialVersionStatus(material, "INDEXED") }
          : {}),
        updatedAt: doneIso,
      });
    }
    if (repos.materialVersions) {
      await repos.materialVersions.updateStatus(
        job.materialId,
        job.version,
        job.courseId,
        { status: "INDEXED", errorReason: null }
      );
    }
    return result;
  }

  const maxRetries = Number(job.maxRetries ?? 3);
  const canRetry =
    attemptNumber <= maxRetries &&
    !isDeterministicFailure(result.reason) &&
    !(payload && payload.simulateFailure && options.failFastOnSimulated !== false);

  if (canRetry) {
    const delayMs =
      backoffSchedule[Math.min(attemptNumber - 1, backoffSchedule.length - 1)] || 1000;
    const nextRunAt = new Date(Date.now() + delayMs).toISOString();
    await repos.jobs.update(jobId, {
      status: "PENDING",
      errorReason: result.reason,
      nextRunAt,
      lockedAt: null,
      updatedAt: doneIso,
    });
    return {
      ...result,
      status: "PENDING",
      retryScheduled: true,
      retryDelayMs: delayMs,
      nextRunAt,
      attemptNumber,
    };
  }

  await markTerminalFailure(job, material, result.reason, repos, doneIso);
  if (unexpectedError) {
    console.error(`[IngestionOrchestrator] Job ${jobId} failed permanently:`, unexpectedError.message);
  }
  return {
    ...result,
    status: "FAILED",
    retryScheduled: false,
  };
}

async function markJobUnexpectedFailure(jobId, err, adapters) {
  const { repos } = adapters;
  const job = await repos.jobs.findById(jobId);
  if (!job || job.status === "INDEXED" || job.status === "FAILED") return;
  const material = await repos.materials.findById(job.materialId, job.courseId);
  await markTerminalFailure(
    job,
    material,
    (err && err.message) || "Unexpected worker exception",
    repos
  );
}

async function recoverStaleProcessingJobs(adapters, staleTimeoutMs = 120000) {
  const { repos } = adapters;
  const cutoffIso = new Date(Date.now() - staleTimeoutMs).toISOString();
  const staleJobs = await repos.jobs.listStaleProcessing(cutoffIso);
  const recovered = [];

  for (const job of staleJobs) {
    const maxRetries = Number(job.maxRetries ?? 3);
    const nowIso = new Date().toISOString();
    if ((job.attempts || 0) <= maxRetries) {
      await repos.jobs.update(job.id, {
        status: "PENDING",
        lockedAt: null,
        nextRunAt: nowIso,
        errorReason: "Recovered stale PROCESSING job after worker interruption",
        updatedAt: nowIso,
      });
      recovered.push({ jobId: job.id, action: "REQUEUED" });
    } else {
      const material = await repos.materials.findById(job.materialId, job.courseId);
      await markTerminalFailure(
        job,
        material,
        "Stale PROCESSING job exceeded maxRetries",
        repos,
        nowIso
      );
      recovered.push({ jobId: job.id, action: "DEAD_LETTERED" });
    }
    await recordIngestionAudit(repos, {
      action: "INGESTION_RECOVERY",
      targetId: job.id,
      details: { courseId: job.courseId, attempts: job.attempts },
    });
  }

  return recovered;
}

module.exports = {
  processJob,
  markJobUnexpectedFailure,
  recoverStaleProcessingJobs,
  DEFAULT_WORKER_BACKOFF_MS,
  isDeterministicFailure,
};
