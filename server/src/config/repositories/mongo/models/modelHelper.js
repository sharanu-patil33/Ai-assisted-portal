// server/src/config/repositories/mongo/models/modelHelper.js
// Layer 4: Shared Mongoose model compilation guard and index synchronization helper

const mongoose = require("mongoose");

/**
 * Safely returns an already-compiled Mongoose model or compiles it once,
 * preventing OverwriteModelError across watch reloads and test suites.
 */
function compileModel(modelName, schema) {
  if (mongoose.models[modelName]) {
    return mongoose.models[modelName];
  }
  return mongoose.model(modelName, schema);
}

/**
 * Shared JSON/Object transform stripping sensitive or internal fields cleanly.
 */
function stripFieldsTransform(_doc, ret, fieldsToRemove = []) {
  for (const field of fieldsToRemove) {
    delete ret[field];
  }
  return ret;
}

module.exports = {
  compileModel,
  stripFieldsTransform,
};
