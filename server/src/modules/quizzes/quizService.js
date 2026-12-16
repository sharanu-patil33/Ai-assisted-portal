// server/src/modules/quizzes/quizService.js
// Layer 3: Quiz & Question Bank domain service (FR-13, FR-14, FR-16)

const {
  ValidationError,
  AuthorizationError,
  NotFoundError,
} = require("../../models/domainErrors");
const { assertCourseAccess, findTopicInCourse } = require("../courses/courseService");
const { determineAdaptiveDifficulty } = require("../analytics/analyticsService");

const ALLOWED_DIFFICULTIES = new Set(["easy", "medium", "hard"]);

function validateGeneratedMcq(item, validChunkLookup, expectedDifficulty) {
  if (!item || typeof item !== "object") return null;
  const prompt = typeof item.prompt === "string" ? item.prompt.trim() : "";
  const explanation = typeof item.explanation === "string" ? item.explanation.trim() : "";
  const options = Array.isArray(item.options)
    ? item.options.map((o) => String(o ?? "").trim()).filter(Boolean)
    : [];
  const uniqueOpts = new Set(options.map((o) => o.toLowerCase()));
  const correctIndex = Number(item.correctIndex);

  if (!prompt || !explanation) return null;
  if (options.length !== 4 || uniqueOpts.size !== 4) return null;
  if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex > 3) return null;

  const sourceFile = typeof item.sourceFile === "string" ? item.sourceFile.trim() : "";
  const sourcePage = Number(item.sourcePage);
  const matchedChunk = validChunkLookup.get(`${sourceFile}::${sourcePage}`);
  if (!matchedChunk) return null;

  return {
    prompt,
    options,
    correctIndex,
    explanation,
    difficulty: expectedDifficulty,
    sourceFile: matchedChunk.fileName,
    sourcePage: matchedChunk.pageNumber,
    materialId: matchedChunk.materialId || null,
    materialVersion: matchedChunk.version || null,
  };
}

