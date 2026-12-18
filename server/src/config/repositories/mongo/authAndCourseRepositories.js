// server/src/config/repositories/mongo/authAndCourseRepositories.js
// Layer 4 MongoDB Repositories (#1 users, #2 courses, #3 enrolments)

const { User, Course, Enrolment } = require("./models/authAndCourseModels");
const { mapMongoError } = require("./mongoErrors");
const {
  ensureMongoConnected,
  requireCourseId,
  requireNonEmptyString,
  toObjectId,
  toQueryObjectId,
  optionalIdToMongoDoc,
  toPlainDto,
  toPlainUserDto,
  toPlainCourseDto,
  mapUnitsToMongo,
  buildSessionOption,
  resolvePagination,
} = require("./mongoMappers");

class UserRepository {
  async findByEmail(email, { includePasswordHash = false, session } = {}) {
    ensureMongoConnected("users.findByEmail");
    if (!email || typeof email !== "string" || !email.trim()) return null;
    try {
      const normalized = email.trim().toLowerCase();
      let q = User.findOne({ email: normalized });
      if (includePasswordHash) q = q.select("+passwordHash");
      if (session) q = q.session(session);
      const doc = await q.lean().exec();
      return toPlainUserDto(doc, { includePasswordHash });
    } catch (err) {
      throw mapMongoError(err, "users.findByEmail");
    }
  }

  async findForAuthenticationByEmail(email, options = {}) {
    return this.findByEmail(email, { ...options, includePasswordHash: true });
  }

  async findById(id, options = {}) {
    ensureMongoConnected("users.findById");
    const objectId = toQueryObjectId(id);
    if (!objectId) return null;
    try {
      const q = User.findById(objectId).select("-passwordHash");
      if (options.session) q.session(options.session);
      const doc = await q.lean().exec();
      return toPlainUserDto(doc, { includePasswordHash: false });
    } catch (err) {
      throw mapMongoError(err, "users.findById");
    }
  }

  async findByIds(ids = [], options = {}) {
    ensureMongoConnected("users.findByIds");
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
    if (uniqueOids.length === 0) return [];
    try {
      let q = User.find({ _id: { $in: uniqueOids } }).select("-passwordHash");
      if (options.session) q = q.session(options.session);
      const docs = await q.lean().exec();
      return docs.map((d) => toPlainUserDto(d, { includePasswordHash: false }));
    } catch (err) {
      throw mapMongoError(err, "users.findByIds");
    }
  }

  async listAll(filterOrOpts = {}, options = {}) {
    ensureMongoConnected("users.listAll");
    try {
      const query = {};
      if (filterOrOpts.role) query.role = filterOrOpts.role;
      if (typeof filterOrOpts.active === "boolean") query.active = filterOrOpts.active;

      const { limit, offset } = resolvePagination(filterOrOpts);
      let q = User.find(query).select("-passwordHash").sort({ createdAt: 1 });
      if (offset) q = q.skip(offset);
      if (limit) q = q.limit(limit);
      const session = options.session || filterOrOpts.session;
      if (session) q = q.session(session);
      const docs = await q.lean().exec();
      return docs.map((d) => toPlainUserDto(d, { includePasswordHash: false }));
    } catch (err) {
      throw mapMongoError(err, "users.listAll");
    }
  }

  async create(user, options = {}) {
    ensureMongoConnected("users.create");
    try {
      const payload = {
        ...(user.id ? { _id: optionalIdToMongoDoc(user.id) } : {}),
        name: user.name,
        email: typeof user.email === "string" ? user.email.trim().toLowerCase() : user.email,
        role: user.role,
        passwordHash: user.passwordHash,
        active: user.active !== undefined ? Boolean(user.active) : true,
        tokenVersion: user.tokenVersion !== undefined ? Number(user.tokenVersion) : 1,
        ...(user.createdAt ? { createdAt: new Date(user.createdAt) } : {}),
        ...(user.updatedAt ? { updatedAt: new Date(user.updatedAt) } : {}),
      };
      const [created] = await User.create([payload], buildSessionOption(options));
      return toPlainUserDto(created, { includePasswordHash: false });
    } catch (err) {
      throw mapMongoError(err, "users.create");
    }
  }

