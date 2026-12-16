// server/src/config/repositories/mongo/models/analyticsAndGovernanceModels.js
// Layer 4 Schemas (#12 activities, #13 mastery_records, #14 recommendations, #15 notifications, #16 feedback, #17 audit_logs)
// Approved non-TTL indexes: #25-#31, #33 from database-index-strategy.md
// Index #32 (audit_logs retention/TTL) depends on unresolved SG-16/ADR-017 and is intentionally deferred.

const mongoose = require("mongoose");
const { compileModel } = require("./modelHelper");

const { Schema } = mongoose;

const activitySchema = new Schema(
  {
    studentId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    courseId: {
      type: Schema.Types.ObjectId,
      ref: "Course",
      required: true,
    },
    topicId: {
      type: String,
      required: true,
      trim: true,
    },
    type: {
      type: String,
      required: true,
      enum: ["MATERIAL_READ", "AI_DOUBT", "AI_FOLLOW_UP", "QUIZ_ATTEMPT"],
    },
    materialId: {
      type: Schema.Types.ObjectId,
      ref: "Material",
      default: null,
    },
    attemptId: {
      type: Schema.Types.ObjectId,
      ref: "QuizAttempt",
      default: null,
    },
    interactionKind: {
      type: String,
      enum: ["INITIAL_DOUBT", "FOLLOW_UP"],
      trim: true,
    },
    mode: {
      type: String,
      trim: true,
    },
    difficulty: {
      type: String,
      trim: true,
    },
    correctCount: {
      type: Number,
      min: 0,
    },
    totalQuestions: {
      type: Number,
      min: 0,
    },
    scorePercent: {
      type: Number,
      min: 0,
      max: 100,
    },
    question: {
      type: String,
    },
    createdAt: {
      type: Date,
      required: true,
      default: Date.now,
      immutable: true,
    },
  },
  {
    collection: "activities",
    timestamps: false,
  }
);

// Indexes #25 & #26 (Zero TTL)
activitySchema.index(
  { courseId: 1, studentId: 1, topicId: 1, type: 1 },
  { name: "idx_activities_course_student_topic_type" }
);
activitySchema.index(
  { courseId: 1, type: 1, createdAt: -1 },
  { name: "idx_activities_course_type_created_desc" }
);

const masteryRecordSchema = new Schema(
  {
    courseId: {
      type: Schema.Types.ObjectId,
      ref: "Course",
      required: true,
    },
    studentId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    topicId: {
      type: String,
      required: true,
      trim: true,
    },
    masteryScore: {
      type: Number,
      required: true,
      min: 0,
      max: 100,
    },
    classification: {
      type: String,
      required: true,
      enum: ["strong", "moderate", "weak", "not_started"],
    },
    attemptsCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    doubtCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    materialReads: {
      type: Number,
      default: 0,
      min: 0,
    },
    completed: {
      type: Boolean,
      default: false,
    },
    formulaVersion: {
      type: String,
      required: true,
      trim: true,
    },
    factorBreakdown: {
      type: Schema.Types.Mixed,
      default: null,
    },
    lastActivityAt: {
      type: Date,
      default: null,
    },
    computedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
  },
  {
    collection: "mastery_records",
    timestamps: false,
  }
);

// Index #27 (Zero TTL)
masteryRecordSchema.index(
  { courseId: 1, studentId: 1, topicId: 1 },
  { unique: true, name: "idx_mastery_records_course_student_topic_unique" }
);

const recommendationSchema = new Schema(
  {
    courseId: {
      type: Schema.Types.ObjectId,
      ref: "Course",
      required: true,
    },
    studentId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    topicId: {
      type: String,
      required: true,
      trim: true,
    },
    severity: {
      type: String,
      required: true,
      enum: ["HIGH", "MEDIUM", "LOW"],
    },
    classification: {
      type: String,
    },
    masteryScore: {
      type: Number,
      min: 0,
      max: 100,
    },
    recommendedDifficulty: {
      type: String,
      enum: ["easy", "medium", "hard"],
    },
    prerequisiteWarning: {
      type: String,
      default: null,
    },
    message: {
      type: String,
      required: true,
    },
    materialId: {
      type: Schema.Types.ObjectId,
      ref: "Material",
      default: null,
    },
    recommendationType: {
      type: String,
      trim: true,
    },
    targetTopicId: {
      type: String,
      trim: true,
    },
    reason: {
      type: String,
    },
    priority: {
      type: Number,
    },
    evidenceSummary: {
      type: Schema.Types.Mixed,
      default: null,
    },
    unmetPrerequisiteIds: {
      type: [String],
      default: [],
    },
    actionTarget: {
      type: Schema.Types.Mixed,
      default: null,
    },
    generatedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
  },
  {
    collection: "recommendations",
    timestamps: false,
  }
);

