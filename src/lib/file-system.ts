"use client";

import { del, get, set } from "idb-keyval";
import type { FileAction } from "@/lib/protocol";

type PermissionMode = "read" | "readwrite";
type PermissionState = "granted" | "denied" | "prompt";

type PermissionOptions = { mode?: PermissionMode };
type JarvisDirectoryHandle = FileSystemDirectoryHandle & {
  queryPermission?: (options?: PermissionOptions) => Promise<PermissionState>;
  requestPermission?: (options?: PermissionOptions) => Promise<PermissionState>;
  values: () => AsyncIterableIterator<FileSystemHandle>;
};

type DirectoryPickerWindow = Window & {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: PermissionMode;
    startIn?: FileSystemHandle | string;
  }) => Promise<JarvisDirectoryHandle>;
};

export type JarvisFileNode = {
  name: string;
  path: string;
  kind: "file" | "directory";
  children?: JarvisFileNode[];
};

const SKIPPED_DIRECTORIES = new Set([
  ".git",
  "node_modules",
  ".next",
  ".jarvis-backups",
  "dist",
  "build",
  ".cache",
]);

const BLOCKED_WRITE_PREFIXES = [
  ".git/",
  "node_modules/",
  ".next/",
  ".jarvis-backups/",
  "dist/",
  "build/",
];

const BLOCKED_FILES = new Set([
  ".env",
  ".env.local",
  ".env.production",
  ".env.development",
]);

export function supportsDirectoryPicker() {
  return (
    typeof window !== "undefined" &&
    typeof (window as DirectoryPickerWindow).showDirectoryPicker === "function"
  );
}

function folderKey(userId: string) {
  return `jarvis-folder-${userId}`;
}

export async function chooseFolder(userId: string) {
  const picker = (window as DirectoryPickerWindow).showDirectoryPicker;
  if (!picker) {
    throw new Error(
      "Direct folder access needs desktop Chrome or Edge. You can still chat and export generated files.",
    );
  }
  const handle = await picker({
    id: "jarvis-workspace",
    mode: "readwrite",
  });
  try {
    await set(folderKey(userId), handle);
  } catch {
    // Keep the handle active in memory even if IndexedDB is blocked.
  }
  return handle;
}

export async function hasStoredFolder(userId: string) {
  try {
    return Boolean(await get(folderKey(userId)));
  } catch {
    return false;
  }
}

export async function restoreFolder(userId: string, askPermission = false) {
  let handle: JarvisDirectoryHandle | undefined;
  try {
    handle = await get<JarvisDirectoryHandle>(folderKey(userId));
  } catch {
    return null;
  }
  if (!handle) return null;

  const options = { mode: "readwrite" } as const;
  let permission = handle.queryPermission
    ? await handle.queryPermission(options)
    : "granted";

  if (permission !== "granted" && askPermission && handle.requestPermission) {
    permission = await handle.requestPermission(options);
  }

  return permission === "granted" ? handle : null;
}

export async function forgetFolder(userId: string) {
  try {
    await del(folderKey(userId));
  } catch {
    // Ignore storage errors on disconnect.
  }
}

