// server/src/config/repositories/mongo/analyticsAndGovernanceRepositories.js
// Layer 4 Compatibility Re-Export Facade for Analytics & Governance MongoDB Repositories

const {
  ActivityRepository,
  MasteryRecordRepository,
  RecommendationRepository,
} = require("./analyticsRepositories");
const {
  NotificationRepository,
  FeedbackRepository,
  AuditLogRepository,
} = require("./governanceRepositories");

module.exports = {
  ActivityRepository,
  MasteryRecordRepository,
  RecommendationRepository,
  NotificationRepository,
  FeedbackRepository,
  AuditLogRepository,
};
