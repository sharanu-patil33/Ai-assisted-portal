// server/src/config/adapters/geminiProvider.js
// Layer 4: Official @google/genai Provider Wrapper with Timeout, Transient Retries,
// Error Classification & Secret-Safe Observability Logging.

const { GoogleGenAI } = require("@google/genai");
const { getGeminiConfig } = require("./geminiConfig");
const {
  InfrastructureError,
  ValidationError,
} = require("../../models/domainErrors");

const DEFAULT_RETRY_DELAYS_MS = [400, 1200];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function classifyGeminiError(err) {
  if (!err) {
    return {
      retryable: false,
      error: new InfrastructureError("Unexpected Gemini service failure", { category: "UNKNOWN" }, 503),
      category: "UNKNOWN",
    };
  }
  if (err instanceof InfrastructureError || err instanceof ValidationError) {
    return {
      retryable: false,
      error: err,
      category: (err.details && err.details.category) || err.code || "DOMAIN",
    };
  }

  const status = Number(err.status || err.statusCode || 0);
  const msg = String(err.message || "");

  // 1. Timeout -> 504 InfrastructureError (no retry on interactive user calls)
  if (err.name === "AbortError" || /timed out|timeout|ABORTED/i.test(msg)) {
    return {
      retryable: false,
      reasonCode: "TIMEOUT",
      error: new InfrastructureError(
        "The AI request took too long. Please try again.",
        { category: "TIMEOUT" },
        504,
        "AI_TIMEOUT"
      ),
    };
  }

  // 2. Invalid/Revoked API key -> 0 retries, never leak key
  if (
    status === 401 ||
    status === 403 ||
    /API_KEY_INVALID|API key not valid|invalid api key|permission denied/i.test(msg)
  ) {
    return {
      retryable: false,
      category: "AUTH_INVALID",
      error: new InfrastructureError(
        "AI service is temporarily unavailable. Please try again later.",
        { category: "AUTH_INVALID" },
        503,
        "AI_SERVICE_UNAVAILABLE"
      ),
    };
  }

  // 3. Quota exhaustion -> 0 retries
  if (/quota exceeded|billing|RESOURCE_EXHAUSTED/i.test(msg) && !/rate limit/i.test(msg)) {
    return {
      retryable: false,
      category: "QUOTA_EXCEEDED",
      error: new InfrastructureError(
        "AI service is temporarily unavailable. Please try again later.",
        { category: "QUOTA_EXCEEDED" },
        503,
        "AI_SERVICE_UNAVAILABLE"
      ),
    };
  }

  // 4. Rate limit (429 transient) -> retryable
  if (status === 429 || /rate limit|too many requests/i.test(msg)) {
    return {
      retryable: true,
      category: "RATE_LIMIT",
      error: new InfrastructureError(
        "AI service is busy right now. Please wait a moment and try again.",
        { category: "RATE_LIMIT" },
        503,
        "AI_SERVICE_UNAVAILABLE"
      ),
    };
  }

  // 5. Upstream 5xx or transient network error -> retryable
  if (
    status >= 500 ||
    err.code === "ECONNRESET" ||
    err.code === "ENOTFOUND" ||
    err.code === "ECONNREFUSED" ||
    err.code === "ETIMEDOUT" ||
    /fetch failed|network|socket hang up|temporarily unavailable|UNAVAILABLE/i.test(msg)
  ) {
    return {
      retryable: true,
      category: "UPSTREAM_TRANSIENT",
      error: new InfrastructureError(
        "AI service is temporarily unavailable. Please try again later.",
        { category: "UPSTREAM_TRANSIENT" },
        503,
        "AI_SERVICE_UNAVAILABLE"
      ),
    };
  }

  // 6. Model not found (404) -> 0 retries
  if (status === 404 || /NOT_FOUND/i.test(msg)) {
    return {
      retryable: false,
      category: "MODEL_NOT_FOUND",
      error: new InfrastructureError(
        "AI service is temporarily unavailable. Please try again later.",
        { category: "MODEL_NOT_FOUND" },
        503,
        "AI_SERVICE_UNAVAILABLE"
      ),
    };
  }

  // 7. Malformed client request -> 400 ValidationError (0 retries)
  if (status === 400 || /INVALID_ARGUMENT/i.test(msg)) {
    return {
      retryable: false,
      category: "INVALID_REQUEST",
      error: new ValidationError("Unable to process this AI request. Please rephrase and try again."),
    };
  }

  return {
    retryable: false,
    category: "PROVIDER_ERROR",
    error: new InfrastructureError(
      "AI service is temporarily unavailable. Please try again later.",
      { category: "PROVIDER_ERROR" },
      503,
      "AI_SERVICE_UNAVAILABLE"
    ),
  };
}

function logTelemetry(logger, payload) {
  if (!logger || typeof logger.info !== "function") return;
  // Never log secrets, API keys, raw headers, or full user prompts
  logger.info(`[Gemini] ${JSON.stringify(payload)}`);
}

