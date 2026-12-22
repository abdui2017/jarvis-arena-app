import { readJsonBody, requireUser } from "@/lib/auth";
import type { CloudModelId } from "@/lib/cloud-models";

export const dynamic = "force-dynamic";

type CleanMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

type UpstreamProvider = {
  id: string;
  group: Exclude<CloudModelId, "auto">;
  label: string;
  url: string;
  model: string;
  maxPromptChars: number;
  connectTimeoutMs: number;
  maxTokens?: number;
  includeSeed?: boolean;
};

const PROVIDERS: UpstreamProvider[] = [
  {
    id: "kilo-auto",
    group: "kilo",
    label: "Kilo Auto Free",
    url: "https://ai-gateway.kilo.ai/api/v1/chat/completions",
    model: "kilo-auto/free",
    maxPromptChars: 32_000,
    connectTimeoutMs: 12_000,
    maxTokens: 4096,
  },
  {
    id: "kilo-ultra",
    group: "ultra",
    label: "Nemotron 3 Ultra 550B",
    url: "https://ai-gateway.kilo.ai/api/v1/chat/completions",
    model: "nvidia/nemotron-3-ultra-550b-a55b:free",
    maxPromptChars: 32_000,
    connectTimeoutMs: 14_000,
    maxTokens: 4096,
  },
  {
    id: "kilo-lightning",
    group: "lightning",
    label: "Nemotron 3.5 Lightning",
    url: "https://ai-gateway.kilo.ai/api/v1/chat/completions",
    model: "nvidia/nemotron-3.5-lightning:free",
    maxPromptChars: 32_000,
    connectTimeoutMs: 12_000,
    maxTokens: 4096,
  },
  {
    id: "pollinations-fast",
    group: "pollinations",
    label: "GPT-6 Luna",
    url: "https://text.pollinations.ai/openai",
    model: "openai-fast",
    maxPromptChars: 15_000,
    connectTimeoutMs: 35_000,
    includeSeed: true,
  },
  {
    id: "ovh-deepseek",
    group: "deepseek",
    label: "DeepSeek V4.1 Flash",
    url: "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/chat/completions",
    model: "DeepSeek-V4.1-Flash-1017",
    maxPromptChars: 32_000,
    connectTimeoutMs: 10_000,
    maxTokens: 4096,
  },
  {
    id: "ovh-mistral",
    group: "mistral",
    label: "Mistral Small 3.2",
    url: "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/chat/completions",
    model: "Mistral-Small-3.2-24B-Instruct-2506",
    maxPromptChars: 32_000,
    connectTimeoutMs: 10_000,
    maxTokens: 4096,
  },
  {
    id: "ovh-qwen",
    group: "qwen",
    label: "Qwen 3.8 27B",
    url: "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/chat/completions",
    model: "Qwen3.8-27B",
    maxPromptChars: 32_000,
    connectTimeoutMs: 10_000,
    maxTokens: 4096,
  },
];

const cooldownUntil = new Map<string, number>();

function compactMessages(raw: unknown[], maxChars: number): CleanMessage[] {
  const clean: CleanMessage[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const candidate = item as { role?: unknown; content?: unknown };
    if (
      (candidate.role === "system" ||
        candidate.role === "user" ||
        candidate.role === "assistant") &&
      typeof candidate.content === "string" &&
      candidate.content.length > 0
    ) {
      clean.push({
        role: candidate.role,
        content: candidate.content.slice(0, maxChars),
      });
    }
  }

  const system = clean.find((message) => message.role === "system");
  const systemContent = system
    ? system.content.slice(0, Math.min(4_500, Math.floor(maxChars * 0.35)))
    : "";
  const conversation = clean.filter((message) => message.role !== "system");
  const selected: CleanMessage[] = [];
  let budget = Math.max(1_000, maxChars - systemContent.length);

  for (let index = conversation.length - 1; index >= 0; index -= 1) {
    const message = conversation[index];
    if (budget <= 300) break;
    const content = message.content.slice(0, budget);
    selected.unshift({ role: message.role, content });
    budget -= content.length;
  }

  return system
    ? [{ role: "system", content: systemContent }, ...selected]
    : selected;
}

function orderedProviders(preferred: string): UpstreamProvider[] {
  const now = Date.now();
  const base =
    preferred && preferred !== "auto"
      ? [
          ...PROVIDERS.filter((provider) => provider.group === preferred),
          ...PROVIDERS.filter((provider) => provider.group !== preferred),
        ]
      : [...PROVIDERS];

  const ready = base.filter(
    (provider) => (cooldownUntil.get(provider.id) ?? 0) <= now,
  );
  const cooling = base.filter(
    (provider) => (cooldownUntil.get(provider.id) ?? 0) > now,
  );
  return ready.length ? [...ready, ...cooling] : base;
}