async function generateMcqsForTopic(
  { courseId, topicId, materialId = null, count = 3, difficulty = "medium" },
  user,
  adapters
) {
  const course = await assertCourseAccess(courseId, user, adapters.repos, {
    requireTeacherOwnership: true,
  });
  const topic = findTopicInCourse(course, topicId);
  if (!topic) {
    throw new ValidationError("Valid topicId for this course is required");
  }
  if (!ALLOWED_DIFFICULTIES.has(difficulty)) {
    throw new ValidationError('difficulty must be "easy", "medium", or "hard"');
  }
  const numQuestions = Math.min(Math.max(Number(count) || 3, 1), 10);

  let selectedMaterial = null;
  if (materialId) {
    selectedMaterial = await adapters.repos.materials.findById(materialId, courseId);
    if (
      !selectedMaterial ||
      selectedMaterial.active !== true ||
      selectedMaterial.approved === false ||
      selectedMaterial.deletedAt ||
      selectedMaterial.status !== "INDEXED"
    ) {
      throw new ValidationError(
        "Selected learning material must exist in this course, be active/approved, and be INDEXED"
      );
    }
    if (selectedMaterial.topicId !== topicId) {
      throw new ValidationError("Selected learning material does not match the chosen topic");
    }
  }

  const allActiveChunks = await adapters.repos.chunks.listByCourse(courseId, {
    activeOnly: true,
  });
  const courseChunks = allActiveChunks.filter(
    (c) =>
      c.topicId === topicId &&
      (!selectedMaterial || c.materialId === selectedMaterial.id)
  );

  if (courseChunks.length === 0) {
    throw new ValidationError(
      "No indexed, approved course material found for this topic. Upload and index material first."
    );
  }

  const existingQuestions = await adapters.repos.questions.listByCourse(courseId, {
    topicId,
  });
  const existingPrompts = existingQuestions.map((q) => q.prompt);

  const generated = await adapters.llmAdapter.generateMcqs({
    topicTitle: topic.title,
    chunks: courseChunks,
    count: numQuestions,
    difficulty,
    excludePrompts: existingPrompts,
  });

  if (!Array.isArray(generated) || generated.length === 0) {
    throw new ValidationError(
      "No valid grounded MCQs could be generated from the selected course material"
    );
  }

  const chunkMetaByFile = new Map(
    courseChunks.map((c) => [`${c.fileName}::${c.pageNumber}`, c])
  );
  const existingPromptSet = new Set(existingPrompts.map((p) => p.trim().toLowerCase()));
  const batchPromptSet = new Set();
  const validatedItems = [];

  for (const rawItem of generated) {
    const clean = validateGeneratedMcq(rawItem, chunkMetaByFile, difficulty);
    if (!clean) continue;
    const normPrompt = clean.prompt.toLowerCase();
    if (existingPromptSet.has(normPrompt) || batchPromptSet.has(normPrompt)) continue;
    batchPromptSet.add(normPrompt);
    validatedItems.push(clean);
  }

  if (validatedItems.length === 0) {
    throw new ValidationError(
      "Generated questions failed grounding, uniqueness, or 4-option validation rules"
    );
  }

  const now = new Date().toISOString();
  // Never auto-approve AI-generated questions (FR-14 / Section 7): always require teacher review
  const status = "PENDING_REVIEW";

  const saved = [];
  for (let idx = 0; idx < validatedItems.length; idx += 1) {
    const item = validatedItems[idx];
    const q = await adapters.repos.questions.create({
      ...(adapters.repos.driver === "mongo"
        ? {}
        : { id: `q-${Date.now()}-${idx}-${Math.floor(Math.random() * 1000)}` }),
      courseId,
      topicId,
      prompt: item.prompt,
      options: item.options,
      correctIndex: item.correctIndex,
      explanation: item.explanation,
      difficulty: item.difficulty,
      status,
      sourceFile: item.sourceFile,
      sourcePage: item.sourcePage,
      ...(item.materialId ? { materialId: item.materialId } : {}),
      ...(item.materialVersion ? { materialVersion: item.materialVersion } : {}),
      createdBy: user.id,
      createdAt: now,
    });
    saved.push(q);
  }

  await adapters.repos.auditLogs.create({
    ...(adapters.repos.driver === "mongo" ? {} : { id: `aud-${Date.now()}` }),
    action: "MCQS_GENERATED_PENDING_REVIEW",
    actorId: user.id,
    targetId: courseId,
    details: {
      courseId,
      topicId,
      materialId: selectedMaterial ? selectedMaterial.id : null,
      difficulty,
      generatedCount: saved.length,
    },
    createdAt: now,
  });

  return saved;
}

async function listQuestions({ courseId, topicId = null, status = null }, user, repos) {
  await assertCourseAccess(courseId, user, repos);
  const effectiveStatus = user.role === "Student" ? "APPROVED" : status;
  const items = await repos.questions.listByCourse(courseId, {
    topicId: topicId || null,
    status: effectiveStatus || null,
  });
  if (user.role === "Student") {
    return items.map(({ correctIndex, ...safe }) => safe);
  }
  return items;
}

