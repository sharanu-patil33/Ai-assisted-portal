// server/src/config/repositories/repositoryFactory.js
// Layer 4: Persistence Driver Abstraction & Repository Factory (ADR-004, ADR-007)
// Preserves PERSISTENCE_DRIVER=local as default and never silently falls back to LocalStore on Mongo failure.

const mongoose = require("mongoose");
const { defaultStore } = require("../store");
const { createLocalRepositories } = require("./localRepositories");
const { createMongoRepositories } = require("./mongo");
const { ValidationError, InfrastructureError } = require("../../models/domainErrors");

const SUPPORTED_DRIVERS = new Set(["local", "mongo"]);

function resolvePersistenceDriver({ driver, env = process.env } = {}) {
  const raw =
    driver !== undefined && driver !== null && String(driver).trim() !== ""
      ? driver
      : env && env.PERSISTENCE_DRIVER
      ? env.PERSISTENCE_DRIVER
      : "local";

  const normalized = String(raw).trim().toLowerCase();
  if (!SUPPORTED_DRIVERS.has(normalized)) {
    throw new ValidationError(
      `Unsupported persistence driver "${raw}". Allowed values: local, mongo`
    );
  }
  return normalized;
}

function createRepositories({
  driver,
  store = defaultStore,
  env = process.env,
  allowDisconnectedMongo = false,
  txOptions = {},
} = {}) {
  const resolvedDriver = resolvePersistenceDriver({ driver, env });

  if (resolvedDriver === "local") {
    const localRepos = createLocalRepositories(store);
    return {
      driver: "local",
      ...localRepos,
    };
  }

  if (!allowDisconnectedMongo && mongoose.connection.readyState !== 1) {
    throw new InfrastructureError(
      "MongoDB driver selected (PERSISTENCE_DRIVER=mongo), but MongoDB is not connected (refusing silent fallback to LocalStore)",
      null,
      503
    );
  }

  return createMongoRepositories(txOptions);
}

module.exports = {
  SUPPORTED_DRIVERS,
  resolvePersistenceDriver,
  createRepositories,
};
