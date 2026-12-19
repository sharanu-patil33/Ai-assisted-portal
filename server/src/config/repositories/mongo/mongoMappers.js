// server/src/config/repositories/mongo/mongoMappers.js
// Layer 4: Safe ObjectId conversion, courseId guards, and plain DTO mappers (zero Mongoose Document leaks)

const mongoose = require("mongoose");
const { ValidationError, InfrastructureError } = require("../../../models/domainErrors");
const { mapMongoError } = require("./mongoErrors");

const HEX24_RE = /^[a-fA-F0-9]{24}$/;

function ensureMongoConnected(operation = "database query") {
  if (mongoose.connection.readyState !== 1) {
    throw new InfrastructureError(
      `MongoDB connection is not active during ${operation}`,
      null,
      503
    );
  }
}

function isValidHexObjectId(value) {
  if (value instanceof mongoose.Types.ObjectId) return true;
  return typeof value === "string" && HEX24_RE.test(value.trim());
}

function requireCourseId(courseId, operation) {
  if (!courseId || typeof courseId !== "string" || !courseId.trim()) {
    throw new ValidationError(`courseId is required for ${operation}`);
  }
}

function requireNonEmptyString(value, fieldName, operation) {
  if (!value || typeof value !== "string" || !value.trim()) {
    throw new ValidationError(`${fieldName} is required for ${operation}`);
  }
}

function toObjectId(value, fieldName = "id", { required = true } = {}) {
  if (value === undefined || value === null || value === "") {
    if (required) {
      throw new ValidationError(`${fieldName} is required`);
    }
    return undefined;
  }
  if (value instanceof mongoose.Types.ObjectId) {
    return value;
  }
  if (typeof value === "string" && HEX24_RE.test(value.trim())) {
    return new mongoose.Types.ObjectId(value.trim());
  }
  throw new ValidationError(`Invalid ObjectId format for "${fieldName}"`);
}

function toQueryObjectId(value) {
  if (value instanceof mongoose.Types.ObjectId) {
    return value;
  }
  if (typeof value === "string" && HEX24_RE.test(value.trim())) {
    return new mongoose.Types.ObjectId(value.trim());
  }
  return null;
}

function optionalIdToMongoDoc(id) {
  if (!id) return undefined;
  return toObjectId(id, "id", { required: false });
}

function serializeValue(val) {
  if (val === null || val === undefined) return val;
  if (val instanceof mongoose.Types.ObjectId) {
    return val.toHexString();
  }
  if (val instanceof Date) {
    return val.toISOString();
  }
  if (Array.isArray(val)) {
    return val.map(serializeValue);
  }
  if (typeof val === "object") {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (k === "__v") continue;
      if (k === "_id") {
        out.id = v instanceof mongoose.Types.ObjectId ? v.toHexString() : String(v);
        continue;
      }
      out[k] = serializeValue(v);
    }
    return out;
  }
  return val;
}

function toPlainDto(doc, extraStripFields = []) {
  if (!doc) return null;
  const raw = typeof doc.toObject === "function" ? doc.toObject() : doc;
  const dto = serializeValue(raw);
  delete dto._id;
  delete dto.__v;
  for (const field of extraStripFields) {
    delete dto[field];
  }
  return dto;
}

function toPlainUserDto(doc, { includePasswordHash = false } = {}) {
  if (!doc) return null;
  const dto = toPlainDto(doc, includePasswordHash ? [] : ["passwordHash"]);
  if (!includePasswordHash) {
    delete dto.passwordHash;
  }
  return dto;
}

function mapUnitsToMongo(units = []) {
  if (!Array.isArray(units)) return [];
  return units.map((unit, uIdx) => ({
    unitId: String(unit.unitId || unit.id || `u-${uIdx + 1}`).trim(),
    title: String(unit.title || `Unit ${uIdx + 1}`).trim(),
    order: Number(unit.order) || uIdx + 1,
    topics: Array.isArray(unit.topics)
      ? unit.topics.map((topic, tIdx) => {
          const prereqs = Array.isArray(topic.prerequisiteTopicIds)
            ? topic.prerequisiteTopicIds.filter(Boolean).map(String)
            : topic.prerequisiteTopicId
            ? [String(topic.prerequisiteTopicId)]
            : [];
          return {
            topicId: String(topic.topicId || topic.id || `t-${uIdx + 1}-${tIdx + 1}`).trim(),
            title: String(topic.title || `Topic ${tIdx + 1}`).trim(),
            order: Number(topic.order) || tIdx + 1,
            prerequisiteTopicIds: prereqs,
          };
        })
      : [],
  }));
}