// Index #28 (Zero TTL)
recommendationSchema.index(
  { courseId: 1, studentId: 1, severity: 1 },
  { name: "idx_recommendations_course_student_severity" }
);

const notificationSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    courseId: {
      type: Schema.Types.ObjectId,
      ref: "Course",
      required: true,
    },
    topicId: {
      type: String,
      trim: true,
    },
    type: {
      type: String,
      required: true,
      enum: ["REVISION_REMINDER", "CLASS_ALERT", "FEEDBACK_UPDATE"],
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    message: {
      type: String,
      required: true,
    },
    read: {
      type: Boolean,
      default: false,
    },
    // Omit default null so sparse unique index #30 skips notifications without dedupKey
    dedupKey: {
      type: String,
      trim: true,
    },
    actionTarget: {
      type: Schema.Types.Mixed,
      default: null,
    },
    cooldownUntil: {
      type: Date,
      default: null,
    },
    createdAt: {
      type: Date,
      required: true,
      default: Date.now,
      immutable: true,
    },
  },
  {
    collection: "notifications",
    timestamps: false,
  }
);

// Indexes #29 & #30
notificationSchema.index(
  { userId: 1, read: 1, createdAt: -1 },
  { name: "idx_notifications_user_read_created_desc" }
);
notificationSchema.index(
  { dedupKey: 1 },
  {
    unique: true,
    partialFilterExpression: { dedupKey: { $type: "string" } },
    name: "idx_notifications_dedupKey_unique",
  }
);

const feedbackSchema = new Schema(
  {
    courseId: {
      type: Schema.Types.ObjectId,
      ref: "Course",
      required: true,
    },
    targetType: {
      type: String,
      required: true,
      enum: ["AI_ANSWER", "QUIZ_QUESTION"],
    },
    targetId: {
      type: String,
      required: true,
      trim: true,
    },
    studentId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    rating: {
      type: String,
      required: true,
      enum: ["up", "down", "flag"],
    },
    reason: {
      type: String,
      default: "",
    },
    excerpt: {
      type: String,
      default: "",
    },
    status: {
      type: String,
      required: true,
      enum: ["PENDING", "ACKNOWLEDGED", "RESOLVED", "CORRECTED", "DISMISSED"],
      default: "PENDING",
    },
    teacherNote: {
      type: String,
      default: "",
    },
    reviewedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    createdAt: {
      type: Date,
      required: true,
      default: Date.now,
      immutable: true,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
  },
  {
    collection: "feedback",
    timestamps: false,
  }
);

// Index #31
feedbackSchema.index(
  { courseId: 1, status: 1, createdAt: -1 },
  { name: "idx_feedback_course_status_created_desc" }
);

const auditLogSchema = new Schema(
  {
    action: {
      type: String,
      required: true,
      trim: true,
    },
    actorId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    targetId: {
      type: String,
      default: null,
    },
    courseId: {
      type: Schema.Types.ObjectId,
      ref: "Course",
      default: null,
    },
    outcome: {
      type: String,
      enum: ["SUCCESS", "DENIED", "FAILED"],
    },
    details: {
      type: Schema.Types.Mixed,
      default: {},
    },
    createdAt: {
      type: Date,
      required: true,
      default: Date.now,
      immutable: true,
    },
  },
  {
    collection: "audit_logs",
    timestamps: false,
  }
);

// Index #33 (Index #32 conditional TTL / retention policy deferred pending SG-16/ADR-017 approval)
auditLogSchema.index(
  { action: 1, createdAt: -1 },
  { name: "idx_audit_logs_action_created_desc" }
);

const Activity = compileModel("Activity", activitySchema);
const MasteryRecord = compileModel("MasteryRecord", masteryRecordSchema);
const Recommendation = compileModel("Recommendation", recommendationSchema);
const Notification = compileModel("Notification", notificationSchema);
const Feedback = compileModel("Feedback", feedbackSchema);
const AuditLog = compileModel("AuditLog", auditLogSchema);

module.exports = {
  Activity,
  MasteryRecord,
  Recommendation,
  Notification,
  Feedback,
  AuditLog,
  activitySchema,
  masteryRecordSchema,
  recommendationSchema,
  notificationSchema,
  feedbackSchema,
  auditLogSchema,
};
