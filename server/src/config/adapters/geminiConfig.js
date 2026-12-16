// server/src/config/adapters/geminiConfig.js
// Layer 4: Centralized Gemini API & Model Configuration (Never exposes secrets)

const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
const DEFAULT_GEMINI_TIMEOUT_MS = 12000;
const DEFAULT_GEMINI_MAX_RETRIES = 2;

function resolveAiProvider({ aiProvider, env = process.env } = {}) {
  const isTestRuntime = Boolean(
    env && (env.NODE_ENV === "test" || env.NODE_TEST_CONTEXT)
  );
  const directOverride =
    aiProvider !== undefined && aiProvider !== null && String(aiProvider).trim() !== ""
      ? String(aiProvider).trim().toLowerCase()
      : null;

  if (directOverride) return directOverride;

  if (isTestRuntime && String(env && env.ALLOW_LIVE_AI_IN_TESTS).toLowerCase() !== "true") {
    return "deterministic";
  }

  const envExplicit =
    env && env.AI_PROVIDER && String(env.AI_PROVIDER).trim() !== ""
      ? String(env.AI_PROVIDER).trim().toLowerCase()
      : null;

  if (envExplicit) return envExplicit;

  if (env && env.GEMINI_API_KEY && String(env.GEMINI_API_KEY).trim()) {
    return "gemini";
  }
  return "deterministic";
}

function getGeminiConfig(overrides = {}, env = process.env) {
  const apiKey =
    overrides.apiKey !== undefined
      ? overrides.apiKey
      : env && env.GEMINI_API_KEY
      ? String(env.GEMINI_API_KEY).trim()
      : "";

  const model =
    overrides.model ||
    (env && env.GEMINI_MODEL && String(env.GEMINI_MODEL).trim()) ||
    DEFAULT_GEMINI_MODEL;

  const rawTimeout = Number(
    overrides.timeoutMs ?? (env && (env.GEMINI_TIMEOUT_MS || env.LLM_TIMEOUT_MS))
  );
  const minAllowedTimeout = overrides.timeoutMs !== undefined ? 10 : 500;
  const timeoutMs =
    Number.isFinite(rawTimeout) && rawTimeout >= minAllowedTimeout
      ? Math.min(rawTimeout, 60000)
      : DEFAULT_GEMINI_TIMEOUT_MS;

  const rawRetries = Number(
    overrides.maxRetries ?? (env && env.GEMINI_MAX_RETRIES)
  );
  const maxRetries =
    Number.isFinite(rawRetries) && rawRetries >= 0
      ? Math.min(Math.floor(rawRetries), 2)
      : DEFAULT_GEMINI_MAX_RETRIES;

  return {
    apiKey,
    model,
    timeoutMs,
    maxRetries,
    hasApiKey: Boolean(apiKey && apiKey.length >= 10),
  };
}

module.exports = {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GEMINI_TIMEOUT_MS,
  DEFAULT_GEMINI_MAX_RETRIES,
  resolveAiProvider,
  getGeminiConfig,
};