export function normalizeRelativePath(path: string) {
  const normalized = path.trim().replace(/\\/g, "/").replace(/^\.\//, "");
  if (
    !normalized ||
    normalized.startsWith("/") ||
    /^[a-zA-Z]:/.test(normalized) ||
    normalized.includes("\0")
  ) {
    throw new Error("Use a non-empty path relative to the granted folder.");
  }

  const segments = normalized.split("/");
  if (segments.some((segment) => !segment || segment === "." || segment === "..")) {
    throw new Error(`Unsafe file path: ${path}`);
  }
  return segments.join("/");
}

export function assertWritablePath(path: string) {
  const normalized = normalizeRelativePath(path);
  const lower = normalized.toLowerCase();
  if (BLOCKED_FILES.has(lower.split("/").pop() ?? "")) {
    throw new Error("Environment secret files are protected from AI writes.");
  }
  if (
    BLOCKED_WRITE_PREFIXES.some(
      (prefix) => lower.startsWith(prefix) || lower.includes(`/${prefix}`),
    )
  ) {
    throw new Error("This generated or dependency folder is protected.");
  }
  return normalized;
}

async function getDirectory(
  root: JarvisDirectoryHandle,
  path: string,
  create = false,
) {
  let directory = root;
  const segments = path ? normalizeRelativePath(path).split("/") : [];
  for (const segment of segments) {
    directory = (await directory.getDirectoryHandle(segment, {
      create,
    })) as JarvisDirectoryHandle;
  }
  return directory;
}

async function getParentDirectory(
  root: JarvisDirectoryHandle,
  path: string,
  create = false,
) {
  const normalized = normalizeRelativePath(path);
  const segments = normalized.split("/");
  const name = segments.pop()!;
  const directory = await getDirectory(root, segments.join("/"), create);
  return { directory, name };
}

export async function readTextFile(
  root: JarvisDirectoryHandle,
  path: string,
  maxBytes = 1_500_000,
) {
  const normalized = normalizeRelativePath(path);
  const { directory, name } = await getParentDirectory(root, normalized);
  const handle = await directory.getFileHandle(name);
  const file = await handle.getFile();
  if (file.size > maxBytes) {
    throw new Error(`${name} is larger than ${formatBytes(maxBytes)}.`);
  }

  const probe = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
  if (probe.includes(0)) {
    throw new Error(`${name} appears to be a binary file.`);
  }
  return file.text();
}

export async function writeTextFile(
  root: JarvisDirectoryHandle,
  path: string,
  content: string,
) {
  const normalized = assertWritablePath(path);
  if (new Blob([content]).size > 1_000_000) {
    throw new Error(`${normalized} is too large for a single AI write.`);
  }
  const { directory, name } = await getParentDirectory(root, normalized, true);
  const handle = await directory.getFileHandle(name, { create: true });
  const writable = await handle.createWritable();
  await writable.write(content);
  await writable.close();
}

export async function createDirectory(
  root: JarvisDirectoryHandle,
  path: string,
) {
  await getDirectory(root, assertWritablePath(path), true);
}

export async function deleteFile(root: JarvisDirectoryHandle, path: string) {
  const normalized = assertWritablePath(path);
  const { directory, name } = await getParentDirectory(root, normalized);
  await directory.removeEntry(name);
}

export async function buildFileTree(
  root: JarvisDirectoryHandle,
  maxEntries = 700,
) {
  let count = 0;

  async function walk(
    directory: JarvisDirectoryHandle,
    prefix: string,
    depth: number,
  ): Promise<JarvisFileNode[]> {
    if (depth > 7 || count >= maxEntries) return [];
    const nodes: JarvisFileNode[] = [];
    const handles: FileSystemHandle[] = [];

    for await (const handle of directory.values()) {
      handles.push(handle);
      if (handles.length >= maxEntries) break;
    }

    handles.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === "directory" ? -1 : 1;
      return a.name.localeCompare(b.name, undefined, { numeric: true });
    });

    for (const handle of handles) {
      if (count >= maxEntries) break;
      const path = prefix ? `${prefix}/${handle.name}` : handle.name;
      if (handle.kind === "directory") {
        if (SKIPPED_DIRECTORIES.has(handle.name)) continue;
        count += 1;
        nodes.push({
          name: handle.name,
          path,
          kind: "directory",
          children:
            depth < 7
              ? await walk(handle as JarvisDirectoryHandle, path, depth + 1)
              : [],
        });
      } else {
        count += 1;
        nodes.push({ name: handle.name, path, kind: "file" });
      }
    }
    return nodes;
  }

  return walk(root, "", 0);
}

export async function verifyJarvisSource(root: JarvisDirectoryHandle) {
  try {
    const packageJson = await readTextFile(root, "package.json", 200_000);
    const parsed = JSON.parse(packageJson) as {
      dependencies?: Record<string, string>;
    };
    if (!parsed.dependencies?.next) return false;
    await readTextFile(root, "src/app/page.tsx", 100_000);
    return true;
  } catch {
    return false;
  }
}

export async function backupBeforeChange(
  root: JarvisDirectoryHandle,
  batchId: string,
  path: string,
) {
  try {
    const content = await readTextFile(root, path, 2_000_000);
    const safeBatch = batchId.replace(/[^a-zA-Z0-9_-]/g, "-");
    const backupPath = `.jarvis-backups/${safeBatch}/${path}`;
    const { directory, name } = await getParentDirectory(root, backupPath, true);
    const handle = await directory.getFileHandle(name, { create: true });
    const writable = await handle.createWritable();
    await writable.write(content);
    await writable.close();
    return true;
  } catch {
    return false;
  }
}

export async function applyFileActions(
  root: JarvisDirectoryHandle,
  actions: FileAction[],
  batchId: string,
  onProgress?: (message: string) => void,
) {
  let changed = 0;
  for (const action of actions) {
    const path = assertWritablePath(action.path);
    if (action.type === "mkdir") {
      onProgress?.(`Creating folder ${path}`);
      await createDirectory(root, path);
    } else if (action.type === "delete") {
      onProgress?.(`Backing up and deleting ${path}`);
      await backupBeforeChange(root, batchId, path);
      await deleteFile(root, path);
    } else if (action.type === "replace") {
      if (action.search.length > 100_000) {
        throw new Error(`The search block for ${path} is too large.`);
      }
      onProgress?.(`Editing ${path}`);
      const current = await readTextFile(root, path, 2_000_000);
      const first = current.indexOf(action.search);
      if (first < 0) {
        throw new Error(
          `Could not find the exact search block in ${path}. Ask Jarvis to read the latest file and try again.`,
        );
      }
      if (current.indexOf(action.search, first + 1) >= 0) {
        throw new Error(
          `The search block for ${path} is not unique. No change was made to that file.`,
        );
      }
      await backupBeforeChange(root, batchId, path);
      await writeTextFile(
        root,
        path,
        current.slice(0, first) +
          action.replace +
          current.slice(first + action.search.length),
      );
    } else {
      onProgress?.(`Writing ${path}`);
      await backupBeforeChange(root, batchId, path);
      await writeTextFile(root, path, action.content);
    }
    changed += 1;
  }
  return changed;
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export type { JarvisDirectoryHandle };