function toPlainCourseDto(doc) {
  const dto = toPlainDto(doc);
  if (!dto) return null;
  dto.units = Array.isArray(dto.units)
    ? dto.units.map((u) => ({
        id: u.unitId,
        unitId: u.unitId,
        title: u.title,
        order: u.order,
        topics: Array.isArray(u.topics)
          ? u.topics.map((t) => {
              const prereqIds = Array.isArray(t.prerequisiteTopicIds)
                ? [...t.prerequisiteTopicIds]
                : [];
              return {
                id: t.topicId,
                topicId: t.topicId,
                title: t.title,
                order: t.order,
                prerequisiteTopicIds: prereqIds,
                prerequisiteTopicId: prereqIds[0] || null,
              };
            })
          : [],
      }))
    : [];
  return dto;
}

function buildSessionOption(options) {
  return options && options.session ? { session: options.session } : {};
}

function resolvePagination(filterOrOpts = {}) {
  const rawLimit = Number(filterOrOpts.limit);
  const rawOffset = Number(filterOrOpts.offset ?? filterOrOpts.skip ?? 0);
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.floor(rawLimit), 500) : null;
  const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;
  return { limit, offset };
}

function buildDateRangeFilter({ since = null, fromDate = null, toDate = null } = {}) {
  const range = {};
  const lower = fromDate || since;
  if (lower) {
    const d = lower instanceof Date ? lower : new Date(lower);
    if (Number.isFinite(d.getTime())) range.$gte = d;
  }
  if (toDate) {
    const d = toDate instanceof Date ? toDate : new Date(toDate);
    if (Number.isFinite(d.getTime())) range.$lte = d;
  }
  return Object.keys(range).length > 0 ? range : null;
}

function toUniqueObjectIds(ids = []) {
  const uniqueOids = [];
  const seen = new Set();
  for (const rawId of Array.isArray(ids) ? ids : []) {
    const oid = toQueryObjectId(rawId);
    if (!oid) continue;
    const key = oid.toHexString();
    if (!seen.has(key)) {
      seen.add(key);
      uniqueOids.push(oid);
    }
  }
  return uniqueOids;
}

function sanitizeUpdatePatch(patch = {}, extraStripFields = []) {
  const safePatch = { ...patch };
  delete safePatch.id;
  delete safePatch._id;
  for (const field of extraStripFields) {
    delete safePatch[field];
  }
  return safePatch;
}

async function executeLeanList(
  Model,
  query,
  {
    sort = null,
    select = null,
    pagination = null,
    session = null,
    mapper = (d) => toPlainDto(d),
    operation = "repository.list",
  } = {}
) {
  try {
    const page = resolvePagination(pagination || {});
    let q = Model.find(query);
    if (sort) q = q.sort(sort);
    if (select) q = q.select(select);
    if (page.offset) q = q.skip(page.offset);
    if (page.limit) q = q.limit(page.limit);
    if (session) q = q.session(session);
    const docs = await q.lean().exec();
    return docs.map((d) => mapper(d));
  } catch (err) {
    throw mapMongoError(err, operation);
  }
}

module.exports = {
  ensureMongoConnected,
  isValidHexObjectId,
  requireCourseId,
  requireNonEmptyString,
  toObjectId,
  toQueryObjectId,
  toUniqueObjectIds,
  optionalIdToMongoDoc,
  toPlainDto,
  toPlainUserDto,
  toPlainCourseDto,
  mapUnitsToMongo,
  buildSessionOption,
  resolvePagination,
  buildDateRangeFilter,
  sanitizeUpdatePatch,
  executeLeanList,
};
