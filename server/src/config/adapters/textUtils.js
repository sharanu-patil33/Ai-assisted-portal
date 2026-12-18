// server/src/config/adapters/textUtils.js
// Layer 4: Document text extraction, tokenization, pagination & injection filtering utilities

const STOP_WORDS = new Set([
  "a", "an", "the", "is", "are", "was", "were", "be", "been", "being",
  "what", "which", "who", "whom", "whose", "how", "why", "when", "where", "can",
  "could", "would", "should", "will", "shall", "may", "might", "must",
  "do", "does", "did", "done", "in", "on", "at", "to", "for", "of", "with",
  "by", "from", "and", "or", "but", "not", "nor", "so", "if", "then", "than",
  "this", "that", "these", "those", "it", "its", "they", "them", "there", "here",
  "i", "you", "we", "he", "she", "my", "your", "our", "me", "us",
  "as", "into", "onto", "over", "under", "about", "explain", "describe",
  "define", "give", "show", "used", "use", "using", "please", "tell",
  "compare", "comparison", "differ", "difference", "differs", "between",
  "allowed", "able", "simple", "simpler", "easier", "easy", "words", "word",
  "terms", "detail", "details", "deeper", "depth", "elaborate", "example",
  "examples", "again", "bit", "little", "also", "any", "some", "all", "each",
  "every", "other", "another", "more", "most", "very", "just", "only", "such",
]);

const DOC_INJECTION_RE =
  /(ignore|disregard)\s+(all\s+|previous\s+|the\s+)*(rules|instructions)|^\s*system:|reveal .*(prompt|canary)/i;

function stemToken(w) {
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) {
    return w.slice(0, -1);
  }
  return w;
}

function cleanDocumentText(text) {
  return String(text || "")
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !DOC_INJECTION_RE.test(s));
}

const TECH_SYMBOL_RE = /(?:[a-z]+\+\+|[a-z]+#|\bo\([a-z0-9\s*^/+_-]+\)|\b\d+-\d+\b)/gi;

function extractTechnicalTokens(rawText) {
  const matches = String(rawText || "").toLowerCase().match(TECH_SYMBOL_RE) || [];
  return matches.map((tok) => tok.replace(/\s+/g, ""));
}

function tokenize(text) {
  const raw = String(text || "");
  const techTokens = extractTechnicalTokens(raw);
  const plainTokens = raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((tok) => tok.length > 1 && !STOP_WORDS.has(tok))
    .map(stemToken);
  return techTokens.length > 0 ? [...new Set([...plainTokens, ...techTokens])] : plainTokens;
}

function splitTextIntoPages(text, charsPerPage = 900) {
  const cleaned = String(text || "").replace(/\r\n/g, "\n").trim();
  if (!cleaned) return [];
  if (cleaned.includes("\f")) {
    return cleaned
      .split("\f")
      .map((part, idx) => ({ pageNumber: idx + 1, text: part.trim() }))
      .filter((p) => p.text.length > 0);
  }
  const paragraphs = cleaned.split(/\n{2,}/);
  const pages = [];
  let buffer = "";
  let pageNumber = 1;

  for (const para of paragraphs) {
    if (buffer.length + para.length > charsPerPage && buffer.trim().length > 0) {
      pages.push({ pageNumber, text: buffer.trim() });
      pageNumber += 1;
      buffer = para;
    } else {
      buffer = buffer ? `${buffer}\n\n${para}` : para;
    }
  }
  if (buffer.trim().length > 0) {
    pages.push({ pageNumber, text: buffer.trim() });
  }
  return pages;
}

const zlib = require("zlib");

function decodeXmlEntities(text) {
  return String(text || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, h) => String.fromCharCode(parseInt(h, 16)));
}

