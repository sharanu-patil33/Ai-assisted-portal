// server/src/config/adapters/ingestionAdapters.js
// Layer 4: Text Extraction, OCR, Index, Retrieval & LLM Integration Adapters (ADR-003, ADR-004, ADR-009)

const {
  cleanDocumentText,
  tokenize,
  splitTextIntoPages,
  extractReadableTextFromBuffer,
  scoreCourseChunks,
  selectBalancedChunks,
} = require("./textUtils");

function createIngestionAdapters(store) {
  const textExtractor = {
    async extractPages(material) {
      if (material.simulateFailure) {
        throw new Error("Simulated text extraction error");
      }
      if (Array.isArray(material.pages) && material.pages.length > 0) {
        return material.pages;
      }
      if (typeof material.contentText === "string" && material.contentText.trim().length > 0) {
        return splitTextIntoPages(material.contentText);
      }
      if (material.buffer) {
        const extracted = extractReadableTextFromBuffer(material.buffer, material.fileType);
        return splitTextIntoPages(extracted);
      }
      return [];
    },
  };

  const ocrAdapter = {
    async extractPages(material) {
      if (material.simulateFailure) {
        throw new Error("Simulated OCR engine error");
      }
      const maxTransientRetries = Number(material.transientOcrMaxRetries ?? 2);
      const retryDelays = Array.isArray(material.transientOcrDelaysMs)
        ? material.transientOcrDelaysMs
        : [500, 1500];

      // Optional transient engine hook retry policy (<= 2 transient retries, fast backoff; 0 retries for deterministic failures)
      if (typeof material.extractWithOcrEngine === "function") {
        let attempt = 0;
        while (true) {
          try {
            return await material.extractWithOcrEngine(material);
          } catch (err) {
            if (!err || !err.transient || attempt >= maxTransientRetries) {
              throw err;
            }
            const delay = retryDelays[Math.min(attempt, retryDelays.length - 1)] || 500;
            attempt += 1;
            await new Promise((resolve) => setTimeout(resolve, delay));
          }
        }
      }

      if (Array.isArray(material.ocrPages) && material.ocrPages.length > 0) {
        return material.ocrPages;
      }
      if (Array.isArray(material.pages) && material.pages.length > 0) {
        return material.pages;
      }
      if (typeof material.contentText === "string" && material.contentText.trim().length > 0) {
        return splitTextIntoPages(material.contentText);
      }
      if (material.buffer) {
        const extracted = extractReadableTextFromBuffer(material.buffer, "PDF");
        if (extracted) {
          return splitTextIntoPages(extracted);
        }
      }
      if (material.isScanned) {
        throw new Error(
          "OCR engine unavailable for scanned PDF: no approved external OCR provider is configured (SG-04 UNRESOLVED)."
        );
      }
      return [];
    },
  };

  const indexAdapter = {
    async upsertChunks(chunks) {
      if (!Array.isArray(chunks) || chunks.length === 0) return;
      const materialId = chunks[0].materialId;
      const courseId = chunks[0].courseId;
      const mat = store.data.materials.find(
        (m) => m.id === materialId && m.courseId === courseId
      );
      const isApproved = mat ? mat.approved !== false : true;

      for (const existing of store.data.chunks) {
        if (existing.materialId === materialId && existing.courseId === courseId) {
          existing.active = false;
        }
      }

      chunks.forEach((chunk, idx) => {
        store.data.chunks.push({
          ...chunk,
          chunkId: `${chunk.materialId}_v${chunk.version}_p${chunk.pageNumber}_${idx}`,
          approved: isApproved,
        });
      });

      store.save();
    },

    async deactivateMaterialChunks({ materialId, courseId }) {
      for (const chunk of store.data.chunks) {
        if (chunk.materialId === materialId && chunk.courseId === courseId) {
          chunk.active = false;
        }
      }
      store.save();
    },

    async removeMaterialChunks({ materialId, courseId }) {
      for (let i = store.data.chunks.length - 1; i >= 0; i--) {
        const c = store.data.chunks[i];
        if (c.materialId === materialId && c.courseId === courseId) {
          store.data.chunks.splice(i, 1);
        }
      }
      store.save();
    },

    async setMaterialApproval({ materialId, courseId, approved }) {
      for (const chunk of store.data.chunks) {
        if (chunk.materialId === materialId && chunk.courseId === courseId) {
          chunk.approved = Boolean(approved);
        }
      }
      store.save();
    },
  };

  const retrievalAdapter = {
    async searchApprovedChunks({ courseId, query }) {
      if (!courseId) return [];
      const courseChunks = store.data.chunks.filter(
        (c) => c.courseId === courseId && c.active === true && c.approved === true
      );
      return scoreCourseChunks(courseChunks, query);
    },
  };

  const llmAdapter = {
    async generateExplanation({ question, chunks, level }) {
      const sorted = [...chunks].sort((a, b) => (b.score || 0) - (a.score || 0));
      const selected = sorted.slice(0, 4);
      const usedChunkIds = selected.map((c) => c.chunkId);
      const qTokens = new Set(tokenize(question));

      const sentences = [];
      const perChunkParts = [];
      for (const chunk of selected) {
        const cleanSents = cleanDocumentText(chunk.text);
        const picked = cleanSents.filter((st) =>
          tokenize(st).some((t) => qTokens.has(t))
        );
        const chosen = picked.length > 0 ? picked : cleanSents.slice(0, 2);
        perChunkParts.push({ chunk, chosen });
        sentences.push(...chosen);
      }

      let explanation;
      if (level === "simple") {
        const concise = sentences.slice(0, 2).join(" ");
        explanation = `In simple terms: ${concise} (Grounded in ${selected[0].fileName}, p. ${selected[0].pageNumber}).`;
      } else if (level === "deep") {
        const detailed = perChunkParts
          .map(
            ({ chunk, chosen }) =>
              `• [${chunk.fileName}, Page ${chunk.pageNumber}] ${chosen.join(" ")}`
          )
          .join("\n");
        explanation = `Detailed analysis for "${question}":\n${detailed}`;
      } else {
        explanation = sentences.join(" ");
      }

      const exampleSentence =
        sentences.find((s) => /example|such as|ideal for|avoids|using|extends/i.test(s)) ||
        `Refer to ${selected[0].fileName} (Page ${selected[0].pageNumber}) for the worked concept: "${sentences[0] || ""}".`;

      return {
        explanation,
        example: exampleSentence,
        usedChunkIds,
      };
    },

    async generateFollowUp({ mode, message, history, chunks }) {
      const selected = chunks.slice(0, 4);
      const usedChunkIds = selected.map((c) => c.chunkId);
      const primary = selected[0];
      const sentences = selected.flatMap((c) => cleanDocumentText(c.text));

      let explanation = "";
      let example = null;

      if (mode === "simpler") {
        const firstSentence = sentences[0] || cleanDocumentText(primary.text).join(" ");
        explanation = `In simpler terms: ${firstSentence} (from ${primary.fileName}, p. ${primary.pageNumber}).`;
        example = `Quick illustration: ${sentences[1] || firstSentence}`;
      } else if (mode === "deeper") {
        const detailed = selected
          .map((c) => `• (${c.fileName}, p. ${c.pageNumber}) ${cleanDocumentText(c.text).join(" ")}`)
          .join("\n");
        explanation = `In deeper technical detail:\n${detailed}`;
        example = `Applied context from ${primary.fileName}: ${sentences[sentences.length - 1] || ""}`;
      } else if (mode === "another_example") {
        const alt = selected[1] || primary;
        const altText = cleanDocumentText(alt.text).join(" ");
        explanation = `Here is another grounded example from ${alt.fileName} (Page ${alt.pageNumber}): ${altText}`;
        example = `Example scenario: ${altText}`;
      } else {
        explanation = `Regarding "${message}": ${sentences.slice(0, 4).join(" ")}`;
        example = sentences[1] ? `Supporting detail: ${sentences[1]}` : null;
      }

      return {
        explanation,
        example,
        usedChunkIds,
      };
    },

    async generateMcqs({ topicTitle, chunks, count = 3, difficulty = "medium", excludePrompts = [] }) {
      const excluded = new Set(excludePrompts.map((p) => p.toLowerCase()));
      const generated = [];
      const balancedChunks = selectBalancedChunks(chunks, {
        maxChunks: Math.max(6, (chunks || []).length),
        maxChars: 36000,
      });

      const templates = balancedChunks.map((chunk) => {
        const sentences = chunk.text
          .split(/(?<=[.!?])\s+/)
          .map((s) => s.trim())
          .filter((s) => s.length > 20);
        return { chunk, sentences };
      });

      let idx = 0;
      let sentenceCursor = 0;
      while (generated.length < count) {
        let progressed = false;
        for (const { chunk, sentences } of templates) {
          if (generated.length >= count) break;
          if (sentenceCursor >= sentences.length) continue;
          const sentence = sentences[sentenceCursor];
          progressed = true;

          const prompt = `Based on "${topicTitle}" (${chunk.fileName}, p. ${chunk.pageNumber}), which statement is accurate?`;
          const specificPrompt =
            idx === 0
              ? prompt
              : `In ${topicTitle} (Ref: ${chunk.fileName}, p. ${chunk.pageNumber}, Q${idx + 1}), which concept applies directly?`;
          idx += 1;

          if (excluded.has(specificPrompt.toLowerCase())) continue;

          generated.push({
            prompt: specificPrompt,
            options: [
              sentence,
              `It bypasses ${topicTitle} rules completely without validation`,
              `It is strictly prohibited in all ${topicTitle} implementations`,
              `It only applies to unindexed external modules`,
            ],
            correctIndex: 0,
            explanation: `Verified from ${chunk.fileName} (Page ${chunk.pageNumber}): ${sentence}`,
            difficulty,
            sourceFile: chunk.fileName,
            sourcePage: chunk.pageNumber,
          });
        }
        if (!progressed) break;
        sentenceCursor += 1;
      }

      return generated;
    },
  };

  return {
    textExtractor,
    ocrAdapter,
    indexAdapter,
    retrievalAdapter,
    llmAdapter,
  };
}

module.exports = { createIngestionAdapters };
