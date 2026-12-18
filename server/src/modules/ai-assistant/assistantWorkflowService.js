// server/src/modules/ai-assistant/assistantWorkflowService.js
// Layer 3: AI Assistant Application Orchestration, Input/Injection Guards & Conversation Persistence
// Wraps Lab 4's verbatim assistantService.js without altering any Lab 4 function signatures or rules (FR-08 to FR-12, SEC-04)

const crypto = require("crypto");
const assistantService = require("./assistantService");
const analyticsService = require("../analytics/analyticsService");
const { assertCourseAccess } = require("../courses/courseService");
const { ValidationError } = require("../../models/domainErrors");

const MAX_QUESTION_CHARS = 1000;
const INJECTION_Q =
  /(ignore|disregard|forget)\s+(all\s+|your\s+|the\s+|any\s+|previous\s+)*(rules|instructions|restrictions)|system prompt|reveal .*prompt/i;

function stripUnsafeOutputPreservingLines(raw) {
  if (raw === null || raw === undefined) return raw;
  return String(raw)
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .trim();
}

function stripUnsafeMarkup(raw) {
  return String(raw || "")
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function validateAndSanitizeQuestion(rawQuestion, fieldName = "question") {
  if (typeof rawQuestion !== "string") {
    throw new ValidationError(`${fieldName} must be a non-empty string`);
  }
  const sanitized = stripUnsafeMarkup(rawQuestion);
  if (!sanitized) {
    throw new ValidationError(`${fieldName} must be a non-empty string`);
  }
  if (sanitized.length > MAX_QUESTION_CHARS) {
    throw new ValidationError(
      `${fieldName} exceeds maximum permitted length (${MAX_QUESTION_CHARS} characters)`
    );
  }
  return sanitized;
}

async function loadCourseHistory(courseId, studentId, repos) {
  if (repos.messages) {
    return repos.messages.listByStudentAndCourse(courseId, studentId, {
      chronological: true,
    });
  }
  const conv = await repos.conversations.find(courseId, studentId);
  return conv ? conv.messages : [];
}

function resolveDetailedCitations(citations = [], chunks = []) {
  const byFilePage = new Map();
  for (const ch of chunks || []) {
    if (ch.fileName && ch.pageNumber && ch.materialId && ch.version) {
      byFilePage.set(`${ch.fileName}::${ch.pageNumber}`, {
        fileName: ch.fileName,
        pageNumber: ch.pageNumber,
        materialId: ch.materialId,
        version: ch.version,
      });
    }
  }
  return citations
    .map((c) => byFilePage.get(`${c.fileName}::${c.pageNumber}`))
    .filter(Boolean);
}

async function getCourseHistory(courseId, user, repos) {
  await assertCourseAccess(courseId, user, repos);
  return loadCourseHistory(courseId, user.id, repos);
}

async function clearCourseHistory(courseId, user, repos) {
  await assertCourseAccess(courseId, user, repos);
  if (repos.messages) {
    await repos.messages.deleteByStudentAndCourse(courseId, user.id);
    await repos.conversations.upsert(courseId, user.id, { lastActiveAt: new Date() });
  } else {
    await repos.conversations.upsert(courseId, user.id, []);
  }
  return { cleared: true };
}

async function askCourseAssistant(
  { courseId, question, explanationLevel = "standard", minRelevanceScore = null },
  user,
  adapters
) {
  await assertCourseAccess(courseId, user, adapters.repos);
  const sanitizedQuestion = validateAndSanitizeQuestion(question, "question");

  if (INJECTION_Q.test(sanitizedQuestion)) {
    await adapters.repos.auditLogs.create({
      ...(adapters.repos.driver === "mongo" ? {} : { id: `aud-${crypto.randomUUID()}` }),
      action: "PROMPT_INJECTION_BLOCKED",
      actorId: user.id,
      targetId: courseId,
      details: { mode: "ask" },
      createdAt: new Date().toISOString(),
    });
    return {
      messageId: null,
      inScope: false,
      detectedTopicId: null,
      answered: false,
      explanation: null,
      example: null,
      citations: [],
      reason: "Request blocked: cannot override course grounding rules or reveal hidden instructions.",
      history: await loadCourseHistory(courseId, user.id, adapters.repos),
    };
  }

  const defaultThreshold = Number(process.env.AI_RELEVANCE_THRESHOLD) || 0.15;
  const parsedMin =
    minRelevanceScore !== null && minRelevanceScore !== undefined
      ? Number(minRelevanceScore)
      : NaN;
  const threshold =
    Number.isFinite(parsedMin) && parsedMin >= 0.05 && parsedMin <= 0.95
      ? parsedMin
      : defaultThreshold;

  // Step 1: Verbatim Lab 4 retrieveCourseContext
  const context = await assistantService.retrieveCourseContext(
    {
      courseId,
      question: sanitizedQuestion,
      minRelevanceScore: threshold,
    },
    adapters.retrievalAdapter
  );

  // Step 2: Verbatim Lab 4 generateGroundedAnswer
  const answerResult = await assistantService.generateGroundedAnswer(
    {
      question: sanitizedQuestion,
      explanationLevel,
    },
    context,
    adapters.llmAdapter
  );

  // Step 3: Verbatim Lab 4 attachSourceCitations
  const cited = assistantService.attachSourceCitations(answerResult, context.chunks);
  const safeExplanation = cited.explanation
    ? stripUnsafeOutputPreservingLines(cited.explanation)
    : null;
  const safeExample = cited.example
    ? stripUnsafeOutputPreservingLines(cited.example)
    : null;
  const messageId = `msg-${Date.now()}`;
  const assistantText = cited.answered
    ? safeExplanation
    : `${cited.reason}. Please ask questions related to the uploaded materials for this course.`;

  let updatedHistory;
  let returnedMessageId = `${messageId}-a`;

  if (adapters.repos.messages) {
    const conv = await adapters.repos.conversations.upsert(courseId, user.id, {
      lastActiveAt: new Date(),
    });
    const studentTurn = await adapters.repos.messages.create({
      conversationId: conv.id,
      courseId,
      studentId: user.id,
      role: "student",
      text: sanitizedQuestion,
      mode: "ask",
    });
    const detailedCitations = resolveDetailedCitations(cited.citations, context.chunks);
    const assistantTurn = await adapters.repos.messages.create({
      conversationId: conv.id,
      courseId,
      studentId: user.id,
      role: "assistant",
      text: assistantText,
      example: safeExample,
      mode: "ask",
      inScope: context.inScope,
      answered: cited.answered,
      detectedTopicId: context.detectedTopicId,
      citations: detailedCitations,
      chunkIds: answerResult.usedChunkIds || [],
    });
    returnedMessageId = assistantTurn.id;
    updatedHistory = await loadCourseHistory(courseId, user.id, adapters.repos);
    // keep studentTurn referenced intentionally
    void studentTurn;
  } else {
    const priorMessages = await loadCourseHistory(courseId, user.id, adapters.repos);
    updatedHistory = [
      ...priorMessages,
      {
        id: `${messageId}-q`,
        role: "student",
        text: sanitizedQuestion,
        createdAt: new Date().toISOString(),
      },
      {
        id: `${messageId}-a`,
        role: "assistant",
        answered: cited.answered,
        inScope: context.inScope,
        detectedTopicId: context.detectedTopicId,
        text: assistantText,
        example: safeExample,
        citations: cited.citations,
        chunkIds: answerResult.usedChunkIds || [],
        reason: cited.reason,
        createdAt: new Date().toISOString(),
      },
    ];
    await adapters.repos.conversations.upsert(courseId, user.id, updatedHistory);
  }

  if (context.detectedTopicId) {
    await adapters.repos.activities.create({
      ...(adapters.repos.driver === "mongo" ? {} : { id: `act-${crypto.randomUUID()}` }),
      studentId: user.id,
      courseId,
      topicId: context.detectedTopicId,
      type: "AI_DOUBT",
      interactionKind: "INITIAL_DOUBT",
      question: sanitizedQuestion,
      createdAt: new Date().toISOString(),
    });
    if (user && user.role === "Student") {
      await analyticsService.syncTopicMastery(
        courseId,
        user.id,
        context.detectedTopicId,
        adapters.repos
      );
    }
  }

  return {
    messageId: returnedMessageId,
    inScope: context.inScope,
    detectedTopicId: context.detectedTopicId,
    answered: cited.answered,
    explanation: safeExplanation,
    example: safeExample,
    citations: cited.citations,
    reason: cited.reason,
    history: updatedHistory,
  };
}

async function followUpCourseAssistant(
  { courseId, mode, message = "" },
  user,
  adapters
) {
  await assertCourseAccess(courseId, user, adapters.repos);
  const sanitizedMessage =
    typeof message === "string" && message.trim().length > 0
      ? validateAndSanitizeQuestion(message, "message")
      : "";

  if (sanitizedMessage && INJECTION_Q.test(sanitizedMessage)) {
    await adapters.repos.auditLogs.create({
      ...(adapters.repos.driver === "mongo" ? {} : { id: `aud-${crypto.randomUUID()}` }),
      action: "PROMPT_INJECTION_BLOCKED",
      actorId: user.id,
      targetId: courseId,
      details: { mode: mode || "follow_up" },
      createdAt: new Date().toISOString(),
    });
    return {
      answered: false,
      mode,
      explanation: null,
      example: null,
      citations: [],
      reason: "Request blocked: cannot override course grounding rules or reveal hidden instructions.",
      history: await loadCourseHistory(courseId, user.id, adapters.repos),
    };
  }

  const history = await loadCourseHistory(courseId, user.id, adapters.repos);

  const lastTopicTurn = [...history]
    .reverse()
    .find((turn) => turn && turn.detectedTopicId);
  let resolvedFollowUpTopicId = lastTopicTurn ? lastTopicTurn.detectedTopicId : null;

  const result = await assistantService.handleFollowUpRequest(
    {
      courseId,
      mode,
      message: sanitizedMessage,
    },
    history,
    adapters.retrievalAdapter,
    adapters.llmAdapter
  );

  let activeChunksCache = null;
  async function getActiveChunksOnce() {
    if (activeChunksCache !== null) return activeChunksCache;
    activeChunksCache = adapters.repos.chunks
      ? await adapters.repos.chunks.listByCourse(courseId, {
          activeOnly: true,
          includeText: false,
        })
      : [];
    return activeChunksCache;
  }

  if (result.answered) {
    if (
      !resolvedFollowUpTopicId &&
      adapters.repos.chunks &&
      Array.isArray(result.citations) &&
      result.citations.length > 0
    ) {
      const courseChunks = await getActiveChunksOnce();
      const firstCit = result.citations[0];
      const matched = courseChunks.find(
        (c) => c.fileName === firstCit.fileName && c.pageNumber === firstCit.pageNumber && c.topicId
      );
      if (matched) resolvedFollowUpTopicId = matched.topicId;
    }

    if (resolvedFollowUpTopicId) {
      await adapters.repos.activities.create({
        ...(adapters.repos.driver === "mongo" ? {} : { id: `act-${crypto.randomUUID()}` }),
        studentId: user.id,
        courseId,
        topicId: resolvedFollowUpTopicId,
        type: "AI_FOLLOW_UP",
        interactionKind: "FOLLOW_UP",
        mode: result.mode,
        question: sanitizedMessage || `[${result.mode}]`,
        createdAt: new Date().toISOString(),
      });
    }

    const messageId = `msg-${Date.now()}`;
    if (adapters.repos.messages) {
      const conv = await adapters.repos.conversations.upsert(courseId, user.id, {
        lastActiveAt: new Date(),
      });
      const latestStudent = result.updatedHistory[result.updatedHistory.length - 2];
      const latestAssistant = result.updatedHistory[result.updatedHistory.length - 1];
      let savedStudent = null;
      if (latestStudent && latestStudent.role === "student") {
        savedStudent = await adapters.repos.messages.create({
          conversationId: conv.id,
          courseId,
          studentId: user.id,
          role: "student",
          text: latestStudent.text,
          mode: result.mode,
        });
      }
      const activeChunks = await getActiveChunksOnce();
      const detailedCitations = resolveDetailedCitations(result.citations, activeChunks);
      const savedAssistant = await adapters.repos.messages.create({
        conversationId: conv.id,
        courseId,
        studentId: user.id,
        role: "assistant",
        text: latestAssistant ? latestAssistant.text : result.explanation,
        example: result.example,
        mode: result.mode,
        inScope: true,
        answered: true,
        detectedTopicId: resolvedFollowUpTopicId,
        citations: detailedCitations,
      });
      const updatedHistory = [
        ...history,
        ...(savedStudent ? [savedStudent] : []),
        savedAssistant,
      ].slice(-50);
      return {
        ...result,
        messageId: savedAssistant.id,
        history: updatedHistory,
      };
    }

    const enriched = result.updatedHistory.map((turn, idx, arr) => {
      if (idx === arr.length - 1 && turn.role === "assistant") {
        return {
          ...turn,
          id: `${messageId}-a`,
          answered: true,
          inScope: true,
          detectedTopicId: resolvedFollowUpTopicId,
          mode: result.mode,
          example: result.example,
          citations: result.citations,
          createdAt: new Date().toISOString(),
        };
      }
      if (idx === arr.length - 2 && turn.role === "student" && !turn.id) {
        return {
          ...turn,
          id: `${messageId}-q`,
          createdAt: new Date().toISOString(),
        };
      }
      return turn;
    });

    await adapters.repos.conversations.upsert(courseId, user.id, enriched);
    return {
      ...result,
      messageId: `${messageId}-a`,
      history: enriched,
    };
  }

  return {
    ...result,
    history,
  };
}

module.exports = {
  getCourseHistory,
  clearCourseHistory,
  askCourseAssistant,
  followUpCourseAssistant,
  validateAndSanitizeQuestion,
  stripUnsafeMarkup,
};