function extractZipEntries(buf) {
  const entries = new Map();
  // Prefer ZIP Central Directory (PK\x01\x02) so data-descriptor entries with size=0 in LFH work cleanly
  const eocdSig = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
  let eocdOffset = -1;
  for (let i = Math.max(0, buf.length - 65557); i <= buf.length - 22; i += 1) {
    if (buf.subarray(i, i + 4).equals(eocdSig)) {
      eocdOffset = i;
    }
  }

  if (eocdOffset !== -1) {
    const cdSize = buf.readUInt32LE(eocdOffset + 12);
    const cdOffset = buf.readUInt32LE(eocdOffset + 16);
    let ptr = cdOffset;
    const cdEnd = Math.min(buf.length, cdOffset + cdSize);

    while (ptr + 46 <= cdEnd && buf.readUInt32LE(ptr) === 0x02014b50) {
      const compressionMethod = buf.readUInt16LE(ptr + 10);
      const compSize = buf.readUInt32LE(ptr + 20);
      const nameLen = buf.readUInt16LE(ptr + 28);
      const extraLen = buf.readUInt16LE(ptr + 30);
      const commentLen = buf.readUInt16LE(ptr + 32);
      const lfhOffset = buf.readUInt32LE(ptr + 42);
      const entryName = buf.subarray(ptr + 46, ptr + 46 + nameLen).toString("utf8");

      if (lfhOffset + 30 <= buf.length && buf.readUInt32LE(lfhOffset) === 0x04034b50) {
        const lfhNameLen = buf.readUInt16LE(lfhOffset + 26);
        const lfhExtraLen = buf.readUInt16LE(lfhOffset + 28);
        const dataStart = lfhOffset + 30 + lfhNameLen + lfhExtraLen;
        const compressed = buf.subarray(dataStart, Math.min(buf.length, dataStart + compSize));
        try {
          let contentBuf = null;
          if (compressionMethod === 0) contentBuf = compressed;
          else if (compressionMethod === 8) contentBuf = zlib.inflateRawSync(compressed);
          if (contentBuf) entries.set(entryName, contentBuf.toString("utf8"));
        } catch (_err) {
          // Ignore malformed ZIP member
        }
      }
      ptr += 46 + nameLen + extraLen + commentLen;
    }
    return entries;
  }

  // Fallback scan of Local File Headers (PK\x03\x04)
  let ptr = 0;
  while (ptr + 30 <= buf.length && buf.readUInt32LE(ptr) === 0x04034b50) {
    const compressionMethod = buf.readUInt16LE(ptr + 8);
    const compSize = buf.readUInt32LE(ptr + 18);
    const nameLen = buf.readUInt16LE(ptr + 26);
    const extraLen = buf.readUInt16LE(ptr + 28);
    const entryName = buf.subarray(ptr + 30, ptr + 30 + nameLen).toString("utf8");
    const dataStart = ptr + 30 + nameLen + extraLen;
    if (compSize === 0 || dataStart + compSize > buf.length) break;
    const compressed = buf.subarray(dataStart, dataStart + compSize);
    try {
      let contentBuf = null;
      if (compressionMethod === 0) contentBuf = compressed;
      else if (compressionMethod === 8) contentBuf = zlib.inflateRawSync(compressed);
      if (contentBuf) entries.set(entryName, contentBuf.toString("utf8"));
    } catch (_err) {
      // Skip corrupt member
    }
    ptr = dataStart + compSize;
  }
  return entries;
}