function chunkLooksLikeError(chunkText: string): string | null {
  const trimmed = chunkText.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    try {
      const parsed = JSON.parse(trimmed) as {
        error?: { message?: string } | string;
      };
      if (parsed.error) {
        return typeof parsed.error === "string"
          ? parsed.error
          : parsed.error.message || "Upstream error";
      }
    } catch {
      // Not complete JSON.
    }
  }

  for (const line of trimmed.split("\n")) {
    const s = line.trim();
    if (!s.startsWith("data:")) continue;
    const payload = s.slice(5).trim();
    if (!payload || payload === "[DONE]") continue;
    try {
      const parsed = JSON.parse(payload) as {
        error?: { message?: string } | string;
        choices?: unknown;
      };
      if (parsed.error && !parsed.choices) {
        return typeof parsed.error === "string"
          ? parsed.error
          : parsed.error.message || "Upstream stream error";
      }
    } catch {
      // Partial SSE chunk.
    }
  }
  return null;
}

function extractTextFromSse(raw: string): string {
  let content = "";
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) continue;
    const payload = trimmed.slice(5).trim();
    if (!payload || payload === "[DONE]") continue;
    try {
      const parsed = JSON.parse(payload) as {
        choices?: Array<{
          delta?: { content?: string };
          message?: { content?: string };
        }>;
      };
      const choice = parsed.choices?.[0];
      content += choice?.delta?.content ?? choice?.message?.content ?? "";
    } catch {
      // Ignore malformed chunk.
    }
  }
  if (!content && raw.trim().startsWith("{")) {
    try {
      const parsed = JSON.parse(raw.trim()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      content = parsed.choices?.[0]?.message?.content ?? "";
    } catch {
      // Ignore non-JSON body.
    }
  }
  return content;
}

async function consumeStream(
  stream: ReadableStream<Uint8Array>,
): Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let raw = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) raw += decoder.decode(value, { stream: true });
  }
  raw += decoder.decode();
  return extractTextFromSse(raw);
}

async function tryProvider({
  provider,
  rawMessages,
  temperature,
  clientSignal,
}: {
  provider: UpstreamProvider;
  rawMessages: unknown[];
  temperature: number;
  clientSignal: AbortSignal;
}): Promise<
  | { ok: true; stream: ReadableStream<Uint8Array>; provider: UpstreamProvider }
  | { ok: false; status: number; reason: string }
