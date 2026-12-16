// server/src/config/repositories/mongo/models/quizAndAssessmentModels.js
// Layer 4 Schemas (#10 questions, #11 quiz_attempts [embeds answers[]])
// Approved non-TTL indexes: #21-#24 from database-index-strategy.md

const mongoose = require("mongoose");
const { compileModel } = require("./modelHelper");

const { Schema } = mongoose;

const DIFFICULTIES = ["easy", "medium", "hard"];

const questionSchema = new Schema(
  {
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
    prompt: {
      type: String,
      required: true,
      trim: true,
    },
    options: {
      type: [String],
      required: true,
      validate: {
        validator: (opts) => Array.isArray(opts) && opts.length === 4,
        message: "Question must have exactly 4 options",
      },
    },
    correctIndex: {
      type: Number,
      required: true,
      min: 0,
      max: 3,
      validate: {
        validator: Number.isInteger,
        message: "correctIndex must be an integer between 0 and 3",
      },
    },
    explanation: {
      type: String,
      required: true,
    },
    difficulty: {
      type: String,
      required: true,
      enum: DIFFICULTIES,
    },
    status: {
      type: String,
      required: true,
      enum: ["PENDING_REVIEW", "APPROVED", "REJECTED"],
      default: "PENDING_REVIEW",
    },
    sourceFile: {
      type: String,
      required: true,
      trim: true,
    },
    sourcePage: {
      type: Number,
      required: true,
      min: 1,
    },
    materialId: {
      type: Schema.Types.ObjectId,
      ref: "Material",
    },
    materialVersion: {
      type: Number,
      min: 1,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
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
    collection: "questions",
    timestamps: false,
  }
);

// Index #21
questionSchema.index(
  { courseId: 1, status: 1, topicId: 1, difficulty: 1 },
  { name: "idx_questions_course_status_topic_diff" }
);

const isCompleteAnswerSnapshot = function () {
  return this.snapshotStatus !== "legacy_incomplete";
};

const attemptAnswerSubSchema = new Schema(
  {
    questionId: { type: Schema.Types.ObjectId, ref: "Question", required: true },
    snapshotStatus: {
      type: String,
      required: true,
      enum: ["complete", "legacy_incomplete"],
      default: "complete",
    },
    topicId: { type: String, required: isCompleteAnswerSnapshot, default: null },
    prompt: { type: String, required: isCompleteAnswerSnapshot, default: null },
    options: {
      type: [String],
      required: isCompleteAnswerSnapshot,
      default: undefined,
      validate: {
        validator: function (opts) {
          if (!isCompleteAnswerSnapshot.call(this)) {
            return opts === undefined || opts === null || (Array.isArray(opts) && opts.length === 0);
          }
          return Array.isArray(opts) && opts.length === 4;
        },
        message: "Complete quiz answer snapshots must have all 4 options",
      },
    },
    selectedIndex: { type: Number, required: true },
    correctIndex: { type: Number, required: true, min: 0, max: 3 },
    isCorrect: { type: Boolean, required: true },
    explanation: { type: String, required: isCompleteAnswerSnapshot, default: null },
    sourceFile: { type: String, required: isCompleteAnswerSnapshot, default: null },
    sourcePage: {
      type: Number,
      required: isCompleteAnswerSnapshot,
      default: null,
      validate: {
        validator: function (val) {
          if (!isCompleteAnswerSnapshot.call(this)) {
            return val === null || val === undefined;
          }
          return typeof val === "number" && Number.isFinite(val) && val >= 1;
        },
        message: "sourcePage must be >= 1 for complete quiz answer snapshots",
      },
    },
    materialVersion: { type: Number, min: 1, default: null },
  },
  { _id: false }
);

const quizAttemptSchema = new Schema(
  {
    // Omit default null so sparse unique index #22 permits multiple attempts without clientAttemptId
    clientAttemptId: {
      type: String,
      trim: true,
    },
    courseId: {
      type: Schema.Types.ObjectId,
      ref: "Course",
      required: true,
    },
    topicId: {
      type: String,
      default: null,
    },
    studentId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    difficulty: {
      type: String,
      required: true,
      enum: DIFFICULTIES,
    },
    totalQuestions: {
      type: Number,
      required: true,
      min: 1,
    },
    correctCount: {
      type: Number,
      required: true,
      min: 0,
    },
    scorePercent: {
      type: Number,
      required: true,
      min: 0,
      max: 100,
    },
    timeTakenSec: {
      type: Number,
      min: 0,
      default: 0,
    },
    answers: {
      type: [attemptAnswerSubSchema],
      default: [],
    },
    submittedAt: {
      type: Date,
      required: true,
      default: Date.now,
      immutable: true,
    },
  },
  {
    collection: "quiz_attempts",
    timestamps: false,
  }
);

// Indexes #22, #23, #24 (Zero TTL: long-term academic analytics preserved)
// Uses partialFilterExpression so multiple attempts by the same student without clientAttemptId are permitted,
// while any string clientAttemptId enforces uniqueness per (studentId, courseId).
quizAttemptSchema.index(
  { studentId: 1, courseId: 1, clientAttemptId: 1 },
  {
    unique: true,
    partialFilterExpression: { clientAttemptId: { $type: "string" } },
    name: "idx_quiz_attempts_client_dedup_unique",
  }
);
quizAttemptSchema.index(
  { courseId: 1, studentId: 1, submittedAt: -1 },
  { name: "idx_quiz_attempts_course_student_submitted" }
);
quizAttemptSchema.index(
  { courseId: 1, topicId: 1, submittedAt: -1 },
  { name: "idx_quiz_attempts_course_topic_submitted" }
);

const Question = compileModel("Question", questionSchema);
const QuizAttempt = compileModel("QuizAttempt", quizAttemptSchema);

module.exports = {
  Question,
  QuizAttempt,
  questionSchema,
  quizAttemptSchema,
};
