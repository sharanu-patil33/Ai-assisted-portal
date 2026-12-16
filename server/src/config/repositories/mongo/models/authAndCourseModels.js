// server/src/config/repositories/mongo/models/authAndCourseModels.js
// Layer 4 Schemas (#1 users, #2 courses [embeds units[].topics[]], #3 enrolments)
// Approved non-TTL indexes: #1-#7 from database-index-strategy.md

const mongoose = require("mongoose");
const { compileModel, stripFieldsTransform } = require("./modelHelper");

const { Schema } = mongoose;

const userSchema = new Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 120,
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    role: {
      type: String,
      required: true,
      enum: ["Student", "Teacher", "Admin"],
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    active: {
      type: Boolean,
      required: true,
      default: true,
    },
    tokenVersion: {
      type: Number,
      required: true,
      default: 1,
      min: 1,
    },
  },
  {
    collection: "users",
    timestamps: true,
    toJSON: {
      transform: (doc, ret) => stripFieldsTransform(doc, ret, ["passwordHash"]),
    },
    toObject: {
      transform: (doc, ret) => stripFieldsTransform(doc, ret, ["passwordHash"]),
    },
  }
);

// Index #1 & #2
userSchema.index({ email: 1 }, { unique: true, name: "idx_users_email_unique" });
userSchema.index({ role: 1, active: 1 }, { name: "idx_users_role_active" });

const topicSubSchema = new Schema(
  {
    topicId: { type: String, required: true, trim: true },
    title: { type: String, required: true, trim: true },
    order: { type: Number, required: true, min: 1 },
    prerequisiteTopicIds: { type: [String], default: [] },
  },
  { _id: false }
);

const unitSubSchema = new Schema(
  {
    unitId: { type: String, required: true, trim: true },
    title: { type: String, required: true, trim: true },
    order: { type: Number, required: true, min: 1 },
    topics: { type: [topicSubSchema], default: [] },
  },
  { _id: false }
);

function hasUniqueTopicIdsWithinCourse(units) {
  if (!Array.isArray(units)) return true;
  const seen = new Set();
  for (const unit of units) {
    for (const topic of unit.topics || []) {
      if (seen.has(topic.topicId)) return false;
      seen.add(topic.topicId);
    }
  }
  return true;
}

const courseSchema = new Schema(
  {
    code: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      match: /^[A-Z0-9_-]{2,20}$/,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 200,
    },
    description: {
      type: String,
      default: "",
      trim: true,
    },
    teacherId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    units: {
      type: [unitSubSchema],
      default: [],
      validate: {
        validator: hasUniqueTopicIdsWithinCourse,
        message: "Duplicate topicId detected within course units",
      },
    },
  },
  {
    collection: "courses",
    timestamps: true,
  }
);

// Indexes #3, #4, #7
courseSchema.index({ code: 1 }, { unique: true, name: "idx_courses_code_unique" });
courseSchema.index({ teacherId: 1 }, { name: "idx_courses_teacherId" });
courseSchema.index({ "units.topics.topicId": 1 }, { name: "idx_courses_topicId" });

const enrolmentSchema = new Schema(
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
    enrolledAt: {
      type: Date,
      required: true,
      default: Date.now,
      immutable: true,
    },
  },
  {
    collection: "enrolments",
    timestamps: false,
  }
);

// Indexes #5 & #6
enrolmentSchema.index(
  { courseId: 1, studentId: 1 },
  { unique: true, name: "idx_enrolments_course_student_unique" }
);
enrolmentSchema.index({ studentId: 1 }, { name: "idx_enrolments_studentId" });

const User = compileModel("User", userSchema);
const Course = compileModel("Course", courseSchema);
const Enrolment = compileModel("Enrolment", enrolmentSchema);

module.exports = {
  User,
  Course,
  Enrolment,
  userSchema,
  courseSchema,
  enrolmentSchema,
};
