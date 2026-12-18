// client/src/services/apiClient.js
// Layer 1 -> Layer 2 HTTP transport helper with centralized error normalization (no business logic)

import {
  ApiError,
  getFriendlyErrorMessage,
  inferContextFromPath,
  normalizeApiError,
} from "./errorMessages.js";

const TOKEN_KEY = "ai_learning_token";

export { ApiError, getFriendlyErrorMessage, normalizeApiError };

export function getStoredToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export async function apiRequest(path, options = {}) {
  const token = getStoredToken();
  const isFormData = options.body instanceof FormData;
  const errorContext = options.context || inferContextFromPath(path);
  const headers = {
    ...(isFormData ? {} : { "Content-Type": "application/json" }),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };

  const timeoutMs = Number(options.timeoutMs) || 25000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response;
  try {
    response = await fetch(`/api${path}`, {
      ...options,
      headers,
      signal: options.signal || controller.signal,
    });
  } catch (err) {
    if (err && err.name === "AbortError") {
      const normalized = normalizeApiError(
        {
          status: 504,
          code: "REQUEST_TIMEOUT",
          reasonCode:
            errorContext === "chatbot" || errorContext === "quiz_generate"
              ? "AI_TIMEOUT"
              : "REQUEST_TIMEOUT",
        },
        errorContext
      );
      throw new ApiError({ ...normalized, isNetworkError: false });
    }
    throw new ApiError({
      status: 0,
      code: "NETWORK_ERROR",
      reasonCode: "NETWORK_ERROR",
      message: "Unable to connect to the server. Check your internet connection.",
      isNetworkError: true,
    });
  } finally {
    clearTimeout(timer);
  }

  const requestId = response.headers ? response.headers.get("X-Request-Id") : null;

  if (!response.ok) {
    let data = null;
    try {
      const text = await response.text();
      if (text) {
        data = JSON.parse(text);
      }
    } catch (_parseErr) {
      data = null;
    }
    const normalized = normalizeApiError(
      {
        status: response.status,
        data,
        requestId,
      },
      errorContext
    );
    throw new ApiError(normalized);
  }

  if (options.rawText) {
    return response.text();
  }

  try {
    const rawBody = await response.text();
    return rawBody ? JSON.parse(rawBody) : {};
  } catch (_err) {
    throw new ApiError({
      status: response.status,
      code: "INVALID_RESPONSE",
      reasonCode: "INTERNAL_ERROR",
      requestId,
      message: "Received an unexpected response from the server. Please try again.",
    });
  }
}