async function reviewQuestion({ courseId, questionId, decision, edits = {} }, user, repos) {
  await assertCourseAccess(courseId, user, repos, { requireTeacherOwnership: true });
  const existing = await repos.questions.findById(questionId, courseId);
  if (!existing) {
    throw new NotFoundError("Question not found in this course");
  }

  const allowedDecisions = new Set(["APPROVE", "EDIT_AND_APPROVE", "REJECT"]);
  if (!allowedDecisions.has(decision)) {
    throw new ValidationError('decision must be "APPROVE", "EDIT_AND_APPROVE", or "REJECT"');
  }

  const patch = {
    reviewedBy: user.id,
    reviewedAt: new Date().toISOString(),
  };

  if (decision === "REJECT") {
    patch.status = "REJECTED";
  } else {
    patch.status = "APPROVED";
    if (decision === "EDIT_AND_APPROVE" && edits) {
      if (typeof edits.prompt === "string" && edits.prompt.trim()) {
        patch.prompt = edits.prompt.trim();
      }
      if (edits.options !== undefined) {
        const cleanedOpts = Array.isArray(edits.options)
          ? edits.options.map((o) => String(o ?? "").trim()).filter(Boolean)
          : [];
        if (cleanedOpts.length !== 4 || new Set(cleanedOpts.map((o) => o.toLowerCase())).size !== 4) {
          throw new ValidationError("Edited question must have 4 distinct non-empty options");
        }
        patch.options = cleanedOpts;
      }
      if (edits.correctIndex !== undefined) {
        const idx = Number(edits.correctIndex);
        if (!Number.isInteger(idx) || idx < 0 || idx > 3) {
          throw new ValidationError("correctIndex must be an integer between 0 and 3");
        }
        patch.correctIndex = idx;
      }
      if (typeof edits.explanation === "string" && edits.explanation.trim()) {
        patch.explanation = edits.explanation.trim();
      }
      if (ALLOWED_DIFFICULTIES.has(edits.difficulty)) {
        patch.difficulty = edits.difficulty;
      }
    }
  }

  const updated = await repos.questions.update(questionId, courseId, patch);
  await repos.auditLogs.create({
    ...(repos.driver === "mongo" ? {} : { id: `aud-${Date.now()}` }),
    action: `QUESTION_${decision}`,
    actorId: user.id,
    targetId: questionId,
    details: { courseId, status: updated.status },
    createdAt: new Date().toISOString(),
  });
  return updated;
}

async function buildQuizForStudent(
  { courseId, topicId = null, count = 5, difficulty = null, retryMissedOnly = false },
  user,
  repos
) {
  await assertCourseAccess(courseId, user, repos);
  if (user.role !== "Student" && user.role !== "Teacher" && user.role !== "Admin") {
    throw new AuthorizationError("Unauthorized role");
  }

  let pool = await repos.questions.listByCourse(courseId, {
    topicId: topicId || null,
    status: "APPROVED",
  });

  if (retryMissedOnly && user.role === "Student") {
    const attempts = await repos.attempts.listByStudentAndCourse(user.id, courseId);
    const missedIds = new Set();
    for (const att of attempts) {
      for (const ans of att.answers || []) {
        if (!ans.isCorrect) missedIds.add(ans.questionId);
      }
    }
    const missedPool = pool.filter((q) => missedIds.has(q.id));
    if (missedPool.length > 0) {
      pool = missedPool;
    }
  }

  if (difficulty && ALLOWED_DIFFICULTIES.has(difficulty)) {
    const diffMatches = pool.filter((q) => q.difficulty === difficulty);
    if (diffMatches.length > 0) {
      pool = diffMatches;
    }
  }

  const selected = pool.slice(0, Math.min(Math.max(Number(count) || 5, 1), 20));
  return selected.map((q) => ({
    id: q.id,
    courseId: q.courseId,
    topicId: q.topicId,
    prompt: q.prompt,
    options: q.options,
    difficulty: q.difficulty,
    sourceFile: q.sourceFile,
    sourcePage: q.sourcePage,
  }));
}

async function buildAdaptiveQuizForStudent(
  { courseId, topicId = null, count = 5, difficulty = null, retryMissedOnly = false },
  user,
  repos
) {
  await assertCourseAccess(courseId, user, repos);
  const adaptive = difficulty
    ? { difficulty, reason: "Selected manually" }
    : await determineAdaptiveDifficulty(
        { courseId, topicId, studentId: user.id },
        repos
      );

  const questions = await buildQuizForStudent(
    {
      courseId,
      topicId,
      count,
      difficulty: adaptive.difficulty,
      retryMissedOnly: Boolean(retryMissedOnly),
    },
    user,
    repos
  );

  return {
    difficulty: adaptive.difficulty,
    adaptiveReason: adaptive.reason,
    questions,
  };
}

module.exports = {
  generateMcqsForTopic,
  listQuestions,
  reviewQuestion,
  buildQuizForStudent,
  buildAdaptiveQuizForStudent,
};