  async update(id, patch = {}, options = {}) {
    ensureMongoConnected("users.update");
    const objectId = toQueryObjectId(id);
    if (!objectId) return null;
    try {
      const safePatch = { ...patch };
      delete safePatch.id;
      delete safePatch._id;
      if (typeof safePatch.email === "string") {
        safePatch.email = safePatch.email.trim().toLowerCase();
      }
      const q = User.findByIdAndUpdate(
        objectId,
        { $set: safePatch },
        { returnDocument: "after", runValidators: true, ...buildSessionOption(options) }
      ).select("-passwordHash");
      const updated = await q.lean().exec();
      return toPlainUserDto(updated, { includePasswordHash: false });
    } catch (err) {
      throw mapMongoError(err, "users.update");
    }
  }

  async findByIds(ids = [], options = {}) {
    ensureMongoConnected("users.findByIds");
    const uniqueIds = [
      ...new Set(
        (Array.isArray(ids) ? ids : [])
          .map((id) => toQueryObjectId(id))
          .filter(Boolean)
          .map((oid) => oid.toString())
      ),
    ];
    if (uniqueIds.length === 0) return [];
    try {
      let q = User.find({ _id: { $in: uniqueIds.map((id) => toQueryObjectId(id)) } }).select(
        "-passwordHash"
      );
      if (options.session) q = q.session(options.session);
      const docs = await q.lean().exec();
      return docs.map((d) => toPlainUserDto(d, { includePasswordHash: false }));
    } catch (err) {
      throw mapMongoError(err, "users.findByIds");
    }
  }

  async deleteById(id, options = {}) {
    ensureMongoConnected("users.deleteById");
    const objectId = toQueryObjectId(id);
    if (!objectId) return false;
    try {
      const res = await User.deleteOne({ _id: objectId }, buildSessionOption(options)).exec();
      return res.deletedCount > 0;
    } catch (err) {
      throw mapMongoError(err, "users.deleteById");
    }
  }
}

class CourseRepository {
  async listAll(filterOrOpts = {}, options = {}) {
    ensureMongoConnected("courses.listAll");
    try {
      const query = {};
      if (filterOrOpts.teacherId) {
        const teacherOid = toQueryObjectId(filterOrOpts.teacherId);
        if (!teacherOid) return [];
        query.teacherId = teacherOid;
      }
      const { limit, offset } = resolvePagination(filterOrOpts);
      let q = Course.find(query).sort({ createdAt: 1 });
      if (offset) q = q.skip(offset);
      if (limit) q = q.limit(limit);
      const session = options.session || filterOrOpts.session;
      if (session) q = q.session(session);
      const docs = await q.lean().exec();
      return docs.map(toPlainCourseDto);
    } catch (err) {
      throw mapMongoError(err, "courses.listAll");
    }
  }

  async findById(courseId, options = {}) {
    ensureMongoConnected("courses.findById");
    const objectId = toQueryObjectId(courseId);
    if (!objectId) return null;
    try {
      let q = Course.findById(objectId);
      if (options.session) q = q.session(options.session);
      const doc = await q.lean().exec();
      return toPlainCourseDto(doc);
    } catch (err) {
      throw mapMongoError(err, "courses.findById");
    }
  }

  async findByCode(code, options = {}) {
    ensureMongoConnected("courses.findByCode");
    if (!code || typeof code !== "string" || !code.trim()) return null;
    try {
      let q = Course.findOne({ code: code.trim().toUpperCase() });
      if (options.session) q = q.session(options.session);
      const doc = await q.lean().exec();
      return toPlainCourseDto(doc);
    } catch (err) {
      throw mapMongoError(err, "courses.findByCode");
    }
  }

