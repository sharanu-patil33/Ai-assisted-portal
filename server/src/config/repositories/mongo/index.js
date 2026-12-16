// server/src/config/repositories/mongo/index.js
// Layer 4: Unified Composition Root for all 17 MongoDB Repositories & Transaction Manager

const {
  UserRepository,
  CourseRepository,
  EnrolmentRepository,
} = require("./authAndCourseRepositories");
const {
  MaterialRepository,
  MaterialVersionRepository,
  MaterialChunkRepository,
  IngestionJobRepository,
} = require("./materialAndIngestionRepositories");
const {
  ConversationRepository,
  MessageRepository,
} = require("./assistantRepositories");
const {
  QuestionRepository,
  QuizAttemptRepository,
} = require("./quizAndAssessmentRepositories");
const {
  ActivityRepository,
  MasteryRecordRepository,
  RecommendationRepository,
  NotificationRepository,
  FeedbackRepository,
  AuditLogRepository,
} = require("./analyticsAndGovernanceRepositories");
const {
  runInTransaction,
  createMongoTransactionWorkflows,
} = require("./mongoTransactions");
const { mapMongoError } = require("./mongoErrors");

function createMongoRepositories(txOptions = {}) {
  const repos = {
    driver: "mongo",
    users: new UserRepository(),
    courses: new CourseRepository(),
    enrolments: new EnrolmentRepository(),
    materials: new MaterialRepository(),
    materialVersions: new MaterialVersionRepository(),
    chunks: new MaterialChunkRepository(),
    jobs: new IngestionJobRepository(),
    conversations: new ConversationRepository(),
    messages: new MessageRepository(),
    questions: new QuestionRepository(),
    attempts: new QuizAttemptRepository(),
    activities: new ActivityRepository(),
    masteryRecords: new MasteryRecordRepository(),
    recommendations: new RecommendationRepository(),
    notifications: new NotificationRepository(),
    feedback: new FeedbackRepository(),
    auditLogs: new AuditLogRepository(),
  };

  repos.transactions = createMongoTransactionWorkflows(repos, txOptions);
  return repos;
}

module.exports = {
  createMongoRepositories,
  runInTransaction,
  createMongoTransactionWorkflows,
  mapMongoError,
  // 17 named Repository Classes
  UserRepository,
  CourseRepository,
  EnrolmentRepository,
  MaterialRepository,
  MaterialVersionRepository,
  MaterialChunkRepository,
  IngestionJobRepository,
  ConversationRepository,
  MessageRepository,
  QuestionRepository,
  QuizAttemptRepository,
  ActivityRepository,
  MasteryRecordRepository,
  RecommendationRepository,
  NotificationRepository,
  FeedbackRepository,
  AuditLogRepository,
};
