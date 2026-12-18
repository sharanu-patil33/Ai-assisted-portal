// client/src/services/errorMessages.js
// Layer 1 Centralized Error Normalization & User-Friendly Message Mapping
// Ensures technical exceptions, stack traces, DB/AI details, and raw HTTP codes never reach the UI.

const TECHNICAL_PATTERNS = [
  /MongoServerError/i,
  /MongoNetwork/i,
  /MongoSelection/i,
  /Mongoose/i,
  /\bCastError\b/i,
  /\bTypeError\b/,
  /\bReferenceError\b/,
  /\bSyntaxError\b/,
  /\bRangeError\b/,
  /\bECONNREFUSED\b/i,
  /\bECONNRESET\b/i,
  /\bETIMEDOUT\b/i,
  /\bENOTFOUND\b/i,
  /Failed to fetch/i,
  /NetworkError when attempting to fetch/i,
  /Load failed/i,
  /Request failed with status/i,
  /Request failed \(\d+\)/i,
  /Internal Server Error/i,
  /Bad Gateway/i,
  /Service Unavailable/i,
  /Gateway Timeout/i,
  /GEMINI_API_KEY/i,
  /AUTH_SECRET/i,
  /MONGODB_URI/i,
  /MONGO_URI/i,
  /<!DOCTYPE/i,
  /<html/i,
  /\bat\s+\S+\s+\(/,
  /[A-Za-z]:\\/,
  /\/node_modules\//i,
];

const CODE_MESSAGES = {
  STUDENT_NOT_FOUND: "Student not found. Please check the student details.",
  TEACHER_NOT_FOUND: "Teacher account not found.",
  USER_NOT_FOUND: "Account not found. Please check the details.",
  INVALID_CREDENTIALS: "Invalid email or password.",
  SESSION_EXPIRED: "Your session has expired. Please log in again.",
  SESSION_INVALID: "Your session has expired. Please log in again.",
  AUTHENTICATION_REQUIRED: "Please log in to continue.",
  AUTHENTICATION_ERROR: "Your session has expired. Please log in again.",
  ACCOUNT_UNAVAILABLE: "Your account is currently unavailable. Please contact an administrator.",
  UNAUTHORIZED_ACCESS: "You don't have permission to perform this action.",
  AUTHORIZATION_ERROR: "You don't have permission to perform this action.",
  COURSE_NOT_FOUND: "The requested course could not be found.",
  NOT_ENROLLED: "You are not enrolled in this course.",
  ROUTE_NOT_FOUND: "The requested resource could not be found.",
  MATERIAL_NOT_FOUND: "The requested learning material could not be found.",
  NO_APPROVED_MATERIAL: "No approved learning material is available for this topic yet.",
  NO_APPROVED_QUESTIONS: "No approved quiz questions are available for this selection yet.",
  UNSUPPORTED_FILE_TYPE:
    "This file format is not supported. Please upload a PDF, DOCX, PPTX, or TXT file.",
  INVALID_FILE_FORMAT:
    "The selected file appears invalid or corrupted. Please choose another file.",
  FILE_TOO_LARGE: "The uploaded file exceeds the allowed size limit.",
  FILE_UPLOAD_FAILED: "We couldn't upload your file. Please try again.",
  FILE_UPLOAD_ERROR: "We couldn't upload your file. Please try again.",
  QUIZ_GENERATION_FAILED:
    "Quiz generation failed. Unable to create questions from the current material.",
  AI_SERVICE_UNAVAILABLE: "AI service is temporarily unavailable. Please try again later.",
  AI_TIMEOUT: "The AI request took too long. Please try again.",
  DATABASE_UNAVAILABLE:
    "We're temporarily unable to access the application data. Please try again shortly.",
  DATABASE_TIMEOUT:
    "We're temporarily unable to access the application data. Please try again shortly.",
  DUPLICATE_RECORD: "This record already exists. Please check for duplicates.",
  RATE_LIMIT_EXCEEDED: "Too many requests right now. Please wait a moment and try again.",
  INVALID_JSON: "Invalid request data. Please check your input and try again.",
  INVALID_IDENTIFIER: "The selected item could not be verified. Please refresh and try again.",
  OUT_OF_SCOPE: "No relevant course content was found for this question.",
  NETWORK_ERROR: "Unable to connect to the server. Check your internet connection.",
  REQUEST_TIMEOUT: "The request took too long. Please try again.",
  SERVICE_UNAVAILABLE: "The service is temporarily unavailable. Please try again later.",
  INTERNAL_ERROR: "Something went wrong. Please try again.",
};

const CONTEXT_FALLBACKS = {
  auth: "Unable to complete sign-in. Please verify your credentials and try again.",
  student: "Unable to retrieve student information right now.",
  teacher: "Unable to update teacher or class details right now.",
  course: "Unable to load or update course information right now.",
  material_upload: "We couldn't upload your file. Please try again.",
  material_process: "We couldn't process this learning material. Please verify the file and re-upload.",
  material: "Unable to load learning materials right now.",
  chatbot: "Unable to generate a response right now. Please try again.",
  quiz_generate: "Quiz generation failed. Please ensure approved material is indexed first.",
  quiz_submit: "Unable to submit your quiz right now. Please try again.",
  quiz: "Quiz data could not be retrieved right now.",
  analytics: "Unable to load learning analytics right now.",
  feedback: "Unable to process feedback right now.",
  notifications: "Unable to update notifications right now.",
  admin: "Unable to complete the administration request right now.",
  general: "Something went wrong. Please try again.",
};

export class ApiError extends Error {
  constructor({
    message,
    code = "API_ERROR",
    reasonCode = "API_ERROR",
    status = 500,
    requestId = null,
    isNetworkError = false,
  }) {
    super(message);
    this.name = "ApiError";
    this.userMessage = message;
    this.code = code;
    this.reasonCode = reasonCode;
    this.status = status;
    this.requestId = requestId;
    this.isNetworkError = isNetworkError;
  }
}

export function inferContextFromPath(path = "") {
  const p = String(path || "").toLowerCase();
  if (p.includes("/auth/")) return "auth";
  if (p.includes("/courses/")) return "course";
  if (p.includes("/materials/") && p.includes("/upload")) return "material_upload";
  if (p.includes("/materials/")) return "material";
  if (p.includes("/ai-assistant/")) return "chatbot";
  if (p.includes("/quizzes/") && p.includes("/generate")) return "quiz_generate";
  if (p.includes("/quizzes/")) return "quiz";
  if (p.includes("/assessment/") && p.includes("/submit")) return "quiz_submit";
  if (p.includes("/assessment/")) return "quiz";
  if (p.includes("/analytics/")) return "analytics";
  if (p.includes("/feedback/")) return "feedback";
  if (p.includes("/notifications")) return "notifications";
  if (p.includes("/recommendations")) return "analytics";
  return "general";
}

export function isTechnicalErrorMessage(msg) {
  if (!msg || typeof msg !== "string") return false;
  const trimmed = msg.trim();
  if (!trimmed) return false;
  return TECHNICAL_PATTERNS.some((re) => re.test(trimmed));
}

export function statusDefaultMessage(status, context = "general") {
  if (status === 401) return CODE_MESSAGES.SESSION_EXPIRED;
  if (status === 403) return CODE_MESSAGES.UNAUTHORIZED_ACCESS;
  if (status === 404) {
    if (context === "course") return CODE_MESSAGES.COURSE_NOT_FOUND;
    if (context === "material" || context === "material_upload") {
      return CODE_MESSAGES.MATERIAL_NOT_FOUND;
    }
    if (context === "student") return CODE_MESSAGES.STUDENT_NOT_FOUND;
    if (context === "teacher") return CODE_MESSAGES.TEACHER_NOT_FOUND;
    return "The requested resource could not be found.";
  }
  if (status === 409) {
    if (context === "auth") return "An account with this email already exists.";
    if (context === "course") return "A course with this code already exists.";
    if (context === "quiz_submit") return "This quiz attempt has already been submitted.";
    return CODE_MESSAGES.DUPLICATE_RECORD;
  }
  if (status === 413) return CODE_MESSAGES.FILE_TOO_LARGE;
  if (status === 422) return CODE_MESSAGES.OUT_OF_SCOPE;
  if (status === 429) return CODE_MESSAGES.RATE_LIMIT_EXCEEDED;
  if (status === 504) {
    if (context === "chatbot" || context === "quiz_generate") {
      return CODE_MESSAGES.AI_TIMEOUT;
    }
    return "The request took too long. Please try again later.";
  }
  if (status === 502 || status === 503) {
    if (context === "chatbot" || context === "quiz_generate") {
      return CODE_MESSAGES.AI_SERVICE_UNAVAILABLE;
    }
    return "The service is temporarily unavailable. Please try again later.";
  }
  if (status >= 500) {
    return CODE_MESSAGES.INTERNAL_ERROR;
  }
  if (status === 400) {
    if (context === "material_upload") return CODE_MESSAGES.FILE_UPLOAD_FAILED;
    if (context === "quiz_generate") return CODE_MESSAGES.QUIZ_GENERATION_FAILED;
    return "Please check your input and try again.";
  }
  return CONTEXT_FALLBACKS[context] || CONTEXT_FALLBACKS.general;
}

export function normalizeApiError(
  { status = 500, data = null, code = null, reasonCode = null, rawMessage = "", requestId = null } = {},
  context = "general"
) {
  const payloadErr = data && data.error && typeof data.error === "object" ? data.error : null;
  const resolvedReason =
    reasonCode ||
    (payloadErr && payloadErr.reasonCode) ||
    (data && data.code) ||
    code ||
    (payloadErr && payloadErr.code) ||
    null;
  const resolvedCode =
    code ||
    (payloadErr && payloadErr.code) ||
    (data && data.code) ||
    (status >= 500 ? "INTERNAL_ERROR" : "API_ERROR");

  const candidateMsg = String(
    (payloadErr && payloadErr.message) ||
      (data && typeof data.message === "string" ? data.message : "") ||
      rawMessage ||
      ""
  ).trim();

  // 1. Always use exact friendly mapping when reasonCode/code is a known mapped taxonomy code
  if (resolvedReason && CODE_MESSAGES[resolvedReason]) {
    return {
      code: resolvedCode,
      reasonCode: resolvedReason,
      status,
      requestId: requestId || (data && data.requestId) || (payloadErr && payloadErr.requestId) || null,
      message: CODE_MESSAGES[resolvedReason],
    };
  }

  // 2. Preserve clean, non-technical 4xx domain messages (e.g. password rule or prerequisite DAG guidance)
  if (status >= 400 && status < 500 && candidateMsg && !isTechnicalErrorMessage(candidateMsg)) {
    return {
      code: resolvedCode,
      reasonCode: resolvedReason || resolvedCode,
      status,
      requestId: requestId || (data && data.requestId) || (payloadErr && payloadErr.requestId) || null,
      message: candidateMsg,
    };
  }

  // 3. Otherwise fall back to context & status-specific friendly messages (never expose raw 5xx/technical strings)
  return {
    code: resolvedCode,
    reasonCode: resolvedReason || resolvedCode,
    status,
    requestId: requestId || (data && data.requestId) || (payloadErr && payloadErr.requestId) || null,
    message: statusDefaultMessage(status, context),
  };
}

export function getFriendlyErrorMessage(err, context = "general") {
  if (!err) return CONTEXT_FALLBACKS[context] || CONTEXT_FALLBACKS.general;

  if (err instanceof ApiError && err.userMessage && !isTechnicalErrorMessage(err.userMessage)) {
    return err.userMessage;
  }

  if (typeof err === "string") {
    const trimmed = err.trim();
    if (!trimmed) return CONTEXT_FALLBACKS[context] || CONTEXT_FALLBACKS.general;
    if (!isTechnicalErrorMessage(trimmed)) return trimmed;
    return CONTEXT_FALLBACKS[context] || CONTEXT_FALLBACKS.general;
  }

  if (typeof err === "object") {
    // Handle network errors thrown directly by fetch/AbortController
    if (err.name === "AbortError") {
      return context === "chatbot" || context === "quiz_generate"
        ? CODE_MESSAGES.AI_TIMEOUT
        : CODE_MESSAGES.REQUEST_TIMEOUT;
    }
    if (
      err.isNetworkError ||
      /Failed to fetch|NetworkError|Load failed|ECONNREFUSED/i.test(String(err.message || ""))
    ) {
      return CODE_MESSAGES.NETWORK_ERROR;
    }

    // Handle Axios-like objects if ever encountered
    if (err.response && typeof err.response === "object") {
      return normalizeApiError(
        {
          status: Number(err.response.status) || 500,
          data: err.response.data && typeof err.response.data === "object" ? err.response.data : null,
          rawMessage: typeof err.message === "string" ? err.message : "",
        },
        context
      ).message;
    }

    if (err.reasonCode || err.code || err.status) {
      return normalizeApiError(
        {
          status: Number(err.status) || 500,
          code: err.code || null,
          reasonCode: err.reasonCode || null,
          rawMessage: typeof err.message === "string" ? err.message : "",
          requestId: err.requestId || null,
        },
        context
      ).message;
    }

    if (typeof err.message === "string" && err.message.trim() && !isTechnicalErrorMessage(err.message)) {
      return err.message.trim();
    }
  }

  return CONTEXT_FALLBACKS[context] || CONTEXT_FALLBACKS.general;
}
