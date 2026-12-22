import type { CloudModelId } from "@/lib/cloud-models";
import type { SmartModelId } from "@/lib/puter-ai";

export type ChatRole = "user" | "assistant" | "system";

export type ChatMessage = {
  id: string;
  role: ChatRole;
  content: string;
  createdAt: string;
};

export type Conversation = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
};

export type FileAction =
  | { type: "write"; path: string; content: string }
  | { type: "replace"; path: string; search: string; replace: string }
  | { type: "mkdir"; path: string }
  | { type: "delete"; path: string };

export type FileActionBatch = {
  id: string;
  actions: FileAction[];
};

export type DiagramNodeType = "rect" | "ellipse" | "diamond" | "text";

export type DiagramNode = {
  id: string;
  type: DiagramNodeType;
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  fill: string;
  stroke: string;
  textColor: string;
};

export type DiagramEdge = {
  id: string;
  from: string;
  to: string;
  label: string;
  color: string;
};

export type DiagramStroke = {
  id: string;
  points: Array<{ x: number; y: number }>;
  color: string;
  width: number;
};

export type DiagramDocument = {
  id: string;
  title: string;
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  strokes: DiagramStroke[];
  updatedAt: string;
};

export type AppSettings = {
  engine: "cloud" | "puter";
  cloudModel: CloudModelId;
  smartModel: SmartModelId;
  temperature: number;
  directMode: boolean;
};

export const DEFAULT_SETTINGS: AppSettings = {
  engine: "cloud",
  cloudModel: "auto",
  smartModel: "openai/gpt-5.4-nano",
  temperature: 0.65,
  directMode: true,
};

const ACTIONS_PATTERN = /```jarvis-actions\s*\n?([\s\S]*?)```/gi;
const DIAGRAM_PATTERN = /```jarvis-diagram\s*\n?([\s\S]*?)```/gi;

export function buildSystemPrompt({
  folderName,
  selfEdit = false,
  forceDiagram = false,
  directMode = true,
}: {
  folderName?: string | null;
  selfEdit?: boolean;
  forceDiagram?: boolean;
  directMode?: boolean;
}) {
  return `You are Jarvis, a precise, capable personal AI. ${
    directMode
      ? "Be direct, useful, and concise. Do not add unnecessary disclaimers or preamble."
      : "Be warm and thoughtful. Explain your reasoning when it helps the user."
  }

You can help with writing, code, planning, analysis, and visual diagrams.${
    folderName
      ? ` The user has explicitly granted access to the folder "${folderName}". You may propose file operations inside it using the protocol below. Never claim a file was written until the app reports that the approved action succeeded.`
      : " No computer folder is currently connected. If file changes are requested, explain that the user can connect a folder from the Files panel."
  }${selfEdit ? " Self-edit mode is active: the connected folder is the Jarvis source project. Changes are written to source files and require the user to rebuild/restart the app; they do not alter the running bundle instantly." : ""}

FILE PROTOCOL
When asked to create or modify files, include one jarvis-actions block after a short explanation. Paths must be relative to the granted folder. Supported operations:
- {"type":"write","path":"src/app/page.tsx","content":"complete file content"} for new files or complete rewrites.
- {"type":"replace","path":"src/app/page.tsx","search":"exact existing text","replace":"new text"} for focused edits. The search must occur exactly once.
- {"type":"mkdir","path":"src/components"}
- {"type":"delete","path":"old-file.txt"}
Prefer replace for existing source files. Include enough surrounding search text to make it unique. Example:
\`\`\`jarvis-actions
{"actions":[{"type":"write","path":"hello.txt","content":"Hello from Jarvis"}]}
\`\`\`
Never use absolute paths, .., .git, node_modules, or .next. Keep each batch focused.

DIAGRAM PROTOCOL
When the user asks for a diagram, flowchart, mind map, architecture, or drawing, include one jarvis-diagram block containing valid JSON:
\`\`\`jarvis-diagram
{"title":"Example","nodes":[{"id":"a","type":"rect","x":80,"y":100,"w":180,"h":80,"label":"Start","fill":"#eef2ff","stroke":"#6366f1","textColor":"#172033"},{"id":"b","type":"diamond","x":360,"y":90,"w":160,"h":110,"label":"Ready?","fill":"#ecfeff","stroke":"#0891b2","textColor":"#172033"}],"edges":[{"id":"e1","from":"a","to":"b","label":"","color":"#64748b"}]}
\`\`\`
Node types: rect, ellipse, diamond, text. Use a 1200 by 760 canvas, avoid overlaps, and make labels short.${
    forceDiagram
      ? " The current request explicitly requires a diagram. Always include the jarvis-diagram block."
      : ""
  }

Do not put tool protocol blocks inside other code fences.`;
}

