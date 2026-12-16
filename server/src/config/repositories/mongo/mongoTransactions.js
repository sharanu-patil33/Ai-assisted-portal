// server/src/config/repositories/mongo/mongoTransactions.js
// Layer 4: Mongoose Replica-Set Transaction Manager & Documented Multi-Document Atomic Units of Work
// Policy: <= 2 transient transaction retries (200ms, 600ms); 0 retries for non-transient/validation/conflict errors.

const mongoose = require("mongoose");
const { mapMongoError, isTransientMongoError } = require("./mongoErrors");
const { ensureMongoConnected } = require("./mongoMappers");

const DEFAULT_TX_RETRY_DELAYS_MS = [200, 600];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runInTransaction(
  workFn,
  {
    maxRetries = 2,
    retryDelaysMs = DEFAULT_TX_RETRY_DELAYS_MS,
    startSessionFn = null,
    operation = "transaction",
  } = {}
) {
  if (typeof workFn !== "function") {
    throw new TypeError("runInTransaction requires a callback function");
  }
  ensureMongoConnected(operation);

  const clampedMaxRetries = Math.min(Math.max(Number(maxRetries) || 0, 0), 2);
  let attempt = 0;

  while (true) {
    const session = startSessionFn
      ? await startSessionFn()
      : await mongoose.startSession();
    try {
      session.startTransaction();
      const result = await workFn(session);
      await session.commitTransaction();
      return result;
    } catch (err) {
      if (session && typeof session.abortTransaction === "function") {
        await session.abortTransaction().catch(() => {});
      }
      if (attempt < clampedMaxRetries && isTransientMongoError(err)) {
        const delayMs =
          retryDelaysMs[Math.min(attempt, retryDelaysMs.length - 1)] || 200;
        attempt += 1;
        await sleep(delayMs);
        continue;
      }
      throw mapMongoError(err, operation);
    } finally {
      if (session && typeof session.endSession === "function") {
        await session.endSession().catch(() => {});
      }
    }
  }
}

/**
 * Documented Atomic Transaction #1:
 * Material version completion & chunk swap (materials + material_versions + material_chunks + ingestion_jobs).
 */
function createMongoTransactionWorkflows(repos, txOptions = {}) {
  return {
    runInTransaction: (workFn, opts = {}) =>
      runInTransaction(workFn, { ...txOptions, ...opts }),

    async activateMaterialVersionTx({
      courseId,
      materialId,
      version,
      chunks = [],
      jobId = null,
    }) {
      return runInTransaction(
        async (session) => {
          const updatedVersion = await repos.materialVersions.updateStatus(
            materialId,
            version,
            courseId,
            { status: "INDEXED", errorReason: null },
            { session }
          );

          await repos.chunks.deactivateByMaterial(materialId, courseId, { session });
          const insertedChunks =
            Array.isArray(chunks) && chunks.length > 0
              ? await repos.chunks.insertManyForVersion(chunks, { session })
              : [];

          const updatedMaterial = await repos.materials.update(
            materialId,
            courseId,
            {
              currentVersion: version,
              status: "INDEXED",
              active: true,
              chunkCount: insertedChunks.length,
              errorReason: null,
            },
            { session }
          );

          const updatedJob = jobId
            ? await repos.jobs.update(
                jobId,
                { status: "INDEXED", errorReason: null, lockedAt: null },
                { session }
              )
            : null;

          return {
            material: updatedMaterial,
            versionRecord: updatedVersion,
            chunks: insertedChunks,
            job: updatedJob,
          };
        },
        { ...txOptions, operation: "activateMaterialVersionTx" }
      );
    },

    /**
     * Documented Atomic Transaction #2:
     * Quiz submission + activity event + mastery upsert.
     */
    async submitQuizAttemptTx({ attempt, activity = null, masteryRecord = null }) {
      return runInTransaction(
        async (session) => {
          const savedAttempt = await repos.attempts.create(attempt, { session });
          const enrichedActivity = activity
            ? { ...activity, attemptId: savedAttempt.id }
            : null;
          const savedActivity = enrichedActivity
            ? await repos.activities.create(enrichedActivity, { session })
            : null;
          const savedMastery = masteryRecord
            ? await repos.masteryRecords.upsert(masteryRecord, { session })
            : null;

          return {
            attempt: savedAttempt,
            activity: savedActivity,
            masteryRecord: savedMastery,
          };
        },
        { ...txOptions, operation: "submitQuizAttemptTx" }
      );
    },

    /**
     * Documented Atomic Transaction #3:
     * Feedback review + optional target question rejection + immutable audit log.
     */
    async reviewFeedbackAndRejectQuestionTx({
      courseId,
      feedbackId,
      feedbackPatch,
      questionId = null,
      questionPatch = null,
      auditEntry,
    }) {
      return runInTransaction(
        async (session) => {
          const updatedFeedback = await repos.feedback.update(
            feedbackId,
            courseId,
            feedbackPatch,
            { session }
          );
          const updatedQuestion =
            questionId && questionPatch
              ? await repos.questions.update(questionId, courseId, questionPatch, {
                  session,
                })
              : null;
          const savedAudit = auditEntry
            ? await repos.auditLogs.create(auditEntry, { session })
            : null;

          return {
            feedback: updatedFeedback,
            question: updatedQuestion,
            auditLog: savedAudit,
          };
        },
        { ...txOptions, operation: "reviewFeedbackAndRejectQuestionTx" }
      );
    },
  };
}

module.exports = {
  runInTransaction,
  createMongoTransactionWorkflows,
  DEFAULT_TX_RETRY_DELAYS_MS,
};
