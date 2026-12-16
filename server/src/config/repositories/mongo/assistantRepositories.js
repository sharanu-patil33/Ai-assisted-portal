// server/src/config/repositories/mongo/assistantRepositories.js
// Layer 4 MongoDB Repositories (#8 conversations, #9 messages)

const { Conversation, Message } = require("./models/assistantModels");
const { mapMongoError } = require("./mongoErrors");
const {
  ensureMongoConnected,
  requireCourseId,
  toObjectId,
  toQueryObjectId,
  optionalIdToMongoDoc,
  toPlainDto,
  buildSessionOption,
  resolvePagination,
} = require("./mongoMappers");

class ConversationRepository {
  async find(courseId, studentId, options = {}) {
    requireCourseId(courseId, "conversations.find");
    ensureMongoConnected("conversations.find");
    const courseOid = toQueryObjectId(courseId);
    const studentOid = toQueryObjectId(studentId);
    if (!courseOid || !studentOid) return null;
    try {
      let q = Conversation.findOne({ courseId: courseOid, studentId: studentOid });
      if (options.session) q = q.session(options.session);
      const doc = await q.lean().exec();
      return toPlainDto(doc);
    } catch (err) {
      throw mapMongoError(err, "conversations.find");
    }
  }

  async upsert(courseId, studentId, updates = {}, options = {}) {
    requireCourseId(courseId, "conversations.upsert");
    ensureMongoConnected("conversations.upsert");
    try {
      const courseOid = toObjectId(courseId, "courseId");
      const studentOid = toObjectId(studentId, "studentId");
      const lastActiveAt =
        updates && updates.lastActiveAt ? new Date(updates.lastActiveAt) : new Date();

      const updated = await Conversation.findOneAndUpdate(
        { courseId: courseOid, studentId: studentOid },
        {
          $set: { lastActiveAt },
          $setOnInsert: {
            courseId: courseOid,
            studentId: studentOid,
            createdAt: new Date(),
          },
        },
        {
          upsert: true,
          returnDocument: "after",
          runValidators: true,
          ...buildSessionOption(options),
        }
      )
        .lean()
        .exec();
      return toPlainDto(updated);
    } catch (err) {
      throw mapMongoError(err, "conversations.upsert");
    }
  }
}

class MessageRepository {
  async listByConversation(
    conversationId,
    courseId,
    { limit = 50, offset = 0, chronological = false } = {},
    options = {}
  ) {
    requireCourseId(courseId, "messages.listByConversation");
    ensureMongoConnected("messages.listByConversation");
    const convOid = toQueryObjectId(conversationId);
    const courseOid = toQueryObjectId(courseId);
    if (!convOid || !courseOid) return [];
    try {
      const page = resolvePagination({ limit, offset });
      let q = Message.find({ conversationId: convOid, courseId: courseOid }).sort({
        createdAt: -1,
      });
      if (page.offset) q = q.skip(page.offset);
      if (page.limit) q = q.limit(page.limit);
      if (options.session) q = q.session(options.session);
      const docs = await q.lean().exec();
      const mapped = docs.map((d) => toPlainDto(d));
      return chronological ? mapped.reverse() : mapped;
    } catch (err) {
      throw mapMongoError(err, "messages.listByConversation");
    }
  }

  async listByStudentAndCourse(
    courseId,
    studentId,
    { limit = 50, offset = 0, chronological = false } = {},
    options = {}
  ) {
    requireCourseId(courseId, "messages.listByStudentAndCourse");
    ensureMongoConnected("messages.listByStudentAndCourse");
    const courseOid = toQueryObjectId(courseId);
    const studentOid = toQueryObjectId(studentId);
    if (!courseOid || !studentOid) return [];
    try {
      const page = resolvePagination({ limit, offset });
      let q = Message.find({ courseId: courseOid, studentId: studentOid }).sort({
        createdAt: -1,
      });
      if (page.offset) q = q.skip(page.offset);
      if (page.limit) q = q.limit(page.limit);
      if (options.session) q = q.session(options.session);
      const docs = await q.lean().exec();
      const mapped = docs.map((d) => toPlainDto(d));
      return chronological ? mapped.reverse() : mapped;
    } catch (err) {
      throw mapMongoError(err, "messages.listByStudentAndCourse");
    }
  }

  async create(message, options = {}) {
    ensureMongoConnected("messages.create");
    requireCourseId(message && message.courseId, "messages.create");
    try {
      const citations = Array.isArray(message.citations)
        ? message.citations.map((c) => ({
            fileName: c.fileName,
            pageNumber: Number(c.pageNumber),
            materialId: toObjectId(c.materialId, "citations.materialId"),
            version: Number(c.version),
          }))
        : [];
      const payload = {
        ...(message.id ? { _id: optionalIdToMongoDoc(message.id) } : {}),
        conversationId: toObjectId(message.conversationId, "conversationId"),
        courseId: toObjectId(message.courseId, "courseId"),
        studentId: toObjectId(message.studentId, "studentId"),
        role: message.role,
        text: message.text,
        example: message.example ?? null,
        mode: message.mode,
        inScope: message.inScope,
        answered: message.answered,
        detectedTopicId: message.detectedTopicId ?? null,
        citations,
        chunkIds: Array.isArray(message.chunkIds) ? message.chunkIds.map(String) : [],
      };
      const [created] = await Message.create([payload], buildSessionOption(options));
      return toPlainDto(created);
    } catch (err) {
      throw mapMongoError(err, "messages.create");
    }
  }

  async deleteByStudentAndCourse(courseId, studentId, options = {}) {
    requireCourseId(courseId, "messages.deleteByStudentAndCourse");
    ensureMongoConnected("messages.deleteByStudentAndCourse");
    const courseOid = toQueryObjectId(courseId);
    const studentOid = toQueryObjectId(studentId);
    if (!courseOid || !studentOid) return 0;
    try {
      const res = await Message.deleteMany(
        { courseId: courseOid, studentId: studentOid },
        buildSessionOption(options)
      ).exec();
      return res.deletedCount || 0;
    } catch (err) {
      throw mapMongoError(err, "messages.deleteByStudentAndCourse");
    }
  }
}

module.exports = {
  ConversationRepository,
  MessageRepository,
};
