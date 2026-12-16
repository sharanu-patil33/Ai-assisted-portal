// server/src/app.js
// Layer 2: Express Application Composition Root (Security Headers, CORS Allowlist, Rate Limiters, Routes)

const express = require("express");
const cors = require("cors");

const { createAdapters } = require("./config/adapters");
const { createAuthMiddleware } = require("./middleware/authMiddleware");
const { errorHandler } = require("./middleware/errorHandler");
const { securityHeaders } = require("./middleware/securityHeaders");
const { createRateLimiter } = require("./middleware/rateLimiter");
const { AuthorizationError } = require("./models/domainErrors");
const {
  enqueueIngestionJob,
  processIngestionJob,
  recoverStaleJobs,
} = require("./workers/ingestionWorker");

const { createAuthRoutes } = require("./modules/auth/authRoutes");
const { createCourseRoutes } = require("./modules/courses/courseRoutes");
const { createMaterialRoutes } = require("./modules/materials/materialRoutes");
const { createAssistantRoutes } = require("./modules/ai-assistant/assistantRoutes");
const { createQuizRoutes } = require("./modules/quizzes/quizRoutes");
const { createAssessmentRoutes } = require("./modules/assessment/assessmentRoutes");
const { createAnalyticsRoutes } = require("./modules/analytics/analyticsRoutes");
const { createRecommendationRoutes } = require("./modules/recommendations/recommendationRoutes");
const { createFeedbackRoutes } = require("./modules/feedback/feedbackRoutes");
const { createNotificationRoutes } = require("./modules/notifications/notificationRoutes");

function parseAllowedOrigins(options = {}) {
  if (Array.isArray(options.corsOrigins)) {
    return new Set(options.corsOrigins);
  }
  const envOrigins = process.env.CORS_ORIGIN;
  if (typeof envOrigins === "string" && envOrigins.trim().length > 0) {
    return new Set(
      envOrigins
        .split(",")
        .map((o) => o.trim())
        .filter(Boolean)
    );
  }
  if (process.env.NODE_ENV === "production") {
    return new Set();
  }
  return new Set([
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
  ]);
}

function createApp(customStore = null, options = {}) {
  const app = express();
  app.disable("x-powered-by");

  const adapters = createAdapters(customStore || undefined, {
    driver: options.driver || (customStore ? "local" : undefined),
    env: options.env,
    allowDisconnectedMongo: Boolean(options.allowDisconnectedMongo),
    aiProvider: options.aiProvider,
    geminiConfig: options.geminiConfig,
    geminiClient: options.geminiClient,
    geminiClientFactory: options.geminiClientFactory,
  });
  adapters.jobQueueAdapter.registerHandlers({
    onEnqueue: (jobId) => enqueueIngestionJob(jobId, adapters),
    onProcessSync: (jobId) => processIngestionJob(jobId, adapters),
  });
  Promise.resolve(recoverStaleJobs(adapters)).catch((err) => {
    console.error("[Startup] recoverStaleJobs failed:", err && err.message ? err.message : err);
  });
  const authMiddleware = createAuthMiddleware(adapters);
  const allowedOrigins = parseAllowedOrigins(options);

  app.use(securityHeaders);
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        if (allowedOrigins.has(origin)) return callback(null, true);
        return callback(new AuthorizationError("Origin not permitted by CORS policy"));
      },
      credentials: false,
    })
  );
  app.use(express.json({ limit: "2mb" }));

  const authLimiter = createRateLimiter({
    windowMs: Number(options.authRateWindowMs) || 15 * 60 * 1000,
    maxRequests: Number(options.authRateLimitMax) || Number(process.env.AUTH_RATE_LIMIT_MAX) || 20,
    keyPrefix: "auth",
  });

  const aiAndQuizLimiter = createRateLimiter({
    windowMs: Number(options.aiRateWindowMs) || 15 * 60 * 1000,
    maxRequests: Number(options.aiRateLimitMax) || Number(process.env.AI_RATE_LIMIT_MAX) || 60,
    keyPrefix: "ai",
  });

  app.get("/api/health", (_req, res) => {
    res.json({
      status: "ok",
      architecture: "5-layer-modular",
      persistenceDriver: adapters.repos.driver || "local",
      aiProvider: adapters.aiProviderName || "deterministic",
      timestamp: new Date().toISOString(),
    });
  });

  app.use("/api/auth/login", authLimiter);
  app.use("/api/auth/register", authLimiter);
  app.use("/api/auth", createAuthRoutes(adapters, authMiddleware));
  app.use("/api/courses", createCourseRoutes(adapters, authMiddleware));
  app.use("/api/materials", createMaterialRoutes(adapters, authMiddleware, options));
  app.use("/api/ai-assistant", aiAndQuizLimiter, createAssistantRoutes(adapters, authMiddleware));
  app.use("/api/quizzes", aiAndQuizLimiter, createQuizRoutes(adapters, authMiddleware));
  app.use("/api/assessment", createAssessmentRoutes(adapters, authMiddleware));
  app.use("/api/analytics", createAnalyticsRoutes(adapters, authMiddleware));
  app.use("/api/recommendations", createRecommendationRoutes(adapters, authMiddleware));
  app.use("/api/feedback", createFeedbackRoutes(adapters, authMiddleware));
  app.use("/api/notifications", createNotificationRoutes(adapters, authMiddleware));

  app.use((_req, res) => {
    res.status(404).json({
      error: { code: "NOT_FOUND", message: "API endpoint not found", details: null },
    });
  });

  app.use(errorHandler);

  return { app, adapters };
}

module.exports = { createApp, parseAllowedOrigins };
