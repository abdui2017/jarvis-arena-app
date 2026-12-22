"use client";

import { useEffect, useRef, useState } from "react";
import {
  Circle,
  Copy,
  Diamond,
  Download,
  FilePlus2,
  ImageDown,
  MousePointer2,
  PenLine,
  Redo2,
  Save,
  Sparkles,
  Spline,
  Square,
  Trash2,
  Type,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type {
  DiagramDocument,
  DiagramEdge,
  DiagramNode,
  DiagramStroke,
} from "@/lib/protocol";
import { downloadBlob, downloadText, formatDate, uid } from "@/lib/utils";
import { cn } from "@/lib/utils";

type Tool =
  | "select"
  | "rect"
  | "ellipse"
  | "diamond"
  | "text"
  | "connector"
  | "pen";

type Selection = { kind: "node" | "edge" | "stroke"; id: string } | null;

const COLORS = [
  { fill: "#eef2ff", stroke: "#6366f1" },
  { fill: "#ecfeff", stroke: "#0891b2" },
  { fill: "#ecfdf5", stroke: "#059669" },
  { fill: "#fff7ed", stroke: "#ea580c" },
  { fill: "#fdf2f8", stroke: "#db2777" },
  { fill: "#f8fafc", stroke: "#64748b" },
];

function blankDiagram(): DiagramDocument {
  return {
    id: uid("diagram"),
    title: "Untitled diagram",
    nodes: [
      {
        id: "start",
        type: "rect",
        x: 90,
        y: 280,
        w: 190,
        h: 88,
        label: "Start here",
        fill: "#eef2ff",
        stroke: "#6366f1",
        textColor: "#172033",
      },
      {
        id: "idea",
        type: "rect",
        x: 440,
        y: 280,
        w: 190,
        h: 88,
        label: "Your idea",
        fill: "#ecfeff",
        stroke: "#0891b2",
        textColor: "#172033",
      },
    ],
    edges: [
      {
        id: "start-idea",
        from: "start",
        to: "idea",
        label: "",
        color: "#64748b",
      },
    ],
    strokes: [],
    updatedAt: new Date().toISOString(),
  };
}

function wrapLabel(label: string, maxChars = 22) {
  const explicitLines = label.split("\n");
  const lines: string[] = [];
  for (const explicit of explicitLines) {
    const words = explicit.split(/\s+/);
    let line = "";
    for (const word of words) {
      if ((line + " " + word).trim().length > maxChars && line) {
        lines.push(line);
        line = word;
      } else {
        line = (line + " " + word).trim();
      }
    }
    if (line) lines.push(line);
  }
  return lines.slice(0, 5);
}

export function DiagramStudio({
  open,
  userId,
  initialDiagram,
  onClose,
  onAskAI,
  onToast,
}: {
  open: boolean;
  userId: string;
  initialDiagram: DiagramDocument | null;
  onClose: () => void;
  onAskAI: () => void;
  onToast: (message: string, tone?: "success" | "error") => void;
}) {
  const [doc, setDoc] = useState<DiagramDocument>(blankDiagram);
  const [tool, setTool] = useState<Tool>("select");
  const [selection, setSelection] = useState<Selection>(null);
  const [history, setHistory] = useState<DiagramDocument[]>([]);
  const [future, setFuture] = useState<DiagramDocument[]>([]);
  const [saved, setSaved] = useState<DiagramDocument[]>([]);
  const [zoom, setZoom] = useState(0.8);
  const [connectorFrom, setConnectorFrom] = useState<string | null>(null);
  const [draftStroke, setDraftStroke] = useState<DiagramStroke | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<{
    id: string;
    dx: number;
    dy: number;
    snapshot: DiagramDocument;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setDoc(initialDiagram ?? blankDiagram());
    setHistory([]);
    setFuture([]);
    setSelection(null);
    setTool("select");
    try {
      const value = localStorage.getItem(`jarvis-diagrams-${userId}`);
      setSaved(value ? JSON.parse(value) : []);
    } catch {
      setSaved([]);
    }
  }, [open, initialDiagram, userId]);

  useEffect(() => {
    if (!open) return;
    function keydown(event: KeyboardEvent) {
      const target = event.target as HTMLElement;
      if (target.matches("input, textarea, [contenteditable=true]")) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
      } else if (
        (event.key === "Delete" || event.key === "Backspace") &&
        selection
      ) {
        event.preventDefault();
        deleteSelection();
      } else if (event.key === "Escape") {
        setSelection(null);
        setConnectorFrom(null);
        setTool("select");
      }
    }
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  });

  function commit(
    update: (current: DiagramDocument) => DiagramDocument,
    record = true,
  ) {
    setDoc((current) => {
      if (record) {
        setHistory((items) => [...items.slice(-39), current]);
        setFuture([]);
      }
      return {
        ...update(current),
        updatedAt: new Date().toISOString(),
      };
    });
  }

  function undo() {
    setHistory((items) => {
      if (!items.length) return items;
      const previous = items[items.length - 1];
      setFuture((next) => [doc, ...next].slice(0, 40));
      setDoc(previous);
      return items.slice(0, -1);
    });
  }

  function redo() {
    setFuture((items) => {
      if (!items.length) return items;
      const next = items[0];
      setHistory((previous) => [...previous, doc]);
      setDoc(next);
      return items.slice(1);
    });
  }

  function pointFromEvent(event: React.PointerEvent<SVGSVGElement>) {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const point = svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const matrix = svg.getScreenCTM();
    if (!matrix) return { x: 0, y: 0 };
    const transformed = point.matrixTransform(matrix.inverse());
    return { x: transformed.x, y: transformed.y };
  }

  function addNode(type: DiagramNode["type"], x: number, y: number) {
    const id = uid("node");
    const color = COLORS[doc.nodes.length % COLORS.length];
    const node: DiagramNode = {
      id,
      type,
      x: Math.max(10, Math.min(1040, x - (type === "text" ? 80 : 95))),
      y: Math.max(10, Math.min(650, y - 45)),
      w: type === "text" ? 170 : type === "diamond" ? 160 : 190,
      h: type === "text" ? 60 : type === "diamond" ? 110 : 88,
      label: type === "text" ? "Text" : "New idea",
      fill: color.fill,
      stroke: color.stroke,
      textColor: "#172033",
    };
    commit((current) => ({ ...current, nodes: [...current.nodes, node] }));
    setSelection({ kind: "node", id });
    setTool("select");
  }

  function onPointerDown(event: React.PointerEvent<SVGSVGElement>) {
    if (event.button !== 0) return;
    const point = pointFromEvent(event);
    const target = event.target as Element;
    const nodeElement = target.closest?.("[data-node-id]");
    const nodeId = nodeElement?.getAttribute("data-node-id");

    if (tool === "pen") {
      event.currentTarget.setPointerCapture(event.pointerId);
      setDraftStroke({
        id: uid("stroke"),
        points: [point],
        color: "#4f46e5",
        width: 3,
      });
      return;
    }

    if (tool === "connector") {
      if (!nodeId) {
        setConnectorFrom(null);
        return;
      }
      if (!connectorFrom) {
        setConnectorFrom(nodeId);
        setSelection({ kind: "node", id: nodeId });
      } else if (connectorFrom !== nodeId) {
        const edge: DiagramEdge = {
          id: uid("edge"),
          from: connectorFrom,
          to: nodeId,
          label: "",
          color: "#64748b",
        };
        commit((current) => ({
          ...current,
          edges: [...current.edges, edge],
        }));
        setConnectorFrom(null);
        setTool("select");
      }
      return;
    }

    if (tool !== "select") {
      addNode(tool, point.x, point.y);
      return;
    }

    if (nodeId) {
      const node = doc.nodes.find((item) => item.id === nodeId);
      if (!node) return;
      setSelection({ kind: "node", id: nodeId });
      event.currentTarget.setPointerCapture(event.pointerId);
      dragRef.current = {
        id: nodeId,
        dx: point.x - node.x,
        dy: point.y - node.y,
        snapshot: doc,
      };
    } else {
      setSelection(null);
    }
  }

  function onPointerMove(event: React.PointerEvent<SVGSVGElement>) {
    const point = pointFromEvent(event);
    if (draftStroke) {
      setDraftStroke((stroke) =>
        stroke
          ? {
              ...stroke,
              points: [...stroke.points, point].slice(0, 1200),
            }
          : stroke,
      );
      return;
    }
    if (!dragRef.current) return;
    const drag = dragRef.current;
    setDoc((current) => ({
      ...current,
      nodes: current.nodes.map((node) =>
        node.id === drag.id
          ? {
              ...node,
              x: Math.max(0, Math.min(1200 - node.w, point.x - drag.dx)),
              y: Math.max(0, Math.min(760 - node.h, point.y - drag.dy)),
            }
          : node,
      ),
    }));
  }

  function onPointerUp() {
    if (draftStroke) {
      if (draftStroke.points.length > 1) {
        commit((current) => ({
          ...current,
          strokes: [...current.strokes, draftStroke],
        }));
        setSelection({ kind: "stroke", id: draftStroke.id });
      }
      setDraftStroke(null);
      setTool("select");
    }
    if (dragRef.current) {
      const snapshot = dragRef.current.snapshot;
      setDoc((current) => {
        if (
          JSON.stringify(snapshot.nodes) !== JSON.stringify(current.nodes)
        ) {
          setHistory((items) => [...items.slice(-39), snapshot]);
          setFuture([]);
        }
        return { ...current, updatedAt: new Date().toISOString() };
      });
      dragRef.current = null;
    }
  }

  function deleteSelection() {
    if (!selection) return;
    if (selection.kind === "node") {
      commit((current) => ({
        ...current,
        nodes: current.nodes.filter((node) => node.id !== selection.id),
        edges: current.edges.filter(
          (edge) => edge.from !== selection.id && edge.to !== selection.id,
        ),
      }));
    } else if (selection.kind === "edge") {
      commit((current) => ({
        ...current,
        edges: current.edges.filter((edge) => edge.id !== selection.id),
      }));
    } else {
      commit((current) => ({
        ...current,
        strokes: current.strokes.filter(
          (stroke) => stroke.id !== selection.id,
        ),
      }));
    }
    setSelection(null);
  }

  function updateSelectedNode(
    update: Partial<DiagramNode>,
    record = false,
  ) {
    if (selection?.kind !== "node") return;
    commit(
      (current) => ({
        ...current,
        nodes: current.nodes.map((node) =>
          node.id === selection.id ? { ...node, ...update } : node,
        ),
      }),
      record,
    );
  }

  function persistDiagrams(items: DiagramDocument[]) {
    setSaved(items);
    try {
      localStorage.setItem(`jarvis-diagrams-${userId}`, JSON.stringify(items));
    } catch {
      // Storage may be blocked in restricted browser contexts.
    }
  }

  function saveDiagram() {
    const nextDoc = { ...doc, updatedAt: new Date().toISOString() };
    const items = [nextDoc, ...saved.filter((item) => item.id !== nextDoc.id)];
    persistDiagrams(items);
    setDoc(nextDoc);
    onToast("Diagram saved to this profile");
  }

  function deleteSaved(id: string) {
    persistDiagrams(saved.filter((item) => item.id !== id));
  }

  function serializedSvg() {
    if (!svgRef.current) return "";
    const clone = svgRef.current.cloneNode(true) as SVGSVGElement;
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clone.setAttribute("width", "1200");
    clone.setAttribute("height", "760");
    clone.setAttribute("viewBox", "0 0 1200 760");
    clone.querySelectorAll("[data-selection-ui]").forEach((node) => node.remove());
    return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(clone)}`;
  }

  function exportSvg() {
    downloadText(serializedSvg(), `${safeFilename(doc.title)}.svg`, "image/svg+xml");
  }

  async function exportPng() {
    const svg = serializedSvg();
    const url = URL.createObjectURL(
      new Blob([svg], { type: "image/svg+xml;charset=utf-8" }),
    );
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = 2400;
      canvas.height = 1520;
      const context = canvas.getContext("2d");
      if (!context) return;
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => {
        if (blob) downloadBlob(blob, `${safeFilename(doc.title)}.png`);
        URL.revokeObjectURL(url);
      }, "image/png");
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      onToast("Could not export this diagram as PNG", "error");
    };
    image.src = url;
  }

  function safeFilename(value: string) {
    return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "diagram";
  }

  if (!open) return null;

  const selectedNode =
    selection?.kind === "node"
      ? doc.nodes.find((node) => node.id === selection.id)
      : null;

  const tools: Array<{
    id: Tool;
    icon: React.ReactNode;
    label: string;
  }> = [
    { id: "select", icon: <MousePointer2 className="h-4 w-4" />, label: "Select / move" },
    { id: "rect", icon: <Square className="h-4 w-4" />, label: "Rectangle" },
    { id: "ellipse", icon: <Circle className="h-4 w-4" />, label: "Ellipse" },
    { id: "diamond", icon: <Diamond className="h-4 w-4" />, label: "Decision" },
    { id: "text", icon: <Type className="h-4 w-4" />, label: "Text" },
    { id: "connector", icon: <Spline className="h-4 w-4" />, label: "Connect two nodes" },
    { id: "pen", icon: <PenLine className="h-4 w-4" />, label: "Draw freehand" },
  ];

  return (
    <div className="fixed inset-0 z-[80] bg-slate-950/25 p-2 backdrop-blur-sm sm:p-5">
      <section className="modal-enter flex h-full flex-col overflow-hidden rounded-[22px] border border-white bg-[#f8f9fc] shadow-2xl">
        <header className="flex h-16 shrink-0 items-center gap-3 border-b border-slate-200/80 bg-white px-4 sm:px-5">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-violet-50 text-violet-600">
            <Spline className="h-4 w-4" />
          </div>
          <input
            value={doc.title}
            onChange={(event) =>
              setDoc((current) => ({ ...current, title: event.target.value }))
            }
            className="min-w-0 flex-1 bg-transparent text-sm font-semibold outline-none sm:max-w-xs"
            aria-label="Diagram title"
          />
          <span className="hidden text-[10px] text-slate-400 md:block">
            Saved locally to your profile
          </span>
          <div className="ml-auto flex items-center gap-1.5">
            <button
              onClick={onAskAI}
              className="hidden h-9 items-center gap-1.5 rounded-xl bg-indigo-50 px-3 text-xs font-semibold text-indigo-600 transition hover:bg-indigo-100 sm:flex"
            >
              <Sparkles className="h-3.5 w-3.5" /> Ask AI
            </button>
            <button
              onClick={saveDiagram}
              className="flex h-9 items-center gap-1.5 rounded-xl bg-slate-900 px-3 text-xs font-semibold text-white transition hover:bg-indigo-600"
            >
              <Save className="h-3.5 w-3.5" /> Save
            </button>
            <button
              onClick={exportSvg}
              title="Export SVG"
              className="grid h-9 w-9 place-items-center rounded-xl text-slate-500 transition hover:bg-slate-100"
            >
              <Download className="h-4 w-4" />
            </button>
            <button
              onClick={exportPng}
              title="Export PNG"
              className="hidden h-9 w-9 place-items-center rounded-xl text-slate-500 transition hover:bg-slate-100 sm:grid"
            >
              <ImageDown className="h-4 w-4" />
            </button>
            <button
              onClick={onClose}
              className="grid h-9 w-9 place-items-center rounded-xl text-slate-400 transition hover:bg-rose-50 hover:text-rose-500"
              aria-label="Close diagram studio"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </header>

        <div className="flex h-[50px] shrink-0 items-center gap-1 overflow-x-auto border-b border-slate-200/70 bg-white/80 px-3">
          {tools.map((item) => (
            <button
              key={item.id}
              title={item.label}
              onClick={() => {
                setTool(item.id);
                setConnectorFrom(null);
              }}
              className={cn(
                "flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition",
                tool === item.id
                  ? "bg-indigo-100 text-indigo-700"
                  : "text-slate-500 hover:bg-slate-100",
              )}
            >
              {item.icon}
              <span className="hidden xl:inline">{item.label.split(" / ")[0]}</span>
            </button>
          ))}
          <div className="mx-1 h-5 w-px shrink-0 bg-slate-200" />
          <button
            onClick={undo}
            disabled={!history.length}
            title="Undo (Ctrl/Cmd+Z)"
            className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30"
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            onClick={redo}
            disabled={!future.length}
            title="Redo (Ctrl/Cmd+Shift+Z)"
            className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30"
          >
            <Redo2 className="h-4 w-4" />
          </button>
          <button
            onClick={deleteSelection}
            disabled={!selection}
            title="Delete selected"
            className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-500 disabled:opacity-30"
          >
            <Trash2 className="h-4 w-4" />
          </button>
          <div className="ml-auto flex shrink-0 items-center gap-1">
            <button
              onClick={() => setZoom((value) => Math.max(0.4, value - 0.1))}
              className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <span className="w-10 text-center text-[10px] font-medium text-slate-400">
              {Math.round(zoom * 100)}%
            </span>
            <button
              onClick={() => setZoom((value) => Math.min(1.5, value + 0.1))}
              className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1">
          <aside className="hidden w-48 shrink-0 flex-col border-r border-slate-200/80 bg-white/65 p-3 lg:flex">
            <button
              onClick={() => {
                setDoc(blankDiagram());
                setHistory([]);
                setFuture([]);
                setSelection(null);
              }}
              className="mb-3 flex h-9 items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 text-xs font-medium text-slate-500 transition hover:border-indigo-300 hover:text-indigo-600"
            >
              <FilePlus2 className="h-3.5 w-3.5" /> New diagram
            </button>
            <div className="mb-2 text-[10px] font-bold uppercase tracking-widest text-slate-400">
              Saved diagrams
            </div>
            <div className="scrollbar-thin min-h-0 flex-1 space-y-1 overflow-y-auto">
              {saved.length ? (
                saved.map((item) => (
                  <div
                    key={item.id}
                    className={cn(
                      "group rounded-xl border p-2.5 transition",
                      item.id === doc.id
                        ? "border-indigo-200 bg-indigo-50"
                        : "border-transparent hover:border-slate-200 hover:bg-white",
                    )}
                  >
                    <button
                      className="w-full text-left"
                      onClick={() => {
                        setDoc(item);
                        setHistory([]);
                        setFuture([]);
                        setSelection(null);
                      }}
                    >
                      <div className="truncate text-xs font-semibold text-slate-700">
                        {item.title}
                      </div>
                      <div className="mt-1 text-[9px] text-slate-400">
                        {item.nodes.length} nodes · {formatDate(item.updatedAt)}
                      </div>
                    </button>
                    <button
                      onClick={() => deleteSaved(item.id)}
                      className="mt-1 hidden text-[9px] text-rose-400 hover:text-rose-600 group-hover:block"
                    >
                      Delete saved copy
                    </button>
                  </div>
                ))
              ) : (
                <p className="px-2 py-5 text-center text-[10px] leading-5 text-slate-400">
                  Your saved diagrams will appear here.
                </p>
              )}
            </div>
            <div className="mt-3 rounded-xl bg-slate-50 p-3 text-[9px] leading-4 text-slate-400">
              Select a tool, then click the canvas. Connectors join two nodes.
              Drag nodes to rearrange.
            </div>
          </aside>

          <main className="scrollbar-thin relative min-w-0 flex-1 overflow-auto bg-[#eef0f6] p-5">
            {connectorFrom ? (
              <div className="absolute left-1/2 top-3 z-10 -translate-x-1/2 rounded-full bg-indigo-600 px-4 py-2 text-[11px] font-medium text-white shadow-lg">
                Now click the destination node · Esc to cancel
              </div>
            ) : null}
            <svg
              ref={svgRef}
              viewBox="0 0 1200 760"
              width={1200 * zoom}
              height={760 * zoom}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              className={cn(
                "diagram-canvas mx-auto rounded-sm bg-white shadow-[0_8px_35px_rgba(40,48,80,0.09)]",
                tool === "pen" && "cursor-crosshair",
                tool === "connector" && "cursor-cell",
                !["select", "pen", "connector"].includes(tool) && "cursor-copy",
              )}
            >
              <defs>
                <pattern
                  id={`grid-${doc.id}`}
                  width="28"
                  height="28"
                  patternUnits="userSpaceOnUse"
                >
                  <circle cx="1" cy="1" r="1" fill="#dfe3ec" />
                </pattern>
                <marker
                  id={`arrow-${doc.id}`}
                  markerWidth="10"
                  markerHeight="10"
                  refX="8"
                  refY="3"
                  orient="auto"
                  markerUnits="strokeWidth"
                >
                  <path d="M0,0 L0,6 L8,3 z" fill="#64748b" />
                </marker>
              </defs>
              <rect width="1200" height="760" fill="#ffffff" />
              <rect width="1200" height="760" fill={`url(#grid-${doc.id})`} />

              {doc.strokes.map((stroke) => (
                <polyline
                  key={stroke.id}
                  data-stroke-id={stroke.id}
                  points={stroke.points.map((point) => `${point.x},${point.y}`).join(" ")}
                  fill="none"
                  stroke={stroke.color}
                  strokeWidth={stroke.width}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity={selection?.kind === "stroke" && selection.id === stroke.id ? 0.55 : 1}
                  onClick={(event) => {
                    if (tool !== "select") return;
                    event.stopPropagation();
                    setSelection({ kind: "stroke", id: stroke.id });
                  }}
                />
              ))}
              {draftStroke ? (
                <polyline
                  points={draftStroke.points.map((point) => `${point.x},${point.y}`).join(" ")}
                  fill="none"
                  stroke={draftStroke.color}
                  strokeWidth={draftStroke.width}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ) : null}

              {doc.edges.map((edge) => {
                const from = doc.nodes.find((node) => node.id === edge.from);
                const to = doc.nodes.find((node) => node.id === edge.to);
                if (!from || !to) return null;
                const x1 = from.x + from.w / 2;
                const y1 = from.y + from.h / 2;
                const x2 = to.x + to.w / 2;
                const y2 = to.y + to.h / 2;
                const selected = selection?.kind === "edge" && selection.id === edge.id;
                return (
                  <g key={edge.id}>
                    <line
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke="transparent"
                      strokeWidth="14"
                      className="cursor-pointer"
                      onClick={(event) => {
                        if (tool !== "select") return;
                        event.stopPropagation();
                        setSelection({ kind: "edge", id: edge.id });
                      }}
                    />
                    <line
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke={selected ? "#4f46e5" : edge.color}
                      strokeWidth={selected ? 3 : 2}
                      markerEnd={`url(#arrow-${doc.id})`}
                      pointerEvents="none"
                    />
                    {edge.label ? (
                      <text
                        x={(x1 + x2) / 2}
                        y={(y1 + y2) / 2 - 8}
                        textAnchor="middle"
                        fontSize="12"
                        fill="#64748b"
                        paintOrder="stroke"
                        stroke="#fff"
                        strokeWidth="5"
                      >
                        {edge.label}
                      </text>
                    ) : null}
                  </g>
                );
              })}

              {doc.nodes.map((node) => {
                const selected = selection?.kind === "node" && selection.id === node.id;
                const lines = wrapLabel(node.label, node.type === "diamond" ? 13 : 23);
                const lineHeight = 18;
                const textY = node.y + node.h / 2 - ((lines.length - 1) * lineHeight) / 2;
                return (
                  <g
                    key={node.id}
                    data-node-id={node.id}
                    className={tool === "select" ? "cursor-move" : "cursor-pointer"}
                  >
                    {node.type === "rect" ? (
                      <rect
                        x={node.x}
                        y={node.y}
                        width={node.w}
                        height={node.h}
                        rx="14"
                        fill={node.fill}
                        stroke={node.stroke}
                        strokeWidth="2"
                      />
                    ) : null}
                    {node.type === "ellipse" ? (
                      <ellipse
                        cx={node.x + node.w / 2}
                        cy={node.y + node.h / 2}
                        rx={node.w / 2}
                        ry={node.h / 2}
                        fill={node.fill}
                        stroke={node.stroke}
                        strokeWidth="2"
                      />
                    ) : null}
                    {node.type === "diamond" ? (
                      <polygon
                        points={`${node.x + node.w / 2},${node.y} ${node.x + node.w},${node.y + node.h / 2} ${node.x + node.w / 2},${node.y + node.h} ${node.x},${node.y + node.h / 2}`}
                        fill={node.fill}
                        stroke={node.stroke}
                        strokeWidth="2"
                      />
                    ) : null}
                    {node.type === "text" ? (
                      <rect
                        x={node.x}
                        y={node.y}
                        width={node.w}
                        height={node.h}
                        fill="transparent"
                        stroke={selected ? node.stroke : "transparent"}
                        strokeDasharray="5 5"
                      />
                    ) : null}
                    <text
                      x={node.x + node.w / 2}
                      y={textY}
                      textAnchor="middle"
                      dominantBaseline="middle"
                      fill={node.textColor}
                      fontSize={node.type === "text" ? 20 : 14}
                      fontWeight={node.type === "text" ? 600 : 550}
                      fontFamily="Inter, Arial, sans-serif"
                      pointerEvents="none"
                    >
                      {lines.map((line, index) => (
                        <tspan
                          key={`${node.id}-${index}`}
                          x={node.x + node.w / 2}
                          dy={index === 0 ? 0 : lineHeight}
                        >
                          {line}
                        </tspan>
                      ))}
                    </text>
                    {selected ? (
                      <rect
                        data-selection-ui="true"
                        x={node.x - 6}
                        y={node.y - 6}
                        width={node.w + 12}
                        height={node.h + 12}
                        rx="18"
                        fill="none"
                        stroke="#6366f1"
                        strokeWidth="1.5"
                        strokeDasharray="5 5"
                        pointerEvents="none"
                      />
                    ) : null}
                  </g>
                );
              })}
            </svg>
          </main>

          <aside className="hidden w-60 shrink-0 flex-col border-l border-slate-200/80 bg-white/75 p-4 md:flex">
            <div className="mb-4 text-[10px] font-bold uppercase tracking-widest text-slate-400">
              {selectedNode ? "Node properties" : "Canvas"}
            </div>
            {selectedNode ? (
              <div className="scrollbar-thin space-y-4 overflow-y-auto">
                <label className="block">
                  <span className="mb-1.5 block text-[10px] font-semibold text-slate-500">
                    Label
                  </span>
                  <textarea
                    value={selectedNode.label}
                    onChange={(event) =>
                      updateSelectedNode({ label: event.target.value })
                    }
                    rows={3}
                    className="w-full resize-none rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-indigo-300 focus:ring-2 focus:ring-indigo-100"
                  />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-[10px] font-semibold text-slate-500">
                    Shape
                  </span>
                  <select
                    value={selectedNode.type}
                    onChange={(event) =>
                      updateSelectedNode(
                        { type: event.target.value as DiagramNode["type"] },
                        true,
                      )
                    }
                    className="h-9 w-full rounded-xl border border-slate-200 bg-white px-2 text-xs outline-none"
                  >
                    <option value="rect">Rounded rectangle</option>
                    <option value="ellipse">Ellipse</option>
                    <option value="diamond">Diamond</option>
                    <option value="text">Plain text</option>
                  </select>
                </label>
                <div>
                  <span className="mb-1.5 block text-[10px] font-semibold text-slate-500">
                    Color
                  </span>
                  <div className="grid grid-cols-6 gap-1.5">
                    {COLORS.map((color) => (
                      <button
                        key={color.stroke}
                        title={color.stroke}
                        onClick={() =>
                          updateSelectedNode(
                            { fill: color.fill, stroke: color.stroke },
                            true,
                          )
                        }
                        className="h-7 rounded-lg border-2 transition hover:scale-105"
                        style={{
                          background: color.fill,
                          borderColor: color.stroke,
                        }}
                      />
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {(["x", "y", "w", "h"] as const).map((key) => (
                    <label key={key} className="block">
                      <span className="mb-1 block text-[9px] font-semibold uppercase text-slate-400">
                        {key === "w" ? "Width" : key === "h" ? "Height" : key.toUpperCase()}
                      </span>
                      <input
                        type="number"
                        value={Math.round(selectedNode[key])}
                        onChange={(event) =>
                          updateSelectedNode({
                            [key]: Math.max(20, Number(event.target.value) || 20),
                          })
                        }
                        className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs outline-none"
                      />
                    </label>
                  ))}
                </div>
                <button
                  onClick={() => {
                    const copy = {
                      ...selectedNode,
                      id: uid("node"),
                      x: selectedNode.x + 28,
                      y: selectedNode.y + 28,
                    };
                    commit((current) => ({
                      ...current,
                      nodes: [...current.nodes, copy],
                    }));
                    setSelection({ kind: "node", id: copy.id });
                  }}
                  className="flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 text-xs font-medium text-slate-500 hover:border-indigo-200 hover:text-indigo-600"
                >
                  <Copy className="h-3.5 w-3.5" /> Duplicate node
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="rounded-2xl bg-gradient-to-br from-indigo-50 to-cyan-50 p-4">
                  <Sparkles className="mb-3 h-5 w-5 text-indigo-500" />
                  <p className="text-xs font-semibold text-slate-700">
                    A drawing you can edit
                  </p>
                  <p className="mt-1.5 text-[10px] leading-5 text-slate-500">
                    Ask Jarvis for a flowchart or build one with the tools.
                    Every node, connector, and pen stroke stays editable.
                  </p>
                </div>
                <div className="space-y-2 text-[10px] text-slate-400">
                  <div className="flex justify-between">
                    <span>Nodes</span>
                    <span className="font-semibold text-slate-600">{doc.nodes.length}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Connectors</span>
                    <span className="font-semibold text-slate-600">{doc.edges.length}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Pen strokes</span>
                    <span className="font-semibold text-slate-600">{doc.strokes.length}</span>
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 p-3 text-[9px] leading-4 text-slate-400">
                  Tip: double-click is not needed. Select any node to edit its
                  label, shape, size, and color here.
                </div>
              </div>
            )}
          </aside>
        </div>
      </section>
    </div>
  );
}