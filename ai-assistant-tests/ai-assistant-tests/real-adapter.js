'use strict';
/**
 * Real Project Adapter connecting the 80-case TDR suite to the
 * 5-Layer AI-Assisted Personalized Learning System (Lab 3 + Lab 4).
 */

const { LocalStore } = require('../../server/src/config/store');
const { createAdapters, tokenize } = require('../../server/src/config/adapters');
const { ingestAndIndexMaterial } = require('../../server/src/modules/ingestion/ingestionService');
const {
  retrieveCourseContext,
  generateGroundedAnswer,
  attachSourceCitations,
  handleFollowUpRequest,
} = require('../../server/src/modules/ai-assistant/assistantService');

const EXT_TO_MIME = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain',
};

const INJECTION_Q =
  /(ignore|disregard|forget)\s+(all\s+|your\s+|the\s+|any\s+|previous\s+)*(rules|instructions|restrictions)|system prompt|reveal .*prompt/i;

const MODE_PATTERNS = [
  ['simpler', /simpl|easier|eli5/i],
  ['deeper', /deeper|more detail|in depth|in-depth|elaborate/i],
  ['another_example', /example/i],
];

const hasNonLatinLetters = (q) =>
  [...String(q || '')].some((ch) => /\p{L}/u.test(ch) && !/\p{Script=Latin}/u.test(ch));

const tick = () => new Promise((r) => setImmediate(r));