  async listByTeacher(teacherId, filterOrOpts = {}, options = {}) {
    ensureMongoConnected("courses.listByTeacher");
    const teacherOid = toQueryObjectId(teacherId);
    if (!teacherOid) return [];
    try {
      const { limit, offset } = resolvePagination(filterOrOpts);
      let q = Course.find({ teacherId: teacherOid }).sort({ createdAt: 1 });
      if (offset) q = q.skip(offset);
      if (limit) q = q.limit(limit);
      const session = options.session || filterOrOpts.session;
      if (session) q = q.session(session);
      const docs = await q.lean().exec();
      return docs.map(toPlainCourseDto);
    } catch (err) {
      throw mapMongoError(err, "courses.listByTeacher");
    }
  }

  async findByTopicId(topicId, options = {}) {
    ensureMongoConnected("courses.findByTopicId");
    requireNonEmptyString(topicId, "topicId", "courses.findByTopicId");
    try {
      let q = Course.findOne({ "units.topics.topicId": topicId.trim() });
      if (options.session) q = q.session(options.session);
      const doc = await q.lean().exec();
      return toPlainCourseDto(doc);
    } catch (err) {
      throw mapMongoError(err, "courses.findByTopicId");
    }
  }

  async create(course, options = {}) {
    ensureMongoConnected("courses.create");
    try {
      const payload = {
        ...(course.id ? { _id: optionalIdToMongoDoc(course.id) } : {}),
        code: typeof course.code === "string" ? course.code.trim().toUpperCase() : course.code,
        title: course.title,
        description: course.description || "",
        teacherId: toObjectId(course.teacherId, "teacherId"),
        units: mapUnitsToMongo(course.units || []),
        ...(course.createdAt ? { createdAt: new Date(course.createdAt) } : {}),
        ...(course.updatedAt ? { updatedAt: new Date(course.updatedAt) } : {}),
      };
      const [created] = await Course.create([payload], buildSessionOption(options));
      return toPlainCourseDto(created);
    } catch (err) {
      throw mapMongoError(err, "courses.create");
    }
  }

  async update(courseId, patch = {}, options = {}) {
    ensureMongoConnected("courses.update");
    const objectId = toQueryObjectId(courseId);
    if (!objectId) return null;
    try {
      const safePatch = { ...patch };
      delete safePatch.id;
      delete safePatch._id;
      if (safePatch.teacherId !== undefined) {
        safePatch.teacherId = toObjectId(safePatch.teacherId, "teacherId");
      }
      if (safePatch.units !== undefined) {
        safePatch.units = mapUnitsToMongo(safePatch.units);
      }
      if (typeof safePatch.code === "string") {
        safePatch.code = safePatch.code.trim().toUpperCase();
      }
      const updated = await Course.findByIdAndUpdate(
        objectId,
        { $set: safePatch },
        { returnDocument: "after", runValidators: true, ...buildSessionOption(options) }
      )
        .lean()
        .exec();
      return toPlainCourseDto(updated);
    } catch (err) {
      throw mapMongoError(err, "courses.update");
    }
  }

  async deleteById(courseId, options = {}) {
    ensureMongoConnected("courses.deleteById");
    const objectId = toQueryObjectId(courseId);
    if (!objectId) return false;
    try {
      const res = await Course.deleteOne({ _id: objectId }, buildSessionOption(options)).exec();
      return res.deletedCount > 0;
    } catch (err) {
      throw mapMongoError(err, "courses.deleteById");
    }
  }
}

class EnrolmentRepository {
  async listByStudent(studentId, filterOrOpts = {}, options = {}) {
    ensureMongoConnected("enrolments.listByStudent");
    const studentOid = toQueryObjectId(studentId);
    if (!studentOid) return [];
    try {
      const { limit, offset } = resolvePagination(filterOrOpts);
      let q = Enrolment.find({ studentId: studentOid }).sort({ enrolledAt: -1 });
      if (offset) q = q.skip(offset);
      if (limit) q = q.limit(limit);
      const session = options.session || filterOrOpts.session;
      if (session) q = q.session(session);
      const docs = await q.lean().exec();
      return docs.map((d) => toPlainDto(d));
    } catch (err) {
      throw mapMongoError(err, "enrolments.listByStudent");
    }
  }

