// server/src/config/repositories/mongo/models/materialAndIngestionModels.js
// Layer 4 Schemas (#4 materials, #5 material_versions, #6 material_chunks, #7 ingestion_jobs)
// Approved non-TTL indexes: #8-#16 from database-index-strategy.md

const mongoose = require("mongoose");
const { compileModel } = require("./modelHelper");

const { Schema } = mongoose;

const MATERIAL_STATUSES = ["PENDING", "INDEXED", "FAILED"];
const JOB_STATUSES = ["PENDING", "PROCESSING", "INDEXED", "FAILED"];
const FILE_TYPES = ["PDF", "DOCX", "PPTX", "TXT"];

const materialSchema = new Schema(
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
    fileName: {
      type: String,
      required: true,
      trim: true,
    },
    fileType: {
      type: String,
      required: true,
      enum: FILE_TYPES,
    },
    isScanned: {
      type: Boolean,
      required: true,
      default: false,
    },
    currentVersion: {
      type: Number,
      required: true,
      min: 1,
      default: 1,
    },
    status: {
      type: String,
      required: true,
      enum: MATERIAL_STATUSES,
      default: "PENDING",
    },
    active: {
      type: Boolean,
      required: true,
      default: true,
    },
    approved: {
      type: Boolean,
      required: true,
      default: true,
    },
    chunkCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    errorReason: {
      type: String,
      default: null,
    },
    uploadedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
  },
  {
    collection: "materials",
    timestamps: true,
  }
);

// Index #8
materialSchema.index(
  { courseId: 1, active: 1, deletedAt: 1, topicId: 1 },
  { name: "idx_materials_course_active_deleted_topic" }
);

const IMMUTABLE_UPLOAD_REQUIRED = function () {
  return this.sourceKind !== "legacy_seed_without_binary";
};

const materialVersionSchema = new Schema(
  {
    materialId: {
      type: Schema.Types.ObjectId,
      ref: "Material",
      required: true,
      immutable: true,
    },
    courseId: {
      type: Schema.Types.ObjectId,
      ref: "Course",
      required: true,
      immutable: true,
    },
    version: {
      type: Number,
      required: true,
      min: 1,
      immutable: true,
    },
    fileName: {
      type: String,
      required: true,
      trim: true,
      immutable: true,
    },
    sourceKind: {
      type: String,
      required: true,
      enum: ["upload", "legacy_seed_without_binary"],
      default: "upload",
      immutable: true,
    },
    storageStatus: {
      type: String,
      required: true,
      enum: ["available", "missing"],
      default: function () {
        return this.sourceKind === "legacy_seed_without_binary" ? "missing" : "available";
      },
      validate: {
        validator: function (val) {
          if (this.sourceKind === "legacy_seed_without_binary") {
            return val === "missing";
          }
          return val === "available";
        },
        message: "legacy_seed_without_binary records must carry storageStatus='missing'",
      },
    },
    mimeType: {
      type: String,
      required: IMMUTABLE_UPLOAD_REQUIRED,
      default: null,
      trim: true,
      immutable: true,
    },
    // SG-03 size cap remains configurable at API/domain validation layer until formally resolved
    sizeBytes: {
      type: Number,
      required: IMMUTABLE_UPLOAD_REQUIRED,
      default: null,
      validate: {
        validator: function (val) {
          if (this.sourceKind === "legacy_seed_without_binary") {
            return val === null || val === undefined;
          }
          return typeof val === "number" && Number.isFinite(val) && val >= 1;
        },
        message:
          "sizeBytes must be >= 1 for uploaded files and absent for legacy_seed_without_binary records",
      },
      immutable: true,
    },
    storageKey: {
      type: String,
      required: IMMUTABLE_UPLOAD_REQUIRED,
      default: null,
      trim: true,
      immutable: true,
    },
    checksumSha256: {
      type: String,
      required: IMMUTABLE_UPLOAD_REQUIRED,
      default: null,
      trim: true,
      immutable: true,
    },
    status: {
      type: String,
      required: true,
      enum: MATERIAL_STATUSES,
      default: "PENDING",
    },
    errorReason: {
      type: String,
      default: null,
    },
    uploadedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    createdAt: {
      type: Date,
      required: true,
      default: Date.now,
      immutable: true,
    },
  },
  {
    collection: "material_versions",
    timestamps: false,
  }
);

const IMMUTABLE_VERSION_FIELDS = [
  "materialId",
  "courseId",
  "version",
  "fileName",
  "sourceKind",
  "mimeType",
  "sizeBytes",
  "storageKey",
  "checksumSha256",
  "uploadedBy",
  "createdAt",
];