function stripJsonCodeFences(rawText) {
  const trimmed = String(rawText || "").trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1].trim() : trimmed;
}

function parseJsonResponse(rawText) {
  const cleaned = stripJsonCodeFences(rawText);
  if (!cleaned) {
    throw new InfrastructureError(
      "AI service is temporarily unavailable. Please try again later.",
      { category: "MALFORMED_OUTPUT" },
      503,
      "AI_SERVICE_UNAVAILABLE"
    );
  }
  try {
    return JSON.parse(cleaned);
  } catch (_err) {
    throw new InfrastructureError(
      "AI service is temporarily unavailable. Please try again later.",
      { category: "MALFORMED_JSON" },
      503,
      "AI_SERVICE_UNAVAILABLE"
    );
  }
}

function createGeminiProvider(options = {}, env = process.env) {
  const cfg = getGeminiConfig(options, options.env || env);
  const retryDelaysMs = Array.isArray(options.retryDelaysMs)
    ? options.retryDelaysMs
    : DEFAULT_RETRY_DELAYS_MS;
  const logger =
    options.logger !== undefined
      ? options.logger
      : { info: (msg) => console.log(msg), error: (msg) => console.error(msg) };

  let cachedClient = options.client || null;

  function getClient() {
    if (!cfg.hasApiKey && !options.client) {
      throw new InfrastructureError(
        "AI service is temporarily unavailable. Please try again later.",
        { category: "MISSING_KEY" },
        503,
        "AI_SERVICE_UNAVAILABLE"
      );
    }
    if (!cachedClient) {
      if (typeof options.clientFactory === "function") {
        cachedClient = options.clientFactory({ apiKey: cfg.apiKey });
      } else {
        cachedClient = new GoogleGenAI({ apiKey: cfg.apiKey });
      }
    }
    return cachedClient;
  }

  async function callWithTimeout(client, reqPayload, timeoutMs) {
    let timer = null;
    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => {
        const err = new Error(`Gemini request timed out after ${timeoutMs}ms`);
        err.name = "AbortError";
        reject(err);
      }, timeoutMs);
      if (typeof timer.unref === "function") timer.unref();
    });

    try {
      return await Promise.race([
        client.models.generateContent(reqPayload),
        timeoutPromise,
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function generateJson({
    systemInstruction,
    contents,
    responseSchema = undefined,
    temperature = 0.2,
    operation = "generateJson",
  }) {
    if (!contents || (typeof contents === "string" && !contents.trim())) {
      throw new ValidationError("Gemini request prompt cannot be empty");
    }

    const client = getClient();
    const startMs = Date.now();
    let attempt = 0;

    while (true) {
      try {
        const response = await callWithTimeout(
          client,
          {
            model: cfg.model,
            contents,
            config: {
              systemInstruction,
              temperature,
              responseMimeType: "application/json",
              ...(responseSchema ? { responseSchema } : {}),
            },
          },
          cfg.timeoutMs
        );

        const rawText =
          typeof response?.text === "string"
            ? response.text
            : response?.candidates?.[0]?.content?.parts?.[0]?.text || "";
        const parsed = parseJsonResponse(rawText);

        logTelemetry(logger, {
          provider: "gemini",
          model: cfg.model,
          operation,
          status: "SUCCESS",
          attempts: attempt + 1,
          durationMs: Date.now() - startMs,
        });

        return parsed;
      } catch (err) {
        const classified = classifyGeminiError(err);
        if (classified.retryable && attempt < cfg.maxRetries) {
          const delayMs =
            retryDelaysMs[Math.min(attempt, retryDelaysMs.length - 1)] || 400;
          attempt += 1;
          await sleep(delayMs);
          continue;
        }

        logTelemetry(logger, {
          provider: "gemini",
          model: cfg.model,
          operation,
          status: "FAILED",
          category: classified.category,
          attempts: attempt + 1,
          durationMs: Date.now() - startMs,
        });

        throw classified.error;
      }
    }
  }

  async function verifyConnection() {
    const client = getClient();
    const startMs = Date.now();
    try {
      const pager = await client.models.list();
      const models = [];
      for await (const m of pager) {
        if (m && m.name && m.name.includes("gemini")) {
          models.push(m.name);
        }
        if (models.length >= 10) break;
      }
      return {
        connected: true,
        configuredModel: cfg.model,
        availableModels: models,
        durationMs: Date.now() - startMs,
      };
    } catch (err) {
      throw classifyGeminiError(err).error;
    }
  }

  return {
    config: {
      model: cfg.model,
      timeoutMs: cfg.timeoutMs,
      maxRetries: cfg.maxRetries,
      hasApiKey: cfg.hasApiKey,
    },
    generateJson,
    verifyConnection,
  };
}

module.exports = {
  createGeminiProvider,
  classifyGeminiError,
  parseJsonResponse,
};