> {
  const messages = compactMessages(rawMessages, provider.maxPromptChars);
  if (!messages.length) {
    return { ok: false, status: 400, reason: "Messages are empty." };
  }

  const controller = new AbortController();
  const onClientAbort = () => controller.abort();
  clientSignal.addEventListener("abort", onClientAbort, { once: true });

  let timedOut = false;
  const connectTimer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, provider.connectTimeoutMs);

  const payload: Record<string, unknown> = {
    model: provider.model,
    messages,
    temperature,
    stream: true,
  };
  if (provider.maxTokens) payload.max_tokens = provider.maxTokens;
  if (provider.includeSeed) {
    payload.seed = Math.floor(Math.random() * 1_000_000_000);
  }

  try {
    const upstream = await fetch(provider.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
      cache: "no-store",
    });

    if (!upstream.ok || !upstream.body) {
      clearTimeout(connectTimer);
      clientSignal.removeEventListener("abort", onClientAbort);
      const detail = (await upstream.text().catch(() => "")).slice(0, 180);
      const cooldownMs =
        upstream.status === 429 || upstream.status === 402 ? 28_000 : 15_000;
      cooldownUntil.set(provider.id, Date.now() + cooldownMs);
      return {
        ok: false,
        status: upstream.status || 502,
        reason: `${provider.label}: HTTP ${upstream.status}${detail ? ` (${detail})` : ""}`,
      };
    }

    const reader = upstream.body.getReader();
    const first = await reader.read();
    clearTimeout(connectTimer);

    if (first.done || !first.value || first.value.byteLength === 0) {
      clientSignal.removeEventListener("abort", onClientAbort);
      cooldownUntil.set(provider.id, Date.now() + 15_000);
      return {
        ok: false,
        status: 502,
        reason: `${provider.label}: returned an empty stream`,
      };
    }

    const firstText = new TextDecoder().decode(first.value);
    const inlineError = chunkLooksLikeError(firstText);
    if (inlineError) {
      await reader.cancel().catch(() => undefined);
      clientSignal.removeEventListener("abort", onClientAbort);
      cooldownUntil.set(provider.id, Date.now() + 20_000);
      return {
        ok: false,
        status: 502,
        reason: `${provider.label}: ${inlineError}`,
      };
    }

    let firstSent = false;
    const stream = new ReadableStream<Uint8Array>({
      async pull(streamController) {
        if (!firstSent) {
          firstSent = true;
          streamController.enqueue(first.value);
          return;
        }
        try {
          const next = await reader.read();
          if (next.done) {
            clientSignal.removeEventListener("abort", onClientAbort);
            streamController.close();
          } else if (next.value) {
            streamController.enqueue(next.value);
          }
        } catch (error) {
          clientSignal.removeEventListener("abort", onClientAbort);
          if (clientSignal.aborted) {
            streamController.close();
          } else {
            streamController.error(error);
          }
        }
      },
      async cancel() {
        clientSignal.removeEventListener("abort", onClientAbort);
        controller.abort();
        await reader.cancel().catch(() => undefined);
      },
    });

    return { ok: true, stream, provider };
  } catch (error) {
    clearTimeout(connectTimer);
    clientSignal.removeEventListener("abort", onClientAbort);
    if (clientSignal.aborted) {
      throw error;
    }
    cooldownUntil.set(provider.id, Date.now() + 15_000);
    return {
      ok: false,
      status: timedOut ? 504 : 502,
      reason: timedOut
        ? `${provider.label}: timed out`
        : `${provider.label}: ${error instanceof Error ? error.message : "connection failed"}`,
    };
  }
}

export async function POST(request: Request) {
  try {
    const body = await readJsonBody<{
      messages?: unknown;
      model?: unknown;
      temperature?: unknown;
      stream?: unknown;
      sessionToken?: unknown;
    }>(request);
    await requireUser(request, body.sessionToken);

    if (!Array.isArray(body.messages) || !body.messages.length) {
      return Response.json(
        { error: "Messages are required." },
        { status: 400 },
      );
    }

    const preferredModel = typeof body.model === "string" ? body.model : "auto";
    const wantStream = body.stream !== false;
    const temperature =
      typeof body.temperature === "number" && Number.isFinite(body.temperature)
        ? Math.max(0, Math.min(1.5, body.temperature))
        : 0.65;

    const candidates = orderedProviders(preferredModel);
    const failures: string[] = [];
    let allRateLimited = true;

    for (const provider of candidates) {
      if (request.signal.aborted) {
        return new Response(null, { status: 499 });
      }
      const result = await tryProvider({
        provider,
        rawMessages: body.messages,
        temperature,
        clientSignal: request.signal,
      });

      if (result.ok) {
        if (wantStream) {
          return new Response(result.stream, {
            headers: {
              "Content-Type": "text/event-stream; charset=utf-8",
              "Cache-Control": "no-cache, no-store, no-transform",
              "X-Accel-Buffering": "no",
              "X-Jarvis-Model": result.provider.label,
            },
          });
        }

        const content = await consumeStream(result.stream).catch(() => "");
        if (content.trim()) {
          return Response.json(
            { content, model: result.provider.label },
            {
              headers: {
                "Cache-Control": "no-store",
                "X-Jarvis-Model": result.provider.label,
              },
            },
          );
        }
        cooldownUntil.set(provider.id, Date.now() + 15_000);
        allRateLimited = false;
        failures.push(`${provider.label}: empty reply`);
        continue;
      }

      if (result.status !== 429 && result.status !== 402) {
        allRateLimited = false;
      }
      failures.push(result.reason);
    }

    return Response.json(
      {
        error: allRateLimited
          ? "All free cloud models are momentarily busy. Wait a few seconds and try again."
          : `Could not reach a free cloud model right now. (${failures.slice(0, 2).join("; ")})`,
      },
      { status: allRateLimited ? 429 : 502 },
    );
  } catch (error) {
    if (error instanceof Response) return error;
    if (
      request.signal.aborted ||
      (error instanceof DOMException && error.name === "AbortError")
    ) {
      return new Response(null, { status: 499 });
    }
    console.error("Cloud chat failed", error);
    return Response.json(
      { error: "Could not reach the cloud AI service." },
      { status: 502 },
    );
  }
}
