// server/src/server.js
// Server entry point with fail-fast AUTH_SECRET validation and Phase 3 MongoDB connection lifecycle

const { loadEnvFile } = require("./config/env");
const {
  connectToMongo,
  disconnectFromMongo,
  checkReplicaSetPrimary,
} = require("./config/mongoConnection");
const { validateAuthConfig } = require("./modules/auth/authService");
const { createApp } = require("./app");

async function startServer() {
  loadEnvFile();
  validateAuthConfig();

  const mongoUri = process.env.MONGODB_URI || process.env.MONGO_URI;
  const persistenceDriver = (process.env.PERSISTENCE_DRIVER || "local").toLowerCase();

  if (mongoUri || persistenceDriver === "mongo") {
    await connectToMongo({ uri: mongoUri });
    const rsStatus = await checkReplicaSetPrimary();
    console.log(
      `[MongoDB] ReplicaSet=${rsStatus.set} Primary=${rsStatus.primaryHost || "NONE"} Driver=${persistenceDriver}`
    );
  }

  const PORT = Number(process.env.PORT) || 5000;
  const { app } = createApp();
  const server = app.listen(PORT, () => {
    console.log(`AI-Personalized-Learning API running on http://localhost:${PORT}`);
  });

  let shuttingDown = false;
  async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[Server] Received ${signal}, shutting down gracefully...`);
    const forceTimer = setTimeout(() => {
      console.error("[Server] Shutdown drain timed out; forcing exit.");
      process.exit(1);
    }, 5000);
    if (typeof forceTimer.unref === "function") forceTimer.unref();

    server.close(async () => {
      clearTimeout(forceTimer);
      await disconnectFromMongo().catch((err) => {
        console.error("[MongoDB] Error during disconnect:", err.message);
      });
      process.exit(0);
    });
    if (typeof server.closeIdleConnections === "function") {
      server.closeIdleConnections();
    }
  }

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));

  return { server, app };
}

if (require.main === module) {
  startServer().catch((err) => {
    console.error("[Startup Error]", err.message);
    process.exit(1);
  });
}

module.exports = { startServer };
