"use client";

import type {
  ChatMessage,
  ChatResponseChunk,
  Puter,
} from "@heyputer/puter.js";

export type SmartModelId =
  | "openai/gpt-5.4-nano"
  | "mistralai/mistral-small-2603"
  | "deepseek/deepseek-v4.1-flash"
  | "openai/gpt-5.4-mini";

export const SMART_MODELS: Array<{
  id: SmartModelId;
  name: string;
  description: string;
  badge?: string;
}> = [
  {
    id: "openai/gpt-5.4-nano",
    name: "Jarvis Smart",
    description: "Fast, capable answers for everyday chat and code",
    badge: "Recommended",
  },
  {
    id: "mistralai/mistral-small-2603",
    name: "Jarvis Open",
    description: "Open-weight Mistral model with direct responses",
    badge: "Open",
  },
  {
    id: "deepseek/deepseek-v4.1-flash",
    name: "Jarvis Deep",
    description: "Strong reasoning and coding with fast responses",
  },
  {
    id: "openai/gpt-5.4-mini",
    name: "Jarvis Max",
    description: "Higher-quality answers for harder tasks",
  },
];

let puterPromise: Promise<Puter> | null = null;
let activeController: AbortController | null = null;

function readableError(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "object" && error !== null) {
    const value = error as {
      message?: unknown;
      error?: { message?: unknown } | string;
      code?: unknown;
    };
    if (typeof value.message === "string") return value.message;
    if (typeof value.error === "string") return value.error;
    if (value.error && typeof value.error.message === "string") {
      return value.error.message;
    }
    if (typeof value.code === "string") return value.code;
  }
  return "The smart cloud provider could not respond.";
}

export function preloadSmartAI() {
  if (typeof window === "undefined") return;
  if (!puterPromise) {
    puterPromise = import("@heyputer/puter.js").then((module) => module.puter);
  }
  void puterPromise.catch(() => {
    puterPromise = null;
  });
}

export async function streamSmartChat({
  model,
  messages,
  temperature,
  onToken,
}: {
  model: SmartModelId;
  messages: ChatMessage[];
  temperature: number;
  onToken: (token: string, fullText: string) => void;
}) {
  activeController?.abort();
  const controller = new AbortController();
  activeController = controller;
  let fullText = "";

  try {
    preloadSmartAI();
    const puter = await puterPromise;
    if (!puter) throw new Error("Smart cloud failed to initialize.");

    const response = await puter.ai.chat(messages, {
      model,
      stream: true,
      temperature,
      signal: controller.signal,
    });

    if (!response || typeof response === "string") {
      const text = typeof response === "string" ? response : "";
      if (text) {
        fullText = text;
        onToken(text, fullText);
      }
      return fullText;
    }

    const stream = response as AsyncIterable<ChatResponseChunk>;
    if (typeof stream[Symbol.asyncIterator] !== "function") {
      const fallback = response as {
        message?: { content?: string | Array<{ text?: string }> };
      };
      const content = fallback.message?.content;
      fullText =
        typeof content === "string"
          ? content
          : Array.isArray(content)
            ? content.map((part) => part.text ?? "").join("")
            : "";
      if (fullText) onToken(fullText, fullText);
      return fullText;
    }

    for await (const part of stream) {
      if (part.type === "error") {
        throw new Error(
          readableError(
            (part as ChatResponseChunk & { message?: string }).message ?? part,
          ),
        );
      }
      const token = part.text ?? "";
      if (!token) continue;
      fullText += token;
      onToken(token, fullText);
    }

    return fullText;
  } catch (error) {
    const wrapped = new Error(readableError(error));
    (wrapped as Error & { partialText?: string }).partialText = fullText;
    throw wrapped;
  } finally {
    if (activeController === controller) activeController = null;
  }
}

export function stopSmartChat() {
  activeController?.abort();
  activeController = null;
}