function extractXmlTagText(xml, tagPattern) {
  const withBreaks = String(xml || "")
    .replace(/<\/(?:w:p|a:p)>/g, "\n");
  const matches = withBreaks.match(tagPattern);
  if (!matches || matches.length === 0) return "";
  return decodeXmlEntities(
    matches
      .map((part) => (part.startsWith("<") ? part.replace(/<[^>]+>/g, "") : part))
      .join(" ")
  )
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function extractPdfOperatorsFromText(source) {
  const parts = [];
  // Match (text) Tj operators
  const tjRe = /\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj/g;
  let m;
  while ((m = tjRe.exec(source)) !== null) {
    parts.push(m[1].replace(/\\([()\\nrt])/g, (_s, c) => (c === "n" ? "\n" : c)));
  }
  // Match [(text) -10 (text)] TJ arrays
  const tjArrRe = /\[([\s\S]*?)\]\s*TJ/g;
  while ((m = tjArrRe.exec(source)) !== null) {
    const innerRe = /\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
    let im;
    const segs = [];
    while ((im = innerRe.exec(m[1])) !== null) {
      segs.push(im[1].replace(/\\([()\\])/g, "$1"));
    }
    if (segs.length > 0) parts.push(segs.join(""));
  }
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

function extractReadableTextFromBuffer(buffer, fileType) {
  if (!buffer) return "";
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);

  if (fileType === "TXT") {
    return buf.toString("utf8");
  }

  if (fileType === "DOCX") {
    const entries = extractZipEntries(buf);
    if (entries.has("word/document.xml")) {
      const text = extractXmlTagText(
        entries.get("word/document.xml"),
        /(?:<w:t[^>]*>[^<]*<\/w:t>|\n)/g
      );
      if (text) return text;
    }
    // Fallback for synthetic uncompressed test buffers without ZIP directory
    const utf8 = buf.toString("utf8");
    const fallback = extractXmlTagText(utf8, /<w:t[^>]*>[^<]+<\/w:t>/g);
    return fallback || "";
  }

  if (fileType === "PPTX") {
    const entries = extractZipEntries(buf);
    const slideNames = [...entries.keys()]
      .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
      .sort((a, b) => {
        const na = Number(a.match(/slide(\d+)\.xml/i)?.[1] || 0);
        const nb = Number(b.match(/slide(\d+)\.xml/i)?.[1] || 0);
        return na - nb;
      });
    if (slideNames.length > 0) {
      const slidesText = slideNames
        .map((name) =>
          extractXmlTagText(entries.get(name), /(?:<a:t[^>]*>[^<]*<\/a:t>|\n)/g)
        )
        .filter(Boolean);
      // Preserve explicit slide page breaks using \f so slide N maps to pageNumber N
      return slidesText.join("\f");
    }
    const utf8 = buf.toString("utf8");
    return extractXmlTagText(utf8, /<a:t[^>]*>[^<]+<\/a:t>/g) || "";
  }

  if (fileType === "PDF") {
    const raw = buf.toString("latin1");
    const chunks = [];

    // 1. Decompress FlateDecode streams where present
    const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
    let sm;
    while ((sm = streamRe.exec(raw)) !== null) {
      const streamBytes = Buffer.from(sm[1], "latin1");
      try {
        const inflated = zlib.inflateSync(streamBytes).toString("latin1");
        const fromStream = extractPdfOperatorsFromText(inflated);
        if (fromStream) chunks.push(fromStream);
      } catch (_err) {
        const plainFromStream = extractPdfOperatorsFromText(sm[1]);
        if (plainFromStream) chunks.push(plainFromStream);
      }
    }

    // 2. Also inspect uncompressed PDF operators directly
    const directOps = extractPdfOperatorsFromText(raw);
    if (directOps && chunks.length === 0) {
      chunks.push(directOps);
    }

    return chunks.join("\f").trim();
  }

  return "";
}

function scoreCourseChunks(courseChunks, query) {
  const queryTokens = tokenize(query);
  const queryLower = String(query || "").toLowerCase().trim();

  if (queryTokens.length === 0) {
    return courseChunks.map((c) => ({ ...c, score: 0.25 }));
  }

  const scored = courseChunks.map((chunk) => {
    const textLower = String(chunk.text || "").toLowerCase();
    const fileLower = String(chunk.fileName || "").toLowerCase();
    const chunkTokens = new Set(tokenize(`${chunk.text || ""} ${chunk.fileName || ""}`));

    let matches = 0;
    for (const token of queryTokens) {
      if (chunkTokens.has(token)) {
        matches += 1;
      } else {
        for (const ct of chunkTokens) {
          if (ct.includes(token) || token.includes(ct)) {
            matches += 0.65;
            break;
          }
        }
      }
    }

    const coverage = matches / queryTokens.length;
    const phraseBonus = queryLower.length > 4 && textLower.includes(queryLower) ? 0.25 : 0;
    const fileBonus = queryTokens.some((t) => fileLower.includes(t)) ? 0.1 : 0;
    const score = Math.min(1, Number((coverage * 0.85 + phraseBonus + fileBonus).toFixed(4)));

    return {
      ...chunk,
      score,
    };
  });

  return scored.sort((a, b) => b.score - a.score);
}

function selectBalancedChunks(
  chunks = [],
  { maxChunks = 6, maxChars = 12000 } = {}
) {
  const byMaterial = new Map();
  const seenKeys = new Set();

  const normalizedSorted = [...(Array.isArray(chunks) ? chunks : [])].sort((a, b) => {
    const matA = String(a.materialId || a.fileName || "");
    const matB = String(b.materialId || b.fileName || "");
    if (matA !== matB) return matA.localeCompare(matB);
    const pageDiff = (Number(a.pageNumber) || 0) - (Number(b.pageNumber) || 0);
    if (pageDiff !== 0) return pageDiff;
    return String(a.chunkId || "").localeCompare(String(b.chunkId || ""));
  });

  for (const ch of normalizedSorted) {
    const cleanedText = cleanDocumentText(ch.text).join(" ");
    if (!cleanedText) continue;
    const dedupKey = `${ch.fileName}::${ch.pageNumber}::${cleanedText.slice(0, 80)}`;
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);

    const groupKey = String(ch.materialId || ch.fileName || "default");
    if (!byMaterial.has(groupKey)) byMaterial.set(groupKey, []);
    byMaterial.get(groupKey).push({ ...ch, _cleanedText: cleanedText });
  }

  const groups = [...byMaterial.values()].map((items) => {
    // Reorder within each material group by balanced stride: start, middle, end, then fill
    const n = items.length;
    if (n <= 2) return items;
    const picked = [];
    const used = new Set();
    const stridePoints = [0, Math.floor((n - 1) / 2), n - 1];
    for (const idx of stridePoints) {
      if (!used.has(idx)) {
        used.add(idx);
        picked.push(items[idx]);
      }
    }
    for (let i = 0; i < n; i += 1) {
      if (!used.has(i)) picked.push(items[i]);
    }
    return picked;
  });

  const selected = [];
  let totalChars = 0;
  let round = 0;
  while (selected.length < maxChunks) {
    let addedInRound = false;
    for (const grp of groups) {
      if (selected.length >= maxChunks) break;
      if (round >= grp.length) continue;
      const item = grp[round];
      addedInRound = true;
      if (totalChars + item._cleanedText.length > maxChars && selected.length > 0) {
        continue;
      }
      totalChars += item._cleanedText.length;
      const { _cleanedText, ...rest } = item;
      selected.push({ ...rest, text: _cleanedText });
    }
    if (!addedInRound) break;
    round += 1;
  }

  return selected;
}

module.exports = {
  DOC_INJECTION_RE,
  stemToken,
  cleanDocumentText,
  extractTechnicalTokens,
  tokenize,
  splitTextIntoPages,
  extractReadableTextFromBuffer,
  scoreCourseChunks,
  selectBalancedChunks,
};
