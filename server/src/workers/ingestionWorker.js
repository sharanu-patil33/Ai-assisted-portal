// server/src/workers/ingestionWorker.js
// Background Worker Entry Point (ADR-001, ADR-002, SG-17): Calls Layer 3 ingestionOrchestrator ONLY!

const ingestionOrchestrator = require("../modules/ingestion/ingestionOrchestrator");
const notificationService = require("../modules/notifications/notificationService");

async function processIngestionJob(jobId, adapters, options = {}) {
  try {
    const result = await ingestionOrchestrator.processJob(jobId, adapters, options);
    if (result && result.retryScheduled && !options.disableAutoRetryTimer) {
      const delay = Math.max(0, Number(result.retryDelayMs) || 1000);
      const timer = setTimeout(() => {
        processIngestionJob(jobId, adapters, options).catch(async (err) => {
          console.error(`[IngestionWorker] Backoff retry crashed for job ${jobId}:`, err);
          await ingestionOrchestrator.markJobUnexpectedFailure(jobId, err, adapters);
        });
      }, delay);
      if (typeof timer.unref === "function") timer.unref();
    }
    return result;
  } catch (err) {
    console.error(`[IngestionWorker] Unhandled failure on job ${jobId}:`, err);
    await ingestionOrchestrator.markJobUnexpectedFailure(jobId, err, adapters);
    throw err;
  }
}

function enqueueIngestionJob(jobId, adapters, options = {}) {
  const timer = setTimeout(() => {
    processIngestionJob(jobId, adapters, options).catch((err) => {
      console.error(`[IngestionWorker] Async ingestion failed for job ${jobId}:`, err);
    });
  }, 50);
  if (typeof timer.unref === "function") timer.unref();
}

function recoverStaleJobs(adapters, staleTimeoutMs = 120000) {
  return ingestionOrchestrator.recoverStaleProcessingJobs(adapters, staleTimeoutMs);
}

async function runReminderSweep(adapters, options = {}) {
  try {
    return await notificationService.runRevisionReminderSweep(adapters, options);
  } catch (err) {
    console.error("[Worker] Revision reminder sweep failed:", err);
    throw err;
  }
}

module.exports = {
  processIngestionJob,
  enqueueIngestionJob,
  recoverStaleJobs,
  runReminderSweep,
};