function safeJson(raw: string): unknown {
  try {
    return JSON.parse(raw.trim());
  } catch {
    return null;
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function parseFileActionBatches(content: string): FileActionBatch[] {
  const batches: FileActionBatch[] = [];
  let match: RegExpExecArray | null;
  ACTIONS_PATTERN.lastIndex = 0;

  while ((match = ACTIONS_PATTERN.exec(content))) {
    const parsed = safeJson(match[1]);
    if (!isObject(parsed) || !Array.isArray(parsed.actions)) continue;

    const actions: FileAction[] = [];
    for (const candidate of parsed.actions) {
      if (!isObject(candidate) || typeof candidate.path !== "string") continue;
      if (candidate.type === "write" && typeof candidate.content === "string") {
        actions.push({
          type: "write",
          path: candidate.path,
          content: candidate.content,
        });
      } else if (
        candidate.type === "replace" &&
        typeof candidate.search === "string" &&
        candidate.search.length > 0 &&
        typeof candidate.replace === "string"
      ) {
        actions.push({
          type: "replace",
          path: candidate.path,
          search: candidate.search,
          replace: candidate.replace,
        });
      } else if (candidate.type === "mkdir") {
        actions.push({ type: "mkdir", path: candidate.path });
      } else if (candidate.type === "delete") {
        actions.push({ type: "delete", path: candidate.path });
      }
    }

    if (actions.length) {
      batches.push({ id: `files-${batches.length}`, actions });
    }
  }
  return batches;
}

function numberValue(value: unknown, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function stringValue(value: unknown, fallback: string) {
  return typeof value === "string" && value.trim() ? value : fallback;
}

export function normalizeDiagram(
  value: unknown,
  fallbackTitle = "Untitled diagram",
): DiagramDocument | null {
  if (!isObject(value)) return null;
  const rawNodes = Array.isArray(value.nodes) ? value.nodes : [];
  const rawEdges = Array.isArray(value.edges) ? value.edges : [];
  if (!rawNodes.length) return null;

  const usedIds = new Set<string>();
  const nodes: DiagramNode[] = rawNodes.slice(0, 80).map((raw, index) => {
    const node = isObject(raw) ? raw : {};
    let id = stringValue(node.id, `node-${index + 1}`);
    if (usedIds.has(id)) id = `${id}-${index + 1}`;
    usedIds.add(id);
    const type: DiagramNodeType =
      node.type === "ellipse" ||
      node.type === "diamond" ||
      node.type === "text" ||
      node.type === "rect"
        ? node.type
        : "rect";
    const column = index % 4;
    const row = Math.floor(index / 4);
    return {
      id,
      type,
      x: Math.max(0, Math.min(1050, numberValue(node.x, 60 + column * 285))),
      y: Math.max(0, Math.min(650, numberValue(node.y, 70 + row * 170))),
      w: Math.max(60, Math.min(400, numberValue(node.w, 190))),
      h: Math.max(45, Math.min(260, numberValue(node.h, 86))),
      label: stringValue(node.label, `Node ${index + 1}`).slice(0, 300),
      fill: stringValue(node.fill, "#eef2ff"),
      stroke: stringValue(node.stroke, "#6366f1"),
      textColor: stringValue(node.textColor, "#172033"),
    };
  });

  const nodeIds = new Set(nodes.map((node) => node.id));
  const edges: DiagramEdge[] = rawEdges
    .filter(isObject)
    .slice(0, 150)
    .flatMap((edge, index) => {
      const from = stringValue(edge.from, "");
      const to = stringValue(edge.to, "");
      if (!nodeIds.has(from) || !nodeIds.has(to)) return [];
      return [
        {
          id: stringValue(edge.id, `edge-${index + 1}`),
          from,
          to,
          label: stringValue(edge.label, "").slice(0, 100),
          color: stringValue(edge.color, "#64748b"),
        },
      ];
    });

  const rawStrokes = Array.isArray(value.strokes) ? value.strokes : [];
  const strokes: DiagramStroke[] = rawStrokes
    .filter(isObject)
    .slice(0, 100)
    .flatMap((stroke, index) => {
      if (!Array.isArray(stroke.points)) return [];
      const points = stroke.points
        .filter(isObject)
        .map((point) => ({
          x: numberValue(point.x, 0),
          y: numberValue(point.y, 0),
        }))
        .slice(0, 1000);
      if (points.length < 2) return [];
      return [
        {
          id: stringValue(stroke.id, `stroke-${index + 1}`),
          points,
          color: stringValue(stroke.color, "#4f46e5"),
          width: Math.max(1, Math.min(20, numberValue(stroke.width, 3))),
        },
      ];
    });

  return {
    id: stringValue(value.id, `diagram-${Date.now()}`),
    title: stringValue(value.title, fallbackTitle).slice(0, 100),
    nodes,
    edges,
    strokes,
    updatedAt: new Date().toISOString(),
  };
}

export function parseDiagrams(content: string): DiagramDocument[] {
  const diagrams: DiagramDocument[] = [];
  let match: RegExpExecArray | null;
  DIAGRAM_PATTERN.lastIndex = 0;
  while ((match = DIAGRAM_PATTERN.exec(content))) {
    const diagram = normalizeDiagram(safeJson(match[1]));
    if (diagram) diagrams.push(diagram);
  }
  return diagrams;
}

export function visibleMessageContent(content: string) {
  let visible = content
    .replace(ACTIONS_PATTERN, "")
    .replace(DIAGRAM_PATTERN, "")
    .trim();

  for (const marker of ["```jarvis-actions", "```jarvis-diagram"]) {
    const incomplete = visible.toLowerCase().indexOf(marker);
    if (incomplete >= 0) visible = visible.slice(0, incomplete).trim();
  }
  return visible;
}

export function titleFromMessage(content: string) {
  return (
    content
      .replace(/```[\s\S]*?```/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 64) || "New conversation"
  );
}