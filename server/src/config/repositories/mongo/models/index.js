// server/src/config/repositories/mongo/models/index.js
// Layer 4: Registry of all 17 MongoDB Collection Models & Idempotent Approved Non-TTL Index Synchronization

const { User, Course, Enrolment } = require("./authAndCourseModels");
const {
  Material,
  MaterialVersion,
  MaterialChunk,
  IngestionJob,
} = require("./materialAndIngestionModels");
const { Conversation, Message } = require("./assistantModels");
const { Question, QuizAttempt } = require("./quizAndAssessmentModels");
const {
  Activity,
  MasteryRecord,
  Recommendation,
  Notification,
  Feedback,
  AuditLog,
} = require("./analyticsAndGovernanceModels");

const ALL_MODELS = [
  User,
  Course,
  Enrolment,
  Material,
  MaterialVersion,
  MaterialChunk,
  IngestionJob,
  Conversation,
  Message,
  Question,
  QuizAttempt,
  Activity,
  MasteryRecord,
  Recommendation,
  Notification,
  Feedback,
  AuditLog,
];

const APPROVED_NON_TTL_INDEX_COUNT = 31;
const DEFERRED_CONDITIONAL_INDEX_IDS = ["#20 (messages createdAt TTL)", "#32 (audit_logs createdAt TTL)"];

/**
 * Idempotently ensures all approved non-TTL indexes exist on MongoDB collections.
 * Does NOT drop or create any conditional TTL indexes.
 */
async function ensureApprovedIndexes() {
  for (const Model of ALL_MODELS) {
    await Model.createIndexes();
  }
  return ALL_MODELS.map((m) => m.collection.name);
}

module.exports = {
  User,
  Course,
  Enrolment,
  Material,
  MaterialVersion,
  MaterialChunk,
  IngestionJob,
  Conversation,
  Message,
  Question,
  QuizAttempt,
  Activity,
  MasteryRecord,
  Recommendation,
  Notification,
  Feedback,
  AuditLog,
  ALL_MODELS,
  APPROVED_NON_TTL_INDEX_COUNT,
  DEFERRED_CONDITIONAL_INDEX_IDS,
  ensureApprovedIndexes,
};
