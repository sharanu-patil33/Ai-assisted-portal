// server/src/config/adapters/jobQueueAdapter.js
// Layer 4: Asynchronous Job Queue Dispatch Seam decoupling Layer 2/3 from Worker implementation (ADR-001, ADR-002)

function createJobQueueAdapter({ onEnqueue, onProcessSync } = {}) {
  let enqueueHandler = onEnqueue || null;
  let syncHandler = onProcessSync || null;

  return {
    registerHandlers({ onEnqueue: nextEnqueue, onProcessSync: nextSync }) {
      if (nextEnqueue) enqueueHandler = nextEnqueue;
      if (nextSync) syncHandler = nextSync;
    },
    enqueue(jobId) {
      if (typeof enqueueHandler === "function") {
        enqueueHandler(jobId);
      }
    },
    async processSync(jobId) {
      if (typeof syncHandler === "function") {
        return syncHandler(jobId);
      }
      return null;
    },
  };
}

module.exports = { createJobQueueAdapter };
