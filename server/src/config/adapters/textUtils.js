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

function tokenize(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((tok) => tok.length > 1 && !STOP_WORDS.has(tok))
    .map(stemToken);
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

function extractReadableTextFromBuffer(buffer, fileType) {
  if (!buffer) return "";
  const raw = Buffer.isBuffer(buffer) ? buffer.toString("latin1") : String(buffer);

  if (fileType === "TXT") {
    return Buffer.isBuffer(buffer) ? buffer.toString("utf8") : String(buffer);
  }

  if (fileType === "DOCX" || fileType === "PPTX") {
    const utf8 = Buffer.isBuffer(buffer) ? buffer.toString("utf8") : String(buffer);
    const xmlMatches = utf8.match(/<(?:w:t|a:t)[^>]*>([^<]+)<\/(?:w:t|a:t)>/g);
    if (xmlMatches && xmlMatches.length > 0) {
      return xmlMatches
        .map((tag) => tag.replace(/<[^>]+>/g, ""))
        .join(" ")
        .trim();
    }
    return utf8.replace(/[^\x20-\x7E\n]/g, " ").replace(/\s+/g, " ").trim();
  }

  if (fileType === "PDF") {
    const tjMatches = [];
    const regex = /\(([^()]{3,240})\)\s*Tj/g;
    let m;
    while ((m = regex.exec(raw)) !== null) {
      tjMatches.push(m[1].replace(/\\([()\\])/g, "$1"));
    }
    if (tjMatches.length > 0) {
      return tjMatches.join(" ").trim();
    }
    const printable = raw
      .replace(/[^\x20-\x7E\n]/g, " ")
      .split("\n")
      .map((l) => l.trim())
      .filter(
        (l) =>
          l.length > 12 &&
          !/^(%PDF|obj|endobj|stream|endstream|xref|trailer|startxref|<<|>>|\/\w+)/.test(l)
      );
    return printable.join("\n").trim();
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

module.exports = {
  DOC_INJECTION_RE,
  stemToken,
  cleanDocumentText,
  tokenize,
  splitTextIntoPages,
  extractReadableTextFromBuffer,
  scoreCourseChunks,
};