async function guardVersionUpdate() {
  const update = this.getUpdate() || {};
  const setFields = { ...(update.$set || {}), ...update };
  for (const key of IMMUTABLE_VERSION_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(setFields, key)) {
      throw new Error(
        `material_versions field "${key}" is immutable and cannot be modified`
      );
    }
  }
}

materialVersionSchema.pre(
  ["updateOne", "findOneAndUpdate", "updateMany", "replaceOne"],
  guardVersionUpdate
);
materialVersionSchema.pre(
  ["deleteOne", "deleteMany", "findOneAndDelete"],
  async function blockVersionDeletion() {
    throw new Error("material_versions records are immutable and cannot be deleted");
  }
);

// Indexes #9 & #10
materialVersionSchema.index(
  { materialId: 1, version: 1 },
  { unique: true, name: "idx_material_versions_material_version_unique" }
);
materialVersionSchema.index(
  { courseId: 1, materialId: 1, version: -1 },
  { name: "idx_material_versions_course_material_ver_desc" }
);

const materialChunkSchema = new Schema(
  {
    chunkId: {
      type: String,
      required: true,
      trim: true,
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
    materialId: {
      type: Schema.Types.ObjectId,
      ref: "Material",
      required: true,
    },
    fileName: {
      type: String,
      required: true,
      trim: true,
    },
    version: {
      type: Number,
      required: true,
      min: 1,
    },
    pageNumber: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: "pageNumber must be an integer >= 1",
      },
    },
    active: {
      type: Boolean,
      required: true,
      default: true,
    },
    approved: {
      type: Boolean,
      required: true,
      default: true,
    },
    text: {
      type: String,
      required: true,
    },
    createdAt: {
      type: Date,
      required: true,
      default: Date.now,
      immutable: true,
    },
  },
  {
    collection: "material_chunks",
    timestamps: false,
  }
);

// Indexes #11, #12, #13, #14 (Course-prefixed compound text index; advisory pruning only)
materialChunkSchema.index(
  { chunkId: 1 },
  { unique: true, name: "idx_material_chunks_chunkId_unique" }
);
materialChunkSchema.index(
  { courseId: 1, active: 1, approved: 1, topicId: 1 },
  { name: "idx_material_chunks_course_active_approved_topic" }
);
materialChunkSchema.index(
  { materialId: 1, version: 1 },
  { name: "idx_material_chunks_material_version" }
);
materialChunkSchema.index(
  { courseId: 1, text: "text", fileName: "text" },
  {
    default_language: "english",
    weights: { fileName: 3, text: 1 },
    name: "idx_material_chunks_course_text",
  }
);

const ingestionJobSchema = new Schema(
  {
    courseId: {
      type: Schema.Types.ObjectId,
      ref: "Course",
      required: true,
    },
    materialId: {
      type: Schema.Types.ObjectId,
      ref: "Material",
      required: true,
    },
    version: {
      type: Number,
      required: true,
      min: 1,
    },
    status: {
      type: String,
      required: true,
      enum: JOB_STATUSES,
      default: "PENDING",
    },
    attempts: {
      type: Number,
      default: 0,
      min: 0,
    },
    maxRetries: {
      type: Number,
      default: 3,
      min: 0,
    },
    storageKey: {
      type: String,
      required: true,
      trim: true,
    },
    isScanned: {
      type: Boolean,
      required: true,
      default: false,
    },
    fileType: {
      type: String,
      required: true,
      enum: FILE_TYPES,
    },
    errorReason: {
      type: String,
      default: null,
    },
    nextRunAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    lockedAt: {
      type: Date,
      default: null,
    },
  },
  {
    collection: "ingestion_jobs",
    timestamps: true,
  }
);

// Indexes #15 & #16
ingestionJobSchema.index(
  { status: 1, nextRunAt: 1 },
  { name: "idx_ingestion_jobs_status_nextRunAt" }
);
ingestionJobSchema.index(
  { courseId: 1, materialId: 1, version: 1 },
  { name: "idx_ingestion_jobs_course_material_version" }
);

const Material = compileModel("Material", materialSchema);
const MaterialVersion = compileModel("MaterialVersion", materialVersionSchema);
const MaterialChunk = compileModel("MaterialChunk", materialChunkSchema);
const IngestionJob = compileModel("IngestionJob", ingestionJobSchema);

module.exports = {
  Material,
  MaterialVersion,
  MaterialChunk,
  IngestionJob,
  materialSchema,
  materialVersionSchema,
  materialChunkSchema,
  ingestionJobSchema,
};
