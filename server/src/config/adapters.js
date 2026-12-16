// server/src/config/adapters.js
// Layer 4: Thin Composition Root wiring Local Repositories and Integration Adapters (ADR-003, ADR-004, ADR-009)

const { defaultStore } = require("./store");
const { createRepositories } = require("./repositories/repositoryFactory");
const { createIngestionAdapters } = require("./adapters/ingestionAdapters");
const { createMongoStorageAdapters } = require("./adapters/mongoIngestionAdapters");
const { createFileStorageAdapter } = require("./adapters/fileStorageAdapter");
const { createJobQueueAdapter } = require("./adapters/jobQueueAdapter");
const { resolveAiProvider } = require("./adapters/geminiConfig");
const { createGeminiProvider } = require("./adapters/geminiProvider");
const { createGeminiLlmAdapter } = require("./adapters/geminiLlmAdapter");
const { splitTextIntoPages, tokenize } = require("./adapters/textUtils");
const { ValidationError } = require("../models/domainErrors");

const SUPPORTED_AI_PROVIDERS = new Set(["gemini", "deterministic"]);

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

  const aiProviderName = resolveAiProvider({
    aiProvider: options.aiProvider,
    env: options.env || process.env,
  });
  if (!SUPPORTED_AI_PROVIDERS.has(aiProviderName)) {
    throw new ValidationError(
      `Unsupported AI_PROVIDER "${aiProviderName}". Allowed values: gemini, deterministic`
    );
  }

  let llmAdapter = integrationAdapters.llmAdapter;
  let geminiProvider = null;
  if (aiProviderName === "gemini") {
    geminiProvider = createGeminiProvider(
      {
        ...(options.geminiConfig || {}),
        client: options.geminiClient,
        clientFactory: options.geminiClientFactory,
        env: options.env || process.env,
      },
      options.env || process.env
    );
    llmAdapter = createGeminiLlmAdapter(geminiProvider);
  }

  return {
    ...integrationAdapters,
    ...mongoAdapters,
    llmAdapter,
    geminiProvider,
    aiProviderName,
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
