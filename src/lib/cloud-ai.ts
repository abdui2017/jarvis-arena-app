"use client";

import type { CloudModelId } from "@/lib/cloud-models";
import { apiPost, parseJsonResponse } from "@/lib/session-client";

export type CloudMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

type CloudError = Error & { partialText?: string; status?: number };

let activeController: AbortController | null = null;

function processSseLine(
  line: string,
  onDelta: (text: string) => void,
  onReasoning?: () => void,
) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith(":")) return;
  if (!trimmed.startsWith("data:")) return;

  const data = trimmed.slice(5).trim();
  if (!data || data === "[DONE]") return;

  let parsed: {
    error?: { message?: string } | string;
    choices?: Array<{
      delta?: {
        content?: string;
        reasoning?: string;
        reasoning_content?: string;
      };
      message?: { content?: string };
    }>;
  };

  try {
    parsed = JSON.parse(data);
  } catch {
    return;
  }

  if (parsed.error && !parsed.choices?.length) {
    const message =
      typeof parsed.error === "string"
        ? parsed.error
        : parsed.error.message || "The cloud provider returned an error.";
    throw new Error(message);
  }

  const choice = parsed.choices?.[0];
  const token = choice?.delta?.content ?? choice?.message?.content ?? "";
  if (token) {
    onDelta(token);
  } else if (choice?.delta?.reasoning || choice?.delta?.reasoning_content) {
    onReasoning?.();
  }
}

async function fetchNonStreaming({
  messages,
  model,
  temperature,
  tokenOverride,
  signal,
  onModel,
}: {
  messages: CloudMessage[];
  model: CloudModelId;
  temperature: number;
  tokenOverride?: string | null;
  signal: AbortSignal;
  onModel?: (label: string) => void;
}): Promise<string> {
  const response = await apiPost(
    "/api/chat/cloud",
    { messages, model, temperature, stream: false },
    { signal, tokenOverride },
  );
  const { data } = await parseJsonResponse<{
    content?: string;
    model?: string;
    error?: string;
  }>(response);
  if (data.model) onModel?.(data.model);
  if (!response.ok) {
    const err = new Error(
      data.error || `The cloud model returned status ${response.status}.`,
    ) as CloudError;
    err.status = response.status;
    throw err;
  }
  const text = typeof data.content === "string" ? data.content : "";
  if (!text.trim()) {
    throw new Error("The model finished without returning text.");
  }
  return text;
}

export async function streamCloudChat({
  messages,
  model = "auto",
  temperature = 0.65,
  tokenOverride,
  onToken,
  onModel,
  onReasoning,
}: {
  messages: CloudMessage[];
  model?: CloudModelId;
  temperature?: number;
  tokenOverride?: string | null;
  onToken: (token: string, fullText: string) => void;
  onModel?: (label: string) => void;
  onReasoning?: () => void;
}) {
  activeController?.abort();
  const controller = new AbortController();
  activeController = controller;
  let fullText = "";

  const append = (token: string) => {
    fullText += token;
    onToken(token, fullText);
  };

  try {
    let streamFailedWithoutTokens = false;
    let streamError: unknown = null;

    try {
      const response = await apiPost(
        "/api/chat/cloud",
        { messages, model, temperature, stream: true },
        { signal: controller.signal, tokenOverride },
      );

      const modelLabel = response.headers.get("X-Jarvis-Model");
      if (modelLabel) onModel?.(modelLabel);

      if (!response.ok) {
        const { data } = await parseJsonResponse<{ error?: string }>(response);
        const err = new Error(
          data.error || `The cloud model returned status ${response.status}.`,
        ) as CloudError;
        err.status = response.status;
        if (response.status === 401 || response.status === 400) {
          throw err;
        }
        streamFailedWithoutTokens = true;
        streamError = err;
      } else if (response.body && typeof response.body.getReader === "function") {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let rawFallback = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          const chunk = decoder.decode(value, { stream: true });
          if (rawFallback.length < 32_000) rawFallback += chunk;
          buffer += chunk;
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";

          for (const line of lines) {
            processSseLine(line, append, onReasoning);
          }
        }

        const tail = decoder.decode();
        if (tail) buffer += tail;
        if (buffer.trim()) {
          for (const line of buffer.split("\n")) {
            processSseLine(line, append, onReasoning);
          }
        }

        if (!fullText && rawFallback.trim().startsWith("{")) {
          const parsed = JSON.parse(rawFallback.trim()) as {
            content?: string;
            choices?: Array<{ message?: { content?: string } }>;
          };
          const text =
            parsed.content ?? parsed.choices?.[0]?.message?.content ?? "";
          if (text) append(text);
        }
      } else {
        const raw = await response.text();
        for (const line of raw.split("\n")) {
          processSseLine(line, append, onReasoning);
        }
      }
    } catch (innerError) {
      if (
        controller.signal.aborted ||
        (innerError as CloudError)?.status === 401 ||
        (innerError as CloudError)?.status === 400 ||
        fullText
      ) {
        throw innerError;
      }
      streamFailedWithoutTokens = true;
      streamError = innerError;
    }

    // If SSE streaming produced no output (for example behind a proxy that
    // disrupts text/event-stream), fall back seamlessly to a JSON completion.
    if ((!fullText || streamFailedWithoutTokens) && !controller.signal.aborted) {
      try {
        const text = await fetchNonStreaming({
          messages,
          model,
          temperature,
          tokenOverride,
          signal: controller.signal,
          onModel,
        });
        append(text);
      } catch (fallbackError) {
        throw fallbackError instanceof Error
          ? fallbackError
          : streamError instanceof Error
            ? streamError
            : new Error("Could not complete the cloud chat request.");
      }
    }

    return fullText;
  } catch (error) {
    if (error instanceof Error) {
      (error as CloudError).partialText = fullText;
      throw error;
    }
    const wrapped = new Error(
      "Could not complete the cloud chat stream.",
    ) as CloudError;
    wrapped.partialText = fullText;
    throw wrapped;
  } finally {
    if (activeController === controller) activeController = null;
  }
}

export async function stopCloudChat() {
  activeController?.abort();
  activeController = null;
}
