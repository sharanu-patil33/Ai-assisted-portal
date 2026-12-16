const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const { loadEnvFile } = require("../src/config/env");
const {
  connectToMongo,
  sanitizeMongoUri,
} = require("../src/config/mongoConnection");
const { InfrastructureError } = require("../src/models/domainErrors");

test("Phase 3 Connection Guard: sanitizeMongoUri masks credentials cleanly", () => {
  assert.equal(
    sanitizeMongoUri("mongodb://alice:s3cr3t@127.0.0.1:27018/ai_personalized_learning?replicaSet=rs0"),
    "mongodb://***:***@127.0.0.1:27018/ai_personalized_learning?replicaSet=rs0"
  );
  assert.equal(sanitizeMongoUri(""), "<unset>");
});

test("Phase 3 Connection Guard: missing URI fails fast with InfrastructureError and no silent LocalStore fallback", async () => {
  await assert.rejects(
    () => connectToMongo({ uri: "" }),
    (err) => err instanceof InfrastructureError && err.statusCode === 503
  );
});

test("Phase 3 Connection Guard: unreachable port throws InfrastructureError without leaking URI password", async () => {
  await assert.rejects(
    () =>
      connectToMongo({
        uri: "mongodb://user:TopSecretPass@127.0.0.1:27099/ai_personalized_learning",
        serverSelectionTimeoutMS: 500,
      }),
    (err) =>
      err instanceof InfrastructureError &&
      err.statusCode === 503 &&
      !JSON.stringify(err).includes("TopSecretPass")
  );
});

test("Phase 3 Env Loader: loadEnvFile reads key-value pairs without overwriting explicit env vars", () => {
  const tmpFile = path.join(os.tmpdir(), `agy-env-${Date.now()}.env`);
  fs.writeFileSync(tmpFile, "FOO_TEST=from_file\nBAR_TEST=hello\n", "utf8");
  const env = { FOO_TEST: "already_set" };
  try {
    const loaded = loadEnvFile(tmpFile, env);
    assert.equal(loaded, true);
    assert.equal(env.FOO_TEST, "already_set");
    assert.equal(env.BAR_TEST, "hello");
  } finally {
    fs.unlinkSync(tmpFile);
  }
});