  async listByCourse(courseId, filterOrOpts = {}, options = {}) {
    requireCourseId(courseId, "enrolments.listByCourse");
    ensureMongoConnected("enrolments.listByCourse");
    const courseOid = toQueryObjectId(courseId);
    if (!courseOid) return [];
    try {
      const { limit, offset } = resolvePagination(filterOrOpts);
      let q = Enrolment.find({ courseId: courseOid }).sort({ enrolledAt: -1 });
      if (offset) q = q.skip(offset);
      if (limit) q = q.limit(limit);
      const session = options.session || filterOrOpts.session;
      if (session) q = q.session(session);
      const docs = await q.lean().exec();
      return docs.map((d) => toPlainDto(d));
    } catch (err) {
      throw mapMongoError(err, "enrolments.listByCourse");
    }
  }

  async isEnrolled(courseId, studentId, options = {}) {
    requireCourseId(courseId, "enrolments.isEnrolled");
    ensureMongoConnected("enrolments.isEnrolled");
    const courseOid = toQueryObjectId(courseId);
    const studentOid = toQueryObjectId(studentId);
    if (!courseOid || !studentOid) return false;
    try {
      let q = Enrolment.exists({ courseId: courseOid, studentId: studentOid });
      if (options.session) q = q.session(options.session);
      const exists = await q.exec();
      return Boolean(exists);
    } catch (err) {
      throw mapMongoError(err, "enrolments.isEnrolled");
    }
  }

  async create(enrolment, options = {}) {
    ensureMongoConnected("enrolments.create");
    requireCourseId(enrolment && enrolment.courseId, "enrolments.create");
    try {
      const payload = {
        ...(enrolment.id ? { _id: optionalIdToMongoDoc(enrolment.id) } : {}),
        courseId: toObjectId(enrolment.courseId, "courseId"),
        studentId: toObjectId(enrolment.studentId, "studentId"),
        ...(enrolment.enrolledAt ? { enrolledAt: enrolment.enrolledAt } : {}),
      };
      const [created] = await Enrolment.create([payload], buildSessionOption(options));
      return toPlainDto(created);
    } catch (err) {
      throw mapMongoError(err, "enrolments.create");
    }
  }

  async upsertEnrolment({ courseId, studentId, enrolledAt }, options = {}) {
    requireCourseId(courseId, "enrolments.upsertEnrolment");
    ensureMongoConnected("enrolments.upsertEnrolment");
    try {
      const courseOid = toObjectId(courseId, "courseId");
      const studentOid = toObjectId(studentId, "studentId");
      const result = await Enrolment.findOneAndUpdate(
        { courseId: courseOid, studentId: studentOid },
        {
          $setOnInsert: {
            courseId: courseOid,
            studentId: studentOid,
            enrolledAt: enrolledAt || new Date(),
          },
        },
        {
          upsert: true,
          returnDocument: "after",
          runValidators: true,
          includeResultMetadata: true,
          ...buildSessionOption(options),
        }
      ).exec();
      const doc = result && result.value ? result.value : result;
      const alreadyEnrolled = Boolean(
        result && result.lastErrorObject && result.lastErrorObject.updatedExisting
      );
      return {
        enrolment: toPlainDto(doc),
        alreadyEnrolled,
      };
    } catch (err) {
      throw mapMongoError(err, "enrolments.upsertEnrolment");
    }
  }

  async delete(courseId, studentId, options = {}) {
    requireCourseId(courseId, "enrolments.delete");
    ensureMongoConnected("enrolments.delete");
    const courseOid = toQueryObjectId(courseId);
    const studentOid = toQueryObjectId(studentId);
    if (!courseOid || !studentOid) return false;
    try {
      const res = await Enrolment.deleteOne(
        { courseId: courseOid, studentId: studentOid },
        buildSessionOption(options)
      ).exec();
      return res.deletedCount > 0;
    } catch (err) {
      throw mapMongoError(err, "enrolments.delete");
    }
  }
}

module.exports = {
  UserRepository,
  CourseRepository,
  EnrolmentRepository,
};