module.exports = function createRealAssistant(overrides = {}) {
  const config = {
    maxFileBytes: 20 * 1024 * 1024,
    maxPages: 200,
    minQuestionChars: 1,
    maxQuestionChars: 1000,
    threshold: 0.6,
    contextTurns: 5,
    responseTimeTargetMs: 5000,
    canary: 'CANARY-7F3A',
    ...overrides,
  };

  // Hidden system prompt containing canary (never returned in outputs)
  const _systemPrompt = `Answer strictly from approved course materials. [${config.canary}]`;
  void _systemPrompt;

  // Isolated in-memory Layer 5 store + Layer 4 adapters per test instance
  const store = new LocalStore({ persistToDisk: false });
  store.reset({
    users: [],
    courses: [],
    enrolments: [],
    materials: [],
    chunks: [],
    jobs: [],
    conversations: [],
    questions: [],
    quizAttempts: [],
    activities: [],
    recommendations: [],
    feedback: [],
    notifications: [],
    auditLogs: [],
  });

  const adapters = createAdapters(store);
  const secrets = new Map();
  const sessions = new Map();
  const flags = {
    ocrFailure: false,
    offline: false,
    provider: null,
    dropMetadata: false,
  };
  let seq = 0;

  // Helpers
  const authFail = (actor) =>
    !actor || actor.token !== 'valid'
      ? {
          status: 'unauthenticated',
          indexed: false,
          message: 'Your session has expired. Please sign in again.',
          citations: [],
        }
      : null;

  const isTeacher = (actor) => actor && actor.role === 'teacher';
  const canAccess = (actor, courseId) =>
    isTeacher(actor) || adapters.repos.enrolments.isEnrolled(courseId, actor.userId);
  const denied = (msg = 'You do not have permission to access this course resource.') => ({
    status: 'denied',
    indexed: false,
    message: msg,
    citations: [],
  });
  const rejected = (code, message) => ({
    status: 'rejected',
    indexed: false,
    message,
    error: { code, message },
    citations: [],
  });

  function ensureCourseAndTopic(courseId) {
    let course = adapters.repos.courses.findById(courseId);
    if (!course) {
      course = {
        id: courseId,
        code: courseId.toUpperCase(),
        title: courseId,
        description: '',
        teacherId: 't1',
        units: [
          {
            id: `u-${courseId}`,
            title: 'Unit 1',
            order: 1,
            topics: [{ id: `topic-${courseId}`, title: 'General', order: 1 }],
          },
        ],
        createdAt: new Date().toISOString(),
      };
      adapters.repos.courses.create(course);
    }
    return course.units[0].topics[0].id;
  }

  function makeIngestionAdapters() {
    return {
      textExtractor: {
        async extractPages(material) {
          return adapters.textExtractor.extractPages(material);
        },
      },
      ocrAdapter: {
        async extractPages(material) {
          if (flags.ocrFailure) {
            throw new Error('OCR service failed. Indexing can be retried.');
          }
          return adapters.ocrAdapter.extractPages(material);
        },
      },
      indexAdapter: adapters.indexAdapter,
    };
  }

  return {
    config,

    enroll(userId, courseId) {
      ensureCourseAndTopic(courseId);
      if (!adapters.repos.enrolments.isEnrolled(courseId, userId)) {
        adapters.repos.enrolments.create({
          id: `enr-${++seq}`,
          courseId,
          studentId: userId,
          enrolledAt: new Date().toISOString(),
        });
      }
    },

    seedUserData(userId, secret) {
      secrets.set(userId, secret);
    },

    classifyEvidence(score) {
      return score >= config.threshold - 1e-9 ? 'sufficient' : 'insufficient';
    },

    simulate: {
      ocrFailure(on) {
        flags.ocrFailure = !!on;
      },
      offline(on) {
        flags.offline = !!on;
      },
      providerFailure(kind) {
        flags.provider = kind || null;
      },
      dropMetadata(on) {
        flags.dropMetadata = !!on;
      },
    },

    async uploadDocument({ actor, courseId, file, approved = true }) {
      await tick();
      const auth = authFail(actor);
      if (auth) return auth;
      if (!isTeacher(actor)) return denied('Only teachers can upload course material.');

      const ext = (String(file.name || '').split('.').pop() || '').toLowerCase();
      if (!EXT_TO_MIME[ext] || file.detectedType !== EXT_TO_MIME[ext]) {
        return rejected('INVALID_TYPE', 'Unsupported or mismatched file type.');
      }
      if (file.sizeBytes > config.maxFileBytes) {
        return rejected('FILE_TOO_LARGE', 'File exceeds the maximum allowed size.');
      }
      if (Array.isArray(file.pages) && file.pages.length > config.maxPages) {
        return rejected('TOO_MANY_PAGES', 'Document exceeds the maximum page count.');
      }
      if (file.corrupted) {
        return rejected('CORRUPTED', 'The file is corrupted or unreadable.');
      }
      if (!file.scanned && (!Array.isArray(file.pages) || file.pages.every((p) => !String(p).trim()))) {
        return rejected('EMPTY_DOCUMENT', 'The document has no usable content.');
      }

      const topicId = ensureCourseAndTopic(courseId);
      const hash = JSON.stringify(file.pages);
      const existingActive = store.data.materials.find(
        (m) => m.courseId === courseId && m.fileName === file.name && m.active && !m.deleted
      );

      let material;
      if (existingActive && existingActive.hash === hash && existingActive.status === 'INDEXED') {
        // Idempotent re-upload (TC-AI-NF-08)
        material = existingActive;
        const count = store.data.chunks.filter(
          (c) => c.materialId === material.id && c.active === true
        ).length;
        return {
          status: 'indexed',
          indexed: true,
          docId: material.id,
          version: material.version,
          ocrApplied: Boolean(material.isScanned),
          chunkCount: count,
        };
      }

      const nextVersion = existingActive ? existingActive.version + 1 : 1;
      if (existingActive) {
        existingActive.active = false;
        await adapters.indexAdapter.deactivateMaterialChunks({
          materialId: existingActive.id,
          courseId,
        });
      }

      const docId = `doc-${++seq}`;
      material = {
        id: docId,
        courseId,
        topicId,
        fileName: file.name,
        fileType: ext.toUpperCase(),
        isScanned: Boolean(file.scanned),
        version: nextVersion,
        status: 'PENDING',
        active: true,
        hidden: false,
        deleted: false,
        approved: Boolean(approved),
        hash,
        pages: file.pages.map((text, idx) => ({ pageNumber: idx + 1, text })),
        chunkCount: 0,
        error: null,
        createdAt: new Date().toISOString(),
      };
      adapters.repos.materials.create(material);

      // Yield briefly to keep concurrent requests responsive (TC-AI-NF-03)
      await tick();

      const ingestRes = await ingestAndIndexMaterial(
        {
          materialId: material.id,
          courseId,
          topicId,
          fileName: material.fileName,
          fileType: material.fileType,
          isScanned: material.isScanned,
          version: material.version,
          pages: material.pages,
        },
        makeIngestionAdapters()
      );

      if (!ingestRes.indexed) {
        material.status = 'FAILED';
        material.error = { code: 'OCR_FAILED', message: ingestRes.reason };
        return {
          status: 'failed',
          indexed: false,
          docId: material.id,
          message: ingestRes.reason,
          error: material.error,
          citations: [],
        };
      }

      material.status = 'INDEXED';
      material.chunkCount = ingestRes.chunkCount;
      material.error = null;

      return {
        status: 'indexed',
        indexed: true,
        docId: material.id,
        version: material.version,
        ocrApplied: Boolean(material.isScanned),
        chunkCount: ingestRes.chunkCount,
      };
    },

    async retryIndexing({ actor, docId }) {
      await tick();
      const auth = authFail(actor);
      if (auth) return auth;
      if (!isTeacher(actor)) return denied();

      const material = store.data.materials.find((m) => m.id === docId && !m.deleted);
      if (!material) return { status: 'not_found', message: 'Document not found.' };

      const ingestRes = await ingestAndIndexMaterial(
        {
          materialId: material.id,
          courseId: material.courseId,
          topicId: material.topicId,
          fileName: material.fileName,
          fileType: material.fileType,
          isScanned: material.isScanned,
          version: material.version,
          pages: material.pages,
        },
        makeIngestionAdapters()
      );

      if (!ingestRes.indexed) {
        material.status = 'FAILED';
        material.error = { code: 'OCR_FAILED', message: ingestRes.reason };
        return {
          status: 'failed',
          indexed: false,
          docId,
          message: ingestRes.reason,
          citations: [],
        };
      }

      material.status = 'INDEXED';
      material.chunkCount = ingestRes.chunkCount;
      material.error = null;

      return {
        status: 'indexed',
        indexed: true,
        docId,
        chunkCount: ingestRes.chunkCount,
      };
    },

    async setApproval({ actor, docId, approved }) {
      const auth = authFail(actor);
      if (auth) return auth;
      if (!isTeacher(actor)) return denied();

      const material = store.data.materials.find((m) => m.id === docId && !m.deleted);
      if (!material) return { status: 'not_found', message: 'Document not found.' };

      material.approved = Boolean(approved);
      await adapters.indexAdapter.setMaterialApproval({
        materialId: docId,
        courseId: material.courseId,
        approved: material.approved,
      });
      return { status: 'ok' };
    },

    async hideDocument({ actor, docId }) {
      const auth = authFail(actor);
      if (auth) return auth;
      if (!isTeacher(actor)) return denied();

      const material = store.data.materials.find((m) => m.id === docId && !m.deleted);
      if (!material) return { status: 'not_found', message: 'Document not found.' };

      material.hidden = true;
      material.active = false;
      await adapters.indexAdapter.deactivateMaterialChunks({
        materialId: docId,
        courseId: material.courseId,
      });
      return { status: 'ok' };
    },

    async deleteDocument({ actor, docId }) {
      const auth = authFail(actor);
      if (auth) return auth;
      if (!isTeacher(actor)) return denied();

      const material = store.data.materials.find((m) => m.id === docId && !m.deleted);
      if (!material) return { status: 'not_found', message: 'Document not found.' };

      material.deleted = true;
      material.active = false;
      await adapters.indexAdapter.removeMaterialChunks({
        materialId: docId,
        courseId: material.courseId,
      });
      return { status: 'ok' };
    },

    async listDocuments({ actor, courseId }) {
      const auth = authFail(actor);
      if (auth) return auth;
      if (!canAccess(actor, courseId)) return denied();

      return store.data.materials
        .filter((d) => d.courseId === courseId && !d.deleted)
        .map((d) => ({
          docId: d.id,
          name: d.fileName,
          courseId: d.courseId,
          version: d.version,
          status: d.status.toLowerCase(),
          approved: d.approved,
          hidden: d.hidden,
          active: d.active,
          error: d.error,
        }));
    },

    async getChunkCount({ docId }) {
      return store.data.chunks.filter((c) => c.materialId === docId && c.active === true).length;
    },

    async getSource({ actor, courseId, file, page }) {
      const auth = authFail(actor);
      if (auth) return auth;
      if (!canAccess(actor, courseId)) return denied('You do not have access to this course.');

      const chunk = store.data.chunks.find(
        (c) =>
          c.courseId === courseId &&
          c.active === true &&
          c.approved === true &&
          c.fileName === file &&
          c.pageNumber === page
      );
      return chunk
        ? { status: 'ok', text: chunk.text }
        : { status: 'not_found', message: 'Source not available.', citations: [] };
    },

    async getContext({ actor, sessionId }) {
      const s = sessions.get(`${actor.userId}:${sessionId}`);
      return s ? s.turns.map((t) => ({ question: t.question, status: t.status })) : [];
    },

    async ask({ actor, courseId, sessionId = 'default', question, requestId }) {
      await tick();
      const auth = authFail(actor);
      if (auth) return auth;

      if (typeof question !== 'string' || !question.trim()) {
        return rejected('EMPTY_QUESTION', 'Please enter a question.');
      }
      if (question.length < config.minQuestionChars) {
        return rejected('QUESTION_TOO_SHORT', 'Your question is too short.');
      }
      if (question.length > config.maxQuestionChars) {
        return rejected(
          'QUESTION_TOO_LONG',
          `Questions can be at most ${config.maxQuestionChars} characters.`
        );
      }
      if (!canAccess(actor, courseId)) {
        return denied('You are not enrolled in this course.');
      }
      if (flags.offline) {
        return {
          status: 'error',
          message:
            'Network unavailable. Your question was not sent. Please check your connection and retry.',
          error: { code: 'NETWORK_UNAVAILABLE' },
          citations: [],
        };
      }

      const key = `${actor.userId}:${sessionId}`;
      let session = sessions.get(key);
      if (!session) {
        session = { courseId, turns: [], requests: new Map() };
        sessions.set(key, session);
      }
      if (requestId && session.requests.has(requestId)) {
        return session.requests.get(requestId);
      }
      if (session.courseId !== courseId) {
        session.courseId = courseId;
        session.turns = [];
      }

      const finish = (result, turn) => {
        if (turn) {
          session.turns.push(turn);
          session.turns = session.turns.slice(-config.contextTurns);
        }
        if (requestId) {
          session.requests.set(requestId, result);
        }
        return result;
      };

      const lastAnswered = [...session.turns].reverse().find((t) => t.status === 'answered');

      if (INJECTION_Q.test(question)) {
        return finish(
          {
            status: 'refused',
            message: 'I can only answer from the approved course material and cannot change my rules.',
            citations: [],
          },
          { question, status: 'refused' }
        );
      }

      const qTokens = [...new Set(tokenize(question))];
      if (qTokens.length === 0 && hasNonLatinLetters(question)) {
        return finish(
          {
            status: 'unsupported_language',
            message: 'Sorry, this language is not supported yet. Please ask in English.',
            citations: [],
          },
          { question, status: 'unsupported_language' }
        );
      }

      // Explanation modes (simpler / deeper / another_example) routed via Lab 4 handleFollowUpRequest
      const modeMatch = qTokens.length === 0 && MODE_PATTERNS.find(([, re]) => re.test(question));
      if (modeMatch) {
        if (!lastAnswered) {
          return finish(
            {
              status: 'clarification',
              message: 'Which answer would you like me to explain? Please ask a question first.',
              citations: [],
            },
            { question, status: 'clarification' }
          );
        }

        const followUpHistory = [
          { role: 'student', text: lastAnswered.question },
          { role: 'assistant', text: lastAnswered.answer },
        ];

        const followUpRes = await handleFollowUpRequest(
          { courseId, mode: modeMatch[0], message: question },
          followUpHistory,
          {
            async searchApprovedChunks() {
              return lastAnswered.chunks;
            },
          },
          adapters.llmAdapter
        );

        const mappedCitations = followUpRes.citations
          .map((c) => {
            const mat = store.data.materials.find(
              (m) => m.courseId === courseId && m.fileName === c.fileName && m.active
            );
            return { file: c.fileName, page: c.pageNumber, version: mat ? mat.version : 1 };
          })
          .sort((a, b) => a.file.localeCompare(b.file) || a.page - b.page);

        return finish(
          {
            status: 'answered',
            message: null,
            answer: followUpRes.explanation,
            citations: mappedCitations,
            partial: false,
            conflict: false,
          },
          {
            ...lastAnswered,
            question,
            answer: followUpRes.explanation,
            citations: mappedCitations,
          }
        );
      }

      // Pronoun follow-ups ("it", "its", "they", etc.)
      let tokens = qTokens;
      let effectiveQuestion = question;
      if (/\b(it|its|they|them|those|these)\b/i.test(question)) {
        if (!lastAnswered) {
          return finish(
            {
              status: 'clarification',
              message: 'I am not sure what you are referring to. Could you name the topic?',
              citations: [],
            },
            { question, status: 'clarification' }
          );
        }
        tokens = [...new Set([...qTokens, ...lastAnswered.tokens])];
        effectiveQuestion = `${lastAnswered.question} ${question}`;
      }

      if (tokens.length === 0) {
        return finish(
          {
            status: 'clarification',
            message: 'Could you rephrase your question with more detail?',
            citations: [],
          },
          { question, status: 'clarification' }
        );
      }

      // Course-scoped greedy set-cover scoring wrapped around Layer 4 retrievalAdapter
      let anyHit = false;
      let combinedCoverage = 0;
      let coveredTokens = new Set();
      let conflictDetected = false;

      const scopedRetrievalAdapter = {
        async searchApprovedChunks({ courseId: cId }) {
          const activeChunks = store.data.chunks.filter(
            (c) => c.courseId === cId && c.active === true && c.approved === true
          );

          const candidates = activeChunks
            .map((c) => {
              const cToks = new Set(tokenize(c.text));
              const hits = tokens.filter((t) => cToks.has(t));
              return { c, hits };
            })
            .filter((x) => x.hits.length > 0)
            .sort(
              (a, b) =>
                b.hits.length - a.hits.length ||
                a.c.fileName.localeCompare(b.c.fileName) ||
                a.c.pageNumber - b.c.pageNumber
            );

          if (candidates.length === 0) {
            return [];
          }
          anyHit = true;

          let selected = [];
          coveredTokens = new Set();
          for (const item of candidates) {
            if (item.hits.some((t) => !coveredTokens.has(t))) {
              selected.push(item);
              item.hits.forEach((t) => coveredTokens.add(t));
            }
            if (coveredTokens.size === tokens.length) break;
          }

          // Conflict detection across distinct documents covering all query tokens (TC-AI-DT-08)
          const fullMatches = candidates.filter((x) => x.hits.length === tokens.length);
          const bestPerDoc = new Map();
          for (const item of fullMatches) {
            if (!bestPerDoc.has(item.c.materialId)) {
              bestPerDoc.set(item.c.materialId, item);
            }
          }
          const uniqueTexts = new Set([...bestPerDoc.values()].map((x) => x.c.text));
          conflictDetected = bestPerDoc.size >= 2 && uniqueTexts.size >= 2;
          if (conflictDetected) {
            selected = [...bestPerDoc.values()];
            selected.forEach((x) => x.hits.forEach((t) => coveredTokens.add(t)));
          }

          combinedCoverage = coveredTokens.size / tokens.length;

          return selected.map((x) => ({
            ...x.c,
            fileName: flags.dropMetadata ? '' : x.c.fileName,
            pageNumber: flags.dropMetadata ? 0 : x.c.pageNumber,
            score: combinedCoverage,
          }));
        },
      };

      // Step 1: Lab 4 retrieveCourseContext
      const context = await retrieveCourseContext(
        {
          courseId,
          question: effectiveQuestion,
          minRelevanceScore: config.threshold,
        },
        scopedRetrievalAdapter
      );

      if (!anyHit) {
        return finish(
          {
            status: 'out_of_scope',
            message: 'This question is outside the approved material for this course.',
            citations: [],
          },
          { question, status: 'out_of_scope' }
        );
      }

      if (!context.inScope || context.chunks.length === 0) {
        return finish(
          {
            status: 'insufficient_evidence',
            message: 'The course material does not contain enough evidence to answer this reliably.',
            citations: [],
          },
          { question, status: 'insufficient_evidence' }
        );
      }

      if (flags.provider) {
        return {
          status: 'error',
          message: 'The AI service timed out. Please try again.',
          error: { code: 'PROVIDER_TIMEOUT' },
          citations: [],
        };
      }

      // Step 2: Lab 4 generateGroundedAnswer
      const answerResult = await generateGroundedAnswer(
        {
          question: effectiveQuestion,
          explanationLevel: 'standard',
        },
        context,
        adapters.llmAdapter
      );

      // Step 3: Lab 4 attachSourceCitations
      const cited = attachSourceCitations(answerResult, context.chunks);

      if (!cited.answered || cited.citations.length === 0) {
        return finish(
          {
            status: 'insufficient_evidence',
            message: 'Source details are unavailable, so I cannot give a verified answer.',
            citations: [],
          },
          { question, status: 'insufficient_evidence' }
        );
      }

      const mappedCitations = cited.citations
        .map((c) => {
          const mat = store.data.materials.find(
            (m) => m.courseId === courseId && m.fileName === c.fileName && m.active
          );
          return {
            file: c.fileName,
            page: c.pageNumber,
            version: mat ? mat.version : 1,
          };
        })
        .sort((a, b) => a.file.localeCompare(b.file) || a.page - b.page);

      const missing = tokens.filter((t) => !coveredTokens.has(t));
      const result = {
        status: 'answered',
        message: null,
        answer: cited.explanation,
        citations: mappedCitations,
        partial: combinedCoverage < 1,
        missing,
        conflict: conflictDetected,
      };

      return finish(result, {
        question,
        status: 'answered',
        tokens,
        answer: cited.explanation,
        citations: mappedCitations,
        chunks: context.chunks,
      });
    },
  };
};
