// server/src/config/repositories/mongo/models/assistantModels.js
// Layer 4 Schemas (#8 conversations, #9 messages)
// Approved non-TTL indexes: #17, #18, #19 from database-index-strategy.md
// Index #20 (messages single-field Date TTL) is CONDITIONAL on SG-16/ADR-017 and intentionally NOT implemented in Stage 1.

const mongoose = require("mongoose");
const { compileModel } = require("./modelHelper");

const { Schema } = mongoose;

const citationSubSchema = new Schema(
  {
    fileName: { type: String, required: true, trim: true },
    pageNumber: { type: Number, required: true, min: 1 },
    materialId: { type: Schema.Types.ObjectId, ref: "Material", required: true },
    version: { type: Number, required: true, min: 1 },
  },
  { _id: false }
);

const conversationSchema = new Schema(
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
    lastActiveAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    createdAt: {
      type: Date,
      required: true,
      default: Date.now,
      immutable: true,
    },
  },
  {
    collection: "conversations",
    timestamps: false,
  }
);

// Index #17
conversationSchema.index(
  { courseId: 1, studentId: 1 },
  { unique: true, name: "idx_conversations_course_student_unique" }
);

const messageSchema = new Schema(
  {
    conversationId: {
      type: Schema.Types.ObjectId,
      ref: "Conversation",
      required: true,
    },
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
    role: {
      type: String,
      required: true,
      enum: ["student", "assistant"],
    },
    text: {
      type: String,
      required: true,
    },
    example: {
      type: String,
      default: null,
    },
    mode: {
      type: String,
      enum: ["ask", "simpler", "deeper", "another_example", "follow_up"],
    },
    inScope: {
      type: Boolean,
    },
    answered: {
      type: Boolean,
    },
    detectedTopicId: {
      type: String,
      default: null,
    },
    citations: {
      type: [citationSubSchema],
      default: [],
    },
    chunkIds: {
      type: [String],
      default: [],
    },
    createdAt: {
      type: Date,
      required: true,
      default: Date.now,
      immutable: true,
    },
  },
  {
    collection: "messages",
    timestamps: false,
  }
);

// Indexes #18 & #19 (NO TTL option attached; Index #20 TTL deferred pending SG-16 approval)
messageSchema.index(
  { conversationId: 1, createdAt: -1 },
  { name: "idx_messages_conversation_created_desc" }
);
messageSchema.index(
  { courseId: 1, studentId: 1, createdAt: -1 },
  { name: "idx_messages_course_student_created_desc" }
);

const Conversation = compileModel("Conversation", conversationSchema);
const Message = compileModel("Message", messageSchema);

module.exports = {
  Conversation,
  Message,
  conversationSchema,
  messageSchema,
};
