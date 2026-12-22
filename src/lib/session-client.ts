"use client";

const SESSION_STORAGE_KEY = "jarvis_session_token";
let memoryToken: string | null = null;

export function getSessionToken(): string | null {
  if (memoryToken) return memoryToken;
  if (typeof window === "undefined") return null;
  try {
    const stored = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (stored && stored.trim()) {
      memoryToken = stored.trim();
      return memoryToken;
    }
  } catch {
    // Storage may be blocked inside restricted or third-party iframes.
  }
  try {
    const stored = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (stored && stored.trim()) {
      memoryToken = stored.trim();
      return memoryToken;
    }
  } catch {
    // Ignore storage access errors.
  }
  return null;
}

export function setSessionToken(token: string | null) {
  memoryToken = token && token.trim() ? token.trim() : null;
  if (typeof window === "undefined") return;
  try {
    if (memoryToken) {
      window.localStorage.setItem(SESSION_STORAGE_KEY, memoryToken);
    } else {
      window.localStorage.removeItem(SESSION_STORAGE_KEY);
    }
  } catch {
    // Fallback to sessionStorage / in-memory token.
  }
  try {
    if (memoryToken) {
      window.sessionStorage.setItem(SESSION_STORAGE_KEY, memoryToken);
    } else {
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
    }
  } catch {
    // In-memory token still keeps the active session working.
  }
}

/**
 * Send an authenticated JSON POST using plain object headers (never `Headers`
 * instances and never an `Authorization` header that preview proxies may strip
 * or reject), embedding the opaque `sessionToken` in the JSON body alongside
 * same-origin cookies.
 */
export function apiPost(
  input: string,
  payload: Record<string, unknown> = {},
  options: { signal?: AbortSignal; tokenOverride?: string | null } = {},
) {
  const token = options.tokenOverride ?? getSessionToken();
  const body = token ? { ...payload, sessionToken: token } : payload;
  return fetch(input, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    cache: "no-store",
    signal: options.signal,
    body: JSON.stringify(body),
  });
}

export async function parseJsonResponse<T = Record<string, unknown>>(
  response: Response,
): Promise<{ data: Partial<T>; rawText: string }> {
  const rawText = await response.text().catch(() => "");
  if (!rawText.trim()) return { data: {}, rawText };
  try {
    const parsed: unknown = JSON.parse(rawText);
    if (typeof parsed === "object" && parsed !== null) {
      return { data: parsed as Partial<T>, rawText };
    }
  } catch {
    // Non-JSON response body (for example, a proxy error page).
  }
  return { data: {}, rawText };
}
