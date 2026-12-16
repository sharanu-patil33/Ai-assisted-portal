// server/src/config/mongoConnection.js
// Layer 4: Mongoose Connection Lifecycle Manager (ADR-007, ADR-008)
// Never logs connection credentials and never falls back silently to LocalStore on DB failure.

const mongoose = require("mongoose");
const { InfrastructureError } = require("../models/domainErrors");

const READY_STATES = {
  0: "disconnected",
  1: "connected",
  2: "connecting",
  3: "disconnecting",
};

let listenersAttached = false;

function sanitizeMongoUri(uri) {
  if (!uri || typeof uri !== "string") return "<unset>";
  return uri.replace(/\/\/([^@/]+)@/, "//***:***@");
}

function attachLifecycleListeners() {
  if (listenersAttached) return;
  listenersAttached = true;

  mongoose.connection.on("connected", () => {
    const host = mongoose.connection.host || "unknown";
    const port = mongoose.connection.port || "";
    const name = mongoose.connection.name || "";
    console.log(`[MongoDB] Connected (${host}${port ? `:${port}` : ""}/${name})`);
  });

  mongoose.connection.on("disconnected", () => {
    console.log("[MongoDB] Disconnected");
  });

  mongoose.connection.on("error", (err) => {
    console.error("[MongoDB] Connection error:", err && err.message ? err.message : "unknown error");
  });
}

async function connectToMongo({
  uri = process.env.MONGODB_URI || process.env.MONGO_URI,
  dbName = process.env.MONGO_DB_NAME || undefined,
  serverSelectionTimeoutMS = 5000,
} = {}) {
  if (!uri || typeof uri !== "string" || !uri.trim()) {
    throw new InfrastructureError(
      "MONGODB_URI is required to connect to MongoDB (refusing silent fallback to LocalStore)",
      null,
      503
    );
  }

  attachLifecycleListeners();

  try {
    await mongoose.connect(uri.trim(), {
      dbName,
      serverSelectionTimeoutMS,
    });
    return mongoose.connection;
  } catch (err) {
    const safeTarget = sanitizeMongoUri(uri.trim());
    const reason = err && err.message ? err.message : "MongoDB connection failed";
    console.error(`[MongoDB] Failed connecting to ${safeTarget}: ${reason}`);
    throw new InfrastructureError(
      "Unable to establish MongoDB connection",
      { target: safeTarget },
      503
    );
  }
}

async function disconnectFromMongo() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

function getMongoStatus() {
  const readyState = mongoose.connection.readyState;
  return {
    readyState,
    stateName: READY_STATES[readyState] || "unknown",
    host: mongoose.connection.host || null,
    port: mongoose.connection.port || null,
    dbName: mongoose.connection.name || null,
  };
}

async function checkReplicaSetPrimary() {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    throw new InfrastructureError("MongoDB connection is not active", null, 503);
  }
  const status = await mongoose.connection.db.admin().command({ replSetGetStatus: 1 });
  const primary = Array.isArray(status.members)
    ? status.members.find((m) => m.stateStr === "PRIMARY")
    : null;
  return {
    set: status.set || null,
    ok: status.ok === 1,
    hasPrimary: Boolean(primary),
    primaryHost: primary ? primary.name : null,
  };
}

module.exports = {
  connectToMongo,
  disconnectFromMongo,
  getMongoStatus,
  checkReplicaSetPrimary,
  sanitizeMongoUri,
};
