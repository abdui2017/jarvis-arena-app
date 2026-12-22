"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  File,
  FilePlus2,
  Folder,
  FolderOpen,
  FolderInput,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import {
  backupBeforeChange,
  createDirectory,
  deleteFile,
  formatBytes,
  readTextFile,
  writeTextFile,
  type JarvisDirectoryHandle,
  type JarvisFileNode,
} from "@/lib/file-system";
import { cn, uid } from "@/lib/utils";

function countFiles(nodes: JarvisFileNode[]): number {
  return nodes.reduce(
    (total, node) =>
      total + (node.kind === "file" ? 1 : countFiles(node.children ?? [])),
    0,
  );
}

export function FilesPanel({
  open,
  userId,
  root,
  tree,
  isSource,
  loading,
  contextPaths,
  autoApply,
  onAutoApplyChange,
  onToggleContext,
  onChooseFolder,
  onDisconnect,
  onRefresh,
  onSelfEdit,
  onClose,
  onToast,
}: {
  open: boolean;
  userId: string;
  root: JarvisDirectoryHandle | null;
  tree: JarvisFileNode[];
  isSource: boolean;
  loading: boolean;
  contextPaths: string[];
  autoApply: boolean;
  onAutoApplyChange: (value: boolean) => void;
  onToggleContext: (path: string) => void;
  onChooseFolder: () => void;
  onDisconnect: () => void;
  onRefresh: () => void;
  onSelfEdit: () => void;
  onClose: () => void;
  onToast: (message: string, tone?: "success" | "error") => void;
}) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [openPath, setOpenPath] = useState<string | null>(null);
  const [content, setContent] = useState("");
  const [savedContent, setSavedContent] = useState("");
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [newPath, setNewPath] = useState("");
  const [showNew, setShowNew] = useState(false);
  const fileCount = useMemo(() => countFiles(tree), [tree]);

  useEffect(() => {
    if (!root) {
      setOpenPath(null);
      setContent("");
      setSavedContent("");
    }
  }, [root]);

  async function openFile(path: string) {
    if (!root) return;
    setReading(true);
    setOpenPath(path);
    try {
      const value = await readTextFile(root, path);
      setContent(value);
      setSavedContent(value);
    } catch (error) {
      setContent("");
      setSavedContent("");
      onToast(
        error instanceof Error ? error.message : "Could not read this file.",
        "error",
      );
    } finally {
      setReading(false);
    }
  }

  async function saveOpenFile() {
    if (!root || !openPath) return;
    setSaving(true);
    try {
      await backupBeforeChange(root, uid("manual"), openPath);
      await writeTextFile(root, openPath, content);
      setSavedContent(content);
      onToast(`Saved ${openPath}`);
      onRefresh();
    } catch (error) {
      onToast(
        error instanceof Error ? error.message : "Could not save this file.",
        "error",
      );
    } finally {
      setSaving(false);
    }
  }

  async function createNewFile() {
    if (!root || !newPath.trim()) return;
    try {
      const path = newPath.trim();
      if (path.endsWith("/")) {
        await createDirectory(root, path.slice(0, -1));
        onToast(`Created folder ${path}`);
      } else {
        await writeTextFile(root, path, "");
        onToast(`Created ${path}`);
        await openFile(path);
      }
      setNewPath("");
      setShowNew(false);
      onRefresh();
    } catch (error) {
      onToast(
        error instanceof Error ? error.message : "Could not create this path.",
        "error",
      );
    }
  }

  async function removeOpenFile() {
    if (!root || !openPath) return;
    if (!window.confirm(`Move ${openPath} to a Jarvis backup and delete it?`)) {
      return;
    }
    try {
      await backupBeforeChange(root, uid("delete"), openPath);
      await deleteFile(root, openPath);
      onToast(`Deleted ${openPath}; a backup was kept`);
      setOpenPath(null);
      setContent("");
      setSavedContent("");
      onRefresh();
    } catch (error) {
      onToast(
        error instanceof Error ? error.message : "Could not delete this file.",
        "error",
      );
    }
  }

  if (!open) return null;

  function TreeNode({ node, depth = 0 }: { node: JarvisFileNode; depth?: number }) {
    const isDirectory = node.kind === "directory";
    const isExpanded = expanded.has(node.path);
    const isOpen = openPath === node.path;
    const inContext = contextPaths.includes(node.path);

    return (
      <div>
        <div
          className={cn(
            "group flex h-8 items-center gap-1 rounded-lg pr-1.5 text-xs transition",
            isOpen
              ? "bg-indigo-50 text-indigo-700"
              : "text-slate-500 hover:bg-slate-100/80 hover:text-slate-700",
          )}
          style={{ paddingLeft: `${6 + depth * 13}px` }}
        >
          <button
            onClick={() => {
              if (isDirectory) {
                setExpanded((current) => {
                  const next = new Set(current);
                  if (next.has(node.path)) next.delete(node.path);
                  else next.add(node.path);
                  return next;
                });
              } else {
                void openFile(node.path);
              }
            }}
            className="flex min-w-0 flex-1 items-center gap-1.5 py-1 text-left"
          >
            {isDirectory ? (
              isExpanded ? (
                <ChevronDown className="h-3 w-3 shrink-0 text-slate-400" />
              ) : (
                <ChevronRight className="h-3 w-3 shrink-0 text-slate-400" />
              )
            ) : (
              <span className="w-3 shrink-0" />
            )}
            {isDirectory ? (
              isExpanded ? (
                <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-500" />
              ) : (
                <Folder className="h-3.5 w-3.5 shrink-0 text-amber-500" />
              )
            ) : (
              <File className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            )}
            <span className="truncate">{node.name}</span>
          </button>
          {!isDirectory ? (
            <button
              onClick={() => onToggleContext(node.path)}
              title={inContext ? "Remove from AI context" : "Add to AI context"}
              className={cn(
                "grid h-6 w-6 shrink-0 place-items-center rounded-md transition",
                inContext
                  ? "bg-indigo-100 text-indigo-600"
                  : "text-slate-300 opacity-0 hover:bg-indigo-50 hover:text-indigo-500 group-hover:opacity-100",
              )}
            >
              {inContext ? (
                <Check className="h-3 w-3" />
              ) : (
                <Plus className="h-3 w-3" />
              )}
            </button>
          ) : null}
        </div>
        {isDirectory && isExpanded
          ? node.children?.map((child) => (
              <TreeNode key={child.path} node={child} depth={depth + 1} />
            ))
          : null}
      </div>
    );
  }

  return (
    <aside className="panel-enter fixed inset-y-0 right-0 z-[60] flex w-full max-w-[410px] flex-col border-l border-slate-200 bg-white shadow-2xl shadow-slate-900/10 sm:relative sm:inset-auto sm:z-20 sm:h-full sm:w-[380px] sm:max-w-none sm:shrink-0 sm:shadow-none">
      <header className="flex h-[68px] shrink-0 items-center gap-3 border-b border-slate-100 px-4">
        <div className="grid h-9 w-9 place-items-center rounded-xl bg-amber-50 text-amber-600">
          <FolderOpen className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">Computer workspace</h2>
          <p className="truncate text-[10px] text-slate-400">
            {root ? `${root.name} · ${fileCount} files` : "No folder connected"}
          </p>
        </div>
        {root ? (
          <>
            <button
              onClick={onRefresh}
              disabled={loading}
              title="Refresh folder"
              className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            >
              <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
            </button>
            <button
              onClick={() => setShowNew((value) => !value)}
              title="New file or folder"
              className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-indigo-50 hover:text-indigo-600"
            >
              <FilePlus2 className="h-4 w-4" />
            </button>
          </>
        ) : null}
        <button
          onClick={onClose}
          className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100"
          aria-label="Close files panel"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      {!root ? (
        <div className="scrollbar-thin flex-1 overflow-y-auto p-5">
          <div className="rounded-3xl border border-dashed border-indigo-200 bg-gradient-to-br from-indigo-50/80 to-cyan-50/60 p-6 text-center">
            <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-white text-indigo-500 shadow-sm">
              <FolderInput className="h-6 w-6" />
            </div>
            <h3 className="text-sm font-semibold text-slate-800">
              Give Jarvis a workspace
            </h3>
            <p className="mt-2 text-xs leading-6 text-slate-500">
              Choose one folder and Jarvis can read everything inside it. Writes
              are limited to that folder and can always be reviewed first.
            </p>
            <button
              onClick={onChooseFolder}
              className="mt-5 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-slate-900 text-xs font-semibold text-white transition hover:bg-indigo-600"
            >
              <FolderInput className="h-4 w-4" /> Choose a folder
            </button>
          </div>
          <div className="mt-5 space-y-3">
            {[
              ["Read context", "Add any text file to the AI conversation."],
              ["Create and edit", "Approve generated files before they are written."],
              ["Self-edit", "Select the Jarvis source folder to propose upgrades."],
            ].map(([title, description]) => (
              <div key={title} className="flex gap-3 rounded-2xl bg-slate-50 p-3.5">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                <div>
                  <div className="text-xs font-semibold text-slate-700">{title}</div>
                  <div className="mt-1 text-[10px] leading-4 text-slate-400">
                    {description}
                  </div>
                </div>
              </div>
            ))}
          </div>
          <p className="mt-5 text-center text-[9px] leading-4 text-slate-400">
            Direct folder access works in desktop Chrome and Edge. Jarvis never
            receives access outside the folder you choose.
          </p>
        </div>
      ) : (
        <>
          <div className="shrink-0 border-b border-slate-100 p-3">
            <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2.5 text-[10px] text-emerald-700">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              <span className="min-w-0 flex-1">
                Read/write granted for <strong>{root.name}</strong> only
              </span>
              <button
                onClick={onDisconnect}
                className="font-semibold text-emerald-600 underline decoration-emerald-300 underline-offset-2 hover:text-rose-500"
              >
                Disconnect
              </button>
            </div>

            {showNew ? (
              <div className="mt-2 flex gap-1.5">
                <input
                  autoFocus
                  value={newPath}
                  onChange={(event) => setNewPath(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void createNewFile();
                    if (event.key === "Escape") setShowNew(false);
                  }}
                  placeholder="src/hello.ts or new-folder/"
                  className="h-9 min-w-0 flex-1 rounded-lg border border-slate-200 px-2.5 font-mono text-[10px] outline-none focus:border-indigo-300"
                />
                <button
                  onClick={() => void createNewFile()}
                  className="h-9 rounded-lg bg-indigo-600 px-3 text-[10px] font-semibold text-white"
                >
                  Create
                </button>
              </div>
            ) : null}

            <div className="mt-2 flex items-center justify-between gap-3 px-1">
              <label className="flex cursor-pointer items-center gap-2 text-[10px] text-slate-500">
                <input
                  type="checkbox"
                  checked={autoApply}
                  onChange={(event) => onAutoApplyChange(event.target.checked)}
                  className="h-3.5 w-3.5 accent-indigo-600"
                />
                Auto-apply AI file actions this session
              </label>
              {isSource ? (
                <span className="shrink-0 rounded-md bg-violet-50 px-2 py-1 text-[9px] font-semibold text-violet-600">
                  SOURCE
                </span>
              ) : null}
            </div>
            {autoApply ? (
              <p className="mt-1.5 px-1 text-[9px] leading-4 text-amber-600">
                AI actions will run without another prompt. Backups are still
                created before changes.
              </p>
            ) : null}
          </div>

          <div
            className={cn(
              "scrollbar-thin min-h-0 overflow-y-auto p-2",
              openPath ? "h-[38%] shrink-0 border-b border-slate-100" : "flex-1",
            )}
          >
            {loading ? (
              <div className="space-y-2 p-2">
                {[1, 2, 3, 4, 5].map((item) => (
                  <div
                    key={item}
                    className="h-7 animate-pulse rounded-lg bg-slate-100"
                  />
                ))}
              </div>
            ) : tree.length ? (
              tree.map((node) => <TreeNode key={node.path} node={node} />)
            ) : (
              <p className="p-5 text-center text-xs text-slate-400">
                This folder is empty.
              </p>
            )}
          </div>

          {openPath ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex h-10 shrink-0 items-center gap-2 border-b border-slate-100 bg-slate-50/70 px-3">
                <Code2 className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-slate-500">
                  {openPath}
                </span>
                {content !== savedContent ? (
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                ) : null}
                <button
                  onClick={() => void saveOpenFile()}
                  disabled={saving || reading || content === savedContent}
                  className="flex h-7 items-center gap-1 rounded-md px-2 text-[10px] font-semibold text-indigo-600 hover:bg-indigo-50 disabled:opacity-30"
                >
                  <Save className="h-3 w-3" /> {saving ? "Saving" : "Save"}
                </button>
                <button
                  onClick={() => void removeOpenFile()}
                  title="Delete with backup"
                  className="grid h-7 w-7 place-items-center rounded-md text-slate-300 hover:bg-rose-50 hover:text-rose-500"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
              {reading ? (
                <div className="grid flex-1 place-items-center text-xs text-slate-400">
                  Reading file…
                </div>
              ) : (
                <textarea
                  value={content}
                  onChange={(event) => setContent(event.target.value)}
                  onKeyDown={(event) => {
                    if ((event.metaKey || event.ctrlKey) && event.key === "s") {
                      event.preventDefault();
                      void saveOpenFile();
                    }
                  }}
                  spellCheck={false}
                  className="scrollbar-thin min-h-0 flex-1 resize-none bg-[#fafbfe] p-3 font-mono text-[11px] leading-5 text-slate-700 outline-none"
                  aria-label={`Editing ${openPath}`}
                />
              )}
              <div className="flex shrink-0 items-center justify-between border-t border-slate-100 px-3 py-1.5 text-[9px] text-slate-400">
                <span>{formatBytes(new Blob([content]).size)}</span>
                <span>Ctrl/Cmd + S to save</span>
              </div>
            </div>
          ) : (
            <div className="shrink-0 border-t border-slate-100 p-3">
              <button
                onClick={onSelfEdit}
                className={cn(
                  "flex w-full items-center gap-3 rounded-2xl border p-3 text-left transition",
                  isSource
                    ? "border-violet-200 bg-violet-50 hover:border-violet-300"
                    : "border-slate-200 bg-slate-50 hover:border-indigo-200",
                )}
              >
                <div
                  className={cn(
                    "grid h-9 w-9 shrink-0 place-items-center rounded-xl",
                    isSource
                      ? "bg-violet-100 text-violet-600"
                      : "bg-white text-slate-400",
                  )}
                >
                  <Code2 className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-slate-700">
                    {isSource ? "Self-edit Jarvis" : "Connect source to self-edit"}
                  </div>
                  <div className="mt-0.5 text-[9px] leading-4 text-slate-400">
                    {isSource
                      ? "Propose source upgrades · rebuild to apply"
                      : "Choose the Jarvis Next.js project folder"}
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 text-slate-300" />
              </button>
            </div>
          )}
        </>
      )}
    </aside>
  );
}
