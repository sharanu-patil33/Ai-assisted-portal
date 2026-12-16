// server/src/config/adapters.js
// Layer 4: Thin Composition Root wiring Local Repositories and Integration Adapters (ADR-003, ADR-004, ADR-009)

const { defaultStore } = require("./store");
const { createRepositories } = require("./repositories/repositoryFactory");
const { createIngestionAdapters } = require("./adapters/ingestionAdapters");
const { createMongoStorageAdapters } = require("./adapters/mongoIngestionAdapters");
const { createFileStorageAdapter } = require("./adapters/fileStorageAdapter");
const { createJobQueueAdapter } = require("./adapters/jobQueueAdapter");
const { splitTextIntoPages, tokenize } = require("./adapters/textUtils");

function createAdapters(store = defaultStore, options = {}) {
  const integrationAdapters = createIngestionAdapters(store);
  const resolvedDriver =
    options.driver !== undefined
      ? options.driver
      : store && store !== defaultStore
      ? "local"
      : undefined;
  const repos = createRepositories({
    driver: resolvedDriver,
    store,
    env: options.env,
    allowDisconnectedMongo: Boolean(options.allowDisconnectedMongo),
    txOptions: options.txOptions,
  });
  const mongoAdapters =
    repos.driver === "mongo" ? createMongoStorageAdapters(repos) : {};
  const fileStorageAdapter = createFileStorageAdapter(options.fileStorage);
  const jobQueueAdapter = createJobQueueAdapter();

  return {
    ...integrationAdapters,
    ...mongoAdapters,
    fileStorageAdapter,
    jobQueueAdapter,
    repos,
  };
}

module.exports = {
  createAdapters,
  splitTextIntoPages,
  tokenize,
};
