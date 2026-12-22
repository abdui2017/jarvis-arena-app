"use client";

import {
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AlertCircle,
  ArrowUp,
  Brain,
  Check,
  CheckCheck,
  ChevronRight,
  Code2,
  Copy,
  Cpu,
  Download,
  FileCode2,
  FolderInput,
  FolderOpen,
  Loader2,
  Menu,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Send,
  Settings,
  Shapes,
  Sparkles,
  Square,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { DiagramStudio } from "@/components/diagram-studio";
import { FilesPanel } from "@/components/files-panel";
import { JarvisLogo, ThinkingOrb } from "@/components/jarvis-logo";
import { LockScreen } from "@/components/lock-screen";
import { Markdown } from "@/components/markdown";
import { SettingsDialog } from "@/components/settings-dialog";
import {
  applyFileActions,
  backupBeforeChange,
  buildFileTree,
  chooseFolder,
  forgetFolder,
  hasStoredFolder,
  readTextFile,
  restoreFolder,
  verifyJarvisSource,
  writeTextFile,
  type JarvisDirectoryHandle,
  type JarvisFileNode,
} from "@/lib/file-system";
import {
  DEFAULT_SETTINGS,
  buildSystemPrompt,
  parseDiagrams,
  parseFileActionBatches,
  titleFromMessage,
  visibleMessageContent,
  type AppSettings,
  type ChatMessage,
  type Conversation,
  type DiagramDocument,
  type FileActionBatch,
} from "@/lib/protocol";
import { CLOUD_MODELS } from "@/lib/cloud-models";
import {
  SMART_MODELS,
  preloadSmartAI,
  stopSmartChat,
  streamSmartChat,
} from "@/lib/puter-ai";
import { stopCloudChat, streamCloudChat } from "@/lib/cloud-ai";
import {
  apiPost,
  getSessionToken,
  parseJsonResponse,
  setSessionToken,
} from "@/lib/session-client";
import {
  cn,
  downloadText,
  formatDate,
  uid,
} from "@/lib/utils";

type AppUser = { id: string; name: string };
type Toast = { id: string; message: string; tone: "success" | "error" };
type DialogState =
  | { type: "diagram" }
  | { type: "self-edit" }
  | { type: "save-code"; code: string; language: string }
  | { type: "rename"; conversation: Conversation }
  | { type: "delete-chat"; conversation: Conversation }
  | null;

type SendOptions = {
  content?: string;
  forceDiagram?: boolean;
  selfEdit?: boolean;
  contextOverride?: string[];
};

const SUGGESTIONS = [
  {
    icon: <Code2 className="h-4 w-4" />,
    title: "Build something",
    description: "Create a polished web page or app",
    prompt: "Build a beautiful responsive landing page for a productivity app. Include the complete HTML, CSS, and JavaScript.",
  },
  {
    icon: <Shapes className="h-4 w-4" />,
    title: "Draw a system",
    description: "Turn an idea into an editable diagram",
    diagram: true,
  },
  {
    icon: <FolderOpen className="h-4 w-4" />,
    title: "Work with my files",
    description: "Read, create, and improve a local project",
    files: true,
  },
  {
    icon: <Brain className="h-4 w-4" />,
    title: "Think it through",
    description: "Plan, learn, write, or solve a problem",
    prompt: "Help me make a practical seven-day plan to learn a new skill. Ask me which skill first.",
  },
];

export function JarvisApp() {
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<AppUser | null>(null);
  const [sessionToken, setSessionTokenState] = useState<string | null>(null);
  const [lockNotice, setLockNotice] = useState("");
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(
    null,
  );
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [streamingContent, setStreamingContent] = useState("");
  const [answeringWith, setAnsweringWith] = useState<string | null>(null);
  const [isReasoning, setIsReasoning] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [filesOpen, setFilesOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [folderRoot, setFolderRoot] = useState<JarvisDirectoryHandle | null>(
    null,
  );
  const [savedFolder, setSavedFolder] = useState(false);
  const [fileTree, setFileTree] = useState<JarvisFileNode[]>([]);
  const [folderLoading, setFolderLoading] = useState(false);
  const [isSourceFolder, setIsSourceFolder] = useState(false);
  const [contextPaths, setContextPaths] = useState<string[]>([]);
  const [autoApply, setAutoApply] = useState(false);
  const [appliedBatches, setAppliedBatches] = useState<
    Record<string, "applied" | "dismissed">
  >({});
  const [applyingBatch, setApplyingBatch] = useState("");
  const [diagramOpen, setDiagramOpen] = useState(false);
  const [activeDiagram, setActiveDiagram] = useState<DiagramDocument | null>(
    null,
  );
  const [dialog, setDialog] = useState<DialogState>(null);
  const [dialogInput, setDialogInput] = useState("");
  const [dialogBusy, setDialogBusy] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [copiedMessage, setCopiedMessage] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const stoppedRef = useRef(false);
  const sessionTokenRef = useRef<string | null>(null);

  const activeConversation = conversations.find(
    (conversation) => conversation.id === activeConversationId,
  );
  const filteredConversations = conversations.filter((conversation) =>
    conversation.title.toLowerCase().includes(search.toLowerCase()),
  );
  const selectedCloudModel =
    CLOUD_MODELS.find((model) => model.id === settings.cloudModel) ??
    CLOUD_MODELS[0];
  const selectedPuterModel =
    SMART_MODELS.find((model) => model.id === settings.smartModel) ??
    SMART_MODELS[0];
  const effectiveEngine = settings.engine;

  const toast = useCallback(
    (message: string, tone: "success" | "error" = "success") => {
      const id = uid("toast");
      setToasts((items) => [...items.slice(-3), { id, message, tone }]);
      setTimeout(() => {
        setToasts((items) => items.filter((item) => item.id !== id));
      }, 4200);
    },
    [],
  );

  const updateToken = useCallback((token: string | null) => {
    sessionTokenRef.current = token;
    setSessionTokenState(token);
    setSessionToken(token);
  }, []);

  const refreshConversations = useCallback(async () => {
    try {
      const response = await apiPost(
        "/api/chats/list",
        {},
        { tokenOverride: sessionTokenRef.current },
      );
      if (!response.ok) return;
      const { data } = await parseJsonResponse<{
        conversations?: Conversation[];
      }>(response);
      setConversations(data.conversations ?? []);
    } catch {
      // The current in-memory chat remains usable if the database is offline.
    }
  }, []);

  useEffect(() => {
    const initialToken = getSessionToken();
    sessionTokenRef.current = initialToken;
    setSessionTokenState(initialToken);
    apiPost("/api/auth/session", {}, { tokenOverride: initialToken })
      .then((response) => parseJsonResponse<{ user?: AppUser | null }>(response))
      .then(({ data }) => {
        if (data.user) {
          setUser(data.user);
        } else {
          updateToken(null);
        }
      })
      .catch(() => undefined)
      .finally(() => setBooting(false));
  }, [updateToken]);

  useEffect(() => {
    if (settings.engine === "puter") {
      preloadSmartAI();
    }
  }, [settings.engine]);

  useEffect(() => {
    if (!user) return;
    try {
      const saved = localStorage.getItem(`jarvis-settings-${user.id}`);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<AppSettings>;
        const rawEngine = (parsed as Record<string, unknown>).engine;
        setSettings({
          ...DEFAULT_SETTINGS,
          temperature:
            typeof parsed.temperature === "number"
              ? Math.max(0.1, Math.min(1.2, parsed.temperature))
              : DEFAULT_SETTINGS.temperature,
          directMode:
            typeof parsed.directMode === "boolean"
              ? parsed.directMode
              : DEFAULT_SETTINGS.directMode,
          cloudModel: CLOUD_MODELS.some(
            (model) => model.id === parsed.cloudModel,
          )
            ? parsed.cloudModel!
            : DEFAULT_SETTINGS.cloudModel,
          smartModel: SMART_MODELS.some(
            (model) => model.id === parsed.smartModel,
          )
            ? parsed.smartModel!
            : DEFAULT_SETTINGS.smartModel,
          engine: rawEngine === "puter" ? "puter" : "cloud",
        });
      }
    } catch {
      // Defaults are fine.
    }
    void refreshConversations();

    void (async () => {
      try {
        const hasSaved = await hasStoredFolder(user.id);
        setSavedFolder(hasSaved);
        if (!hasSaved) return;
        const restored = await restoreFolder(user.id, false);
        if (restored) {
          setFolderRoot(restored);
          await hydrateFolder(restored);
        }
      } catch {
        // IndexedDB may be unavailable in strict embedded browser contexts.
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, refreshConversations]);

  useEffect(() => {
    if (!user) return;
    try {
      localStorage.setItem(
        `jarvis-settings-${user.id}`,
        JSON.stringify(settings),
      );
    } catch {
      // Storage may be blocked in restricted browser contexts.
    }
  }, [settings, user]);

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    element.scrollTo({ top: element.scrollHeight, behavior: "smooth" });
  }, [messages, streamingContent, activeConversationId]);

  useEffect(() => {
    const textarea = composerRef.current;
    if (!textarea) return;
    textarea.style.height = "0px";
    textarea.style.height = `${Math.min(190, Math.max(54, textarea.scrollHeight))}px`;
  }, [input]);

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        startNewChat();
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);

  async function hydrateFolder(root: JarvisDirectoryHandle) {
    setFolderLoading(true);
    try {
      const [tree, source] = await Promise.all([
        buildFileTree(root),
        verifyJarvisSource(root),
      ]);
      setFileTree(tree);
      setIsSourceFolder(source);
      setSavedFolder(true);
    } catch (error) {
      toast(
        error instanceof Error ? error.message : "Could not read this folder.",
        "error",
      );
    } finally {
      setFolderLoading(false);
    }
  }

  async function connectFolder() {
    if (!user) return;
    try {
      let root: JarvisDirectoryHandle | null = null;
      if (savedFolder) root = await restoreFolder(user.id, true);
      if (!root) root = await chooseFolder(user.id);
      setFolderRoot(root);
      setContextPaths([]);
      await hydrateFolder(root);
      setFilesOpen(true);
      toast(`Connected ${root.name}`);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      toast(
        error instanceof Error ? error.message : "Could not connect the folder.",
        "error",
      );
    }
  }

  async function disconnectFolder() {
    if (!user) return;
    await forgetFolder(user.id);
    setFolderRoot(null);
    setSavedFolder(false);
    setFileTree([]);
    setContextPaths([]);
    setIsSourceFolder(false);
    setAutoApply(false);
    toast("Folder disconnected. Browser permission can also be reset in site settings.");
  }

  function startNewChat() {
    setActiveConversationId(null);
    setMessages([]);
    setInput("");
    setStreamingContent("");
    setSidebarOpen(false);
    setTimeout(() => composerRef.current?.focus(), 50);
  }

  async function openConversation(id: string) {
    if (streaming) return;
    try {
      const response = await apiPost(
        `/api/chats/${id}`,
        { action: "get" },
        { tokenOverride: sessionTokenRef.current },
      );
      const { data } = await parseJsonResponse<{
        messages?: ChatMessage[];
        error?: string;
      }>(response);
      if (response.status === 401) {
        updateToken(null);
        setLockNotice("Your session expired. Please enter your password again.");
        setUser(null);
        return;
      }
      if (!response.ok) {
        throw new Error(
          data.error || `Could not open this chat (HTTP ${response.status}).`,
        );
      }
      setActiveConversationId(id);
      setMessages(
        (data.messages ?? []).map((message: ChatMessage) => ({
          ...message,
          createdAt: message.createdAt,
        })),
      );
      setSidebarOpen(false);
    } catch (error) {
      toast(
        error instanceof Error ? error.message : "Could not open this chat.",
        "error",
      );
    }
  }

  async function confirmDeleteConversation(conversation: Conversation) {
    setDialogBusy(true);
    try {
      const response = await apiPost(
        `/api/chats/${conversation.id}`,
        { action: "delete" },
        { tokenOverride: sessionTokenRef.current },
      );
      if (!response.ok) throw new Error("Delete failed");
      setConversations((items) =>
        items.filter((item) => item.id !== conversation.id),
      );
      if (activeConversationId === conversation.id) startNewChat();
      setDialog(null);
      toast("Conversation deleted");
    } catch {
      toast("Could not delete the conversation.", "error");
    } finally {
      setDialogBusy(false);
    }
  }

  async function confirmRenameConversation(
    conversation: Conversation,
    title: string,
  ) {
    if (!title.trim()) return;
    setDialogBusy(true);
    try {
      const response = await apiPost(
        `/api/chats/${conversation.id}`,
        { action: "rename", title: title.trim() },
        { tokenOverride: sessionTokenRef.current },
      );
      const { data } = await parseJsonResponse<{
        conversation?: Conversation;
        error?: string;
      }>(response);
      if (!response.ok || !data.conversation) {
        throw new Error(data.error || "Rename failed");
      }
      setConversations((items) =>
        items.map((item) =>
          item.id === conversation.id ? data.conversation! : item,
        ),
      );
      setDialog(null);
    } catch {
      toast("Could not rename the conversation.", "error");
    } finally {
      setDialogBusy(false);
    }
  }

  async function persistMessage(
    conversationId: string,
    role: "user" | "assistant",
    content: string,
  ) {
    try {
      const response = await apiPost(
        `/api/chats/${conversationId}/messages`,
        { role, content },
        { tokenOverride: sessionTokenRef.current },
      );
      if (!response.ok) throw new Error("Save failed");
      const { data } = await parseJsonResponse<{ title?: string }>(response);
      return data;
    } catch {
      toast("This message could not be saved to the database.", "error");
      return null;
    }
  }

  async function readFileContext(paths: string[]) {
    if (!folderRoot || !paths.length) return "";
    let remaining = 12_000;
    const chunks: string[] = [];
    for (const path of paths.slice(0, 8)) {
      if (remaining <= 400) break;
      try {
        const content = await readTextFile(folderRoot, path, 400_000);
        const clipped = content.slice(0, Math.min(remaining, 6_000));
        chunks.push(`--- FILE: ${path} ---\n${clipped}`);
        remaining -= clipped.length;
      } catch {
        chunks.push(`--- FILE: ${path} ---\n[Could not read this file as text]`);
      }
    }
    return chunks.join("\n\n");
  }

  async function sendMessage(options: SendOptions = {}) {
    const content = (options.content ?? input).trim();
    if (!content || streaming || !user) return;

    let conversationId = activeConversationId;
    if (!conversationId) {
      try {
        const response = await apiPost(
          "/api/chats",
          { title: titleFromMessage(content) },
          { tokenOverride: sessionTokenRef.current },
        );
        const { data } = await parseJsonResponse<{
          conversation?: Conversation;
          error?: string;
        }>(response);
        if (response.status === 401) {
          updateToken(null);
          setLockNotice("Session expired. Please enter your password again.");
          setUser(null);
          return;
        }
        if (!response.ok || !data?.conversation?.id) {
          throw new Error(
            data?.error ||
              `Could not create a saved conversation (HTTP ${response.status}).`,
          );
        }
        conversationId = data.conversation.id;
        setActiveConversationId(conversationId);
        setConversations((items) => [data.conversation!, ...items]);
      } catch (error) {
        toast(
          error instanceof Error
            ? error.message
            : "Could not create a saved conversation.",
          "error",
        );
        return;
      }
    }

    const userMessage: ChatMessage = {
      id: uid("user"),
      role: "user",
      content,
      createdAt: new Date().toISOString(),
    };
    const priorMessages = [...messages, userMessage];
    setMessages(priorMessages);
    setInput("");
    setStreaming(true);
    setStreamingContent("");
    setIsReasoning(false);
    stoppedRef.current = false;

    const userSavePromise = persistMessage(
      conversationId,
      "user",
      content,
    ).then((saved) => {
      const nextTitle = saved?.title;
      if (nextTitle) {
        setConversations((items) =>
          items.map((item) =>
            item.id === conversationId
              ? {
                  ...item,
                  title: nextTitle,
                  updatedAt: new Date().toISOString(),
                }
              : item,
          ),
        );
      }
    });

    const contextList = options.contextOverride ?? contextPaths;
    const fileContext = await readFileContext(contextList);
    let modelUserContent = content;
    if (options.forceDiagram) {
      modelUserContent +=
        "\n\nCreate an editable visual diagram for this request. Include the required jarvis-diagram JSON block.";
    }
    if (options.selfEdit) {
      modelUserContent +=
        "\n\nThis is a self-edit request. Inspect the attached Jarvis source context and return one complete jarvis-actions batch with the files to change. Explain the upgrade briefly. Do not claim the running app has changed until the user rebuilds it.";
    }
    if (fileContext) {
      modelUserContent += `\n\n<granted_folder_context>\n${fileContext}\n</granted_folder_context>`;
    }

    const olderMessages: Array<{
      role: "user" | "assistant" | "system";
      content: string;
    }> = [];
    let historyBudget = 10_000;
    for (const message of priorMessages.slice(0, -1).slice(-14).reverse()) {
      if (historyBudget <= 200) break;
      const clipped = message.content.slice(0, Math.min(3_500, historyBudget));
      olderMessages.unshift({ role: message.role, content: clipped });
      historyBudget -= clipped.length;
    }
    const modelMessages: Array<{
      role: "system" | "user" | "assistant";
      content: string;
    }> = [
      {
        role: "system",
        content: buildSystemPrompt({
          folderName: folderRoot?.name,
          selfEdit: Boolean(options.selfEdit && isSourceFolder),
          forceDiagram: options.forceDiagram,
          directMode: settings.directMode,
        }),
      },
      ...olderMessages,
      {
        role: "user",
        content: modelUserContent.slice(0, 16_000),
      },
    ];

    let finalText = "";
    const onToken = (_token: string, fullText: string) => {
      finalText = fullText;
      setIsReasoning(false);
      setStreamingContent(fullText);
    };
    const runFreeCloud = async () => {
      setAnsweringWith(selectedCloudModel.name);
      return streamCloudChat({
        messages: modelMessages,
        model: settings.cloudModel,
        temperature: settings.temperature,
        tokenOverride: sessionTokenRef.current,
        onToken,
        onModel: (label) => setAnsweringWith(label),
        onReasoning: () => setIsReasoning(true),
      });
    };

    try {
      if (effectiveEngine === "cloud") {
        finalText = await runFreeCloud();
      } else {
        setAnsweringWith(selectedPuterModel.name);
        let startTimer: ReturnType<typeof setTimeout> | null = null;
        let receivedSmartToken = false;
        try {
          const smartRequest = streamSmartChat({
            model: settings.smartModel,
            messages: modelMessages,
            temperature: settings.temperature,
            onToken: (token, fullText) => {
              if (!receivedSmartToken) {
                receivedSmartToken = true;
                if (startTimer) clearTimeout(startTimer);
              }
              onToken(token, fullText);
            },
          });
          const timeout = new Promise<never>((_resolve, reject) => {
            startTimer = setTimeout(() => {
              stopSmartChat();
              reject(new Error("Puter cloud took too long to start."));
            }, 20_000);
          });
          finalText = await Promise.race([smartRequest, timeout]);
        } catch (smartError) {
          if (stoppedRef.current) throw smartError;
          const partial = (smartError as Error & { partialText?: string })
            .partialText;
          if (partial) {
            finalText = partial;
            throw smartError;
          }
          const reason =
            smartError instanceof Error
              ? smartError.message
              : "Puter cloud is unavailable.";
          toast(`Puter cloud unavailable — using Free cloud. ${reason}`);
          finalText = await runFreeCloud();
        } finally {
          if (startTimer) clearTimeout(startTimer);
        }
      }
      if (stoppedRef.current && finalText) {
        toast("Generation stopped; the partial answer was saved.");
      }
    } catch (error) {
      const partial =
        error instanceof Error
          ? (error as Error & { partialText?: string }).partialText
          : undefined;
      if (!finalText && partial) finalText = partial;
      const message =
        error instanceof Error ? error.message : "The cloud model failed.";
      if (!stoppedRef.current) {
        if (!finalText) {
          finalText = `I could not get a response right now.\n\n**${message}**\n\nTry sending your message again, or pick a different model in Settings.`;
        }
        toast(message, "error");
      } else if (finalText) {
        toast("Generation stopped; the partial answer was saved.");
      }
    }

    setStreamingContent("");
    setStreaming(false);
    setAnsweringWith(null);
    setIsReasoning(false);

    if (!finalText) return;

    const assistantMessage: ChatMessage = {
      id: uid("assistant"),
      role: "assistant",
      content: finalText,
      createdAt: new Date().toISOString(),
    };
    setMessages((items) => [...items, assistantMessage]);

    void userSavePromise.then(async () => {
      await persistMessage(conversationId, "assistant", finalText);
      await refreshConversations();
    });

    const batches = parseFileActionBatches(finalText);
    if (batches.length && autoApply && folderRoot) {
      for (const batch of batches) {
        await applyFileBatch(assistantMessage.id, batch);
      }
    }
  }

  async function stopGeneration() {
    stoppedRef.current = true;
    await Promise.all([stopSmartChat(), stopCloudChat()]);
  }

  async function applyFileBatch(messageId: string, batch: FileActionBatch) {
    const key = `${messageId}:${batch.id}`;
    if (!folderRoot || !user) {
      toast("Connect a folder before applying file actions.", "error");
      setFilesOpen(true);
      return;
    }
    setApplyingBatch(key);
    try {
      const restored = await restoreFolder(user.id, false);
      const root = restored ?? folderRoot;
      const count = await applyFileActions(
        root,
        batch.actions,
        `${messageId}-${batch.id}`,
      );
      setAppliedBatches((items) => ({ ...items, [key]: "applied" }));
      toast(`${count} file operation${count === 1 ? "" : "s"} completed`);
      await hydrateFolder(root);
    } catch (error) {
      toast(
        error instanceof Error ? error.message : "Could not apply file actions.",
        "error",
      );
    } finally {
      setApplyingBatch("");
    }
  }

  async function saveCodeToFolder() {
    if (dialog?.type !== "save-code" || !folderRoot || !dialogInput.trim()) return;
    setDialogBusy(true);
    try {
      const path = dialogInput.trim();
      await backupBeforeChange(folderRoot, uid("code"), path);
      await writeTextFile(folderRoot, path, dialog.code);
      await hydrateFolder(folderRoot);
      toast(`Saved ${path}`);
      setDialog(null);
    } catch (error) {
      toast(
        error instanceof Error ? error.message : "Could not save this code.",
        "error",
      );
    } finally {
      setDialogBusy(false);
    }
  }

  function defaultFilename(language: string) {
    const names: Record<string, string> = {
      html: "index.html",
      css: "styles.css",
      javascript: "script.js",
      js: "script.js",
      typescript: "src/example.ts",
      ts: "src/example.ts",
      tsx: "src/components/Example.tsx",
      jsx: "src/components/Example.jsx",
      json: "data.json",
      python: "main.py",
      py: "main.py",
      md: "README.md",
      markdown: "README.md",
    };
    return names[language.toLowerCase()] ?? `jarvis-output.${language || "txt"}`;
  }

  function openSaveCode(code: string, language: string) {
    if (!folderRoot) {
      setFilesOpen(true);
      toast("Choose a folder first, then save the code block.", "error");
      return;
    }
    setDialog({ type: "save-code", code, language });
    setDialogInput(defaultFilename(language));
  }

  async function copyMessage(message: ChatMessage) {
    try {
      await navigator.clipboard.writeText(visibleMessageContent(message.content));
      setCopiedMessage(message.id);
      setTimeout(() => setCopiedMessage(""), 1500);
    } catch {
      toast("Clipboard access is blocked in this browser frame.", "error");
    }
  }

  function exportCurrentChat(format: "md" | "json" = "md") {
    if (!activeConversation || !messages.length) {
      toast("There is no saved conversation to export.", "error");
      return;
    }
    if (format === "json") {
      downloadText(
        JSON.stringify({ conversation: activeConversation, messages }, null, 2),
        `${activeConversation.title.replace(/[^a-z0-9]+/gi, "-")}.json`,
        "application/json",
      );
    } else {
      const body = messages
        .map(
          (message) =>
            `## ${message.role === "user" ? user?.name ?? "You" : "Jarvis"}\n\n${visibleMessageContent(message.content)}`,
        )
        .join("\n\n---\n\n");
      downloadText(
        `# ${activeConversation.title}\n\n${body}`,
        `${activeConversation.title.replace(/[^a-z0-9]+/gi, "-")}.md`,
        "text/markdown",
      );
    }
  }

  async function exportAllChats() {
    try {
      const exported = [];
      for (const conversation of conversations) {
        const response = await apiPost(
          `/api/chats/${conversation.id}`,
          { action: "get" },
          { tokenOverride: sessionTokenRef.current },
        );
        if (response.ok) {
          const { data } = await parseJsonResponse(response);
          exported.push(data);
        }
      }
      downloadText(
        JSON.stringify(
          { exportedAt: new Date().toISOString(), conversations: exported },
          null,
          2,
        ),
        `jarvis-${user?.name.toLowerCase()}-chats.json`,
        "application/json",
      );
    } catch {
      toast("Could not export all chats.", "error");
    }
  }

  async function clearAllChats() {
    try {
      await Promise.all(
        conversations.map((conversation) =>
          apiPost(
            `/api/chats/${conversation.id}`,
            { action: "delete" },
            { tokenOverride: sessionTokenRef.current },
          ),
        ),
      );
      setConversations([]);
      startNewChat();
      setSettingsOpen(false);
      toast("All conversations deleted");
    } catch {
      toast("Could not delete all conversations.", "error");
    }
  }

  async function logout() {
    await apiPost(
      "/api/auth/logout",
      {},
      { tokenOverride: sessionTokenRef.current },
    ).catch(() => undefined);
    updateToken(null);
    setLockNotice("");
    setUser(null);
    setConversations([]);
    setMessages([]);
    setActiveConversationId(null);
    setFolderRoot(null);
    setSettingsOpen(false);
  }

  function handleSelfEdit() {
    if (!folderRoot || !isSourceFolder) {
      void connectFolder();
      toast("Choose the Jarvis project source folder to enable self-editing.");
      return;
    }
    setDialog({ type: "self-edit" });
    setDialogInput("");
  }

  function submitDialog(event: FormEvent) {
    event.preventDefault();
    if (!dialog || dialogBusy) return;
    if (dialog.type === "diagram" && dialogInput.trim()) {
      const topic = dialogInput.trim();
      setDialog(null);
      void sendMessage({
        content: `Create a diagram: ${topic}`,
        forceDiagram: true,
      });
    } else if (dialog.type === "self-edit" && dialogInput.trim()) {
      const goal = dialogInput.trim();
      setDialog(null);
      void sendMessage({
        content: `Self-edit request: ${goal}`,
        selfEdit: true,
        contextOverride: [
          "package.json",
          "src/components/jarvis-app.tsx",
          "src/app/globals.css",
          "src/lib/protocol.ts",
          "src/lib/file-system.ts",
        ],
      });
      setFilesOpen(true);
    } else if (dialog.type === "save-code") {
      void saveCodeToFolder();
    } else if (dialog.type === "rename" && dialogInput.trim()) {
      void confirmRenameConversation(dialog.conversation, dialogInput);
    } else if (dialog.type === "delete-chat") {
      void confirmDeleteConversation(dialog.conversation);
    }
  }

  if (booting) {
    return (
      <main className="grid min-h-screen place-items-center bg-[#f8f9fd]">
        <div className="flex flex-col items-center gap-5">
          <JarvisLogo className="h-16 w-16 text-3xl" animated />
          <div className="flex items-center gap-2 text-xs font-medium text-slate-400">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Initializing Jarvis
          </div>
        </div>
      </main>
    );
  }

  if (!user) {
    return (
      <LockScreen
        notice={lockNotice}
        onUnlock={(nextUser, token) => {
          if (token) updateToken(token);
          setLockNotice("");
          setUser(nextUser);
          setBooting(false);
        }}
      />
    );
  }

  return (
    <main className="flex h-screen overflow-hidden bg-[#f7f8fc] text-slate-800">
      {sidebarOpen ? (
        <button
          aria-label="Close sidebar"
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-40 bg-slate-950/20 backdrop-blur-[2px] md:hidden"
        />
      ) : null}

      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-[276px] flex-col border-r border-slate-200/80 bg-white/90 backdrop-blur-xl transition-transform duration-300 md:relative md:z-10 md:translate-x-0",
          sidebarOpen ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex h-[68px] shrink-0 items-center gap-3 px-5">
          <JarvisLogo className="h-9 w-9 text-lg" animated />
          <div>
            <div className="text-sm font-black tracking-[0.18em]">JARVIS</div>
            <div className="text-[8px] font-bold uppercase tracking-[0.18em] text-slate-400">
              Personal intelligence
            </div>
          </div>
          <button
            onClick={() => setSidebarOpen(false)}
            className="ml-auto grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 md:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-3 pb-3">
          <button
            onClick={startNewChat}
            className="flex h-11 w-full items-center gap-2 rounded-2xl bg-slate-900 px-4 text-xs font-semibold text-white shadow-lg shadow-slate-900/10 transition hover:-translate-y-0.5 hover:bg-indigo-600 hover:shadow-indigo-500/20"
          >
            <Plus className="h-4 w-4" /> New conversation
            <span className="ml-auto rounded-md border border-white/15 px-1.5 py-0.5 text-[8px] font-medium text-white/50">
              ⌘ K
            </span>
          </button>
          <div className="relative mt-3">
            <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-300" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search conversations"
              className="h-9 w-full rounded-xl border border-transparent bg-slate-50 pl-9 pr-3 text-[11px] outline-none transition focus:border-indigo-200 focus:bg-white"
            />
          </div>
        </div>

        <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto px-3 pb-3">
          <div className="mb-2 flex items-center justify-between px-2 text-[9px] font-bold uppercase tracking-widest text-slate-400">
            <span>Recent chats</span>
            <span>{conversations.length}</span>
          </div>
          {filteredConversations.length ? (
            <div className="space-y-1">
              {filteredConversations.map((conversation) => (
                <div
                  key={conversation.id}
                  className={cn(
                    "group relative flex items-center rounded-xl transition",
                    activeConversationId === conversation.id
                      ? "bg-indigo-50 text-indigo-700"
                      : "text-slate-500 hover:bg-slate-50",
                  )}
                >
                  <button
                    onClick={() => void openConversation(conversation.id)}
                    className="flex min-w-0 flex-1 items-center gap-2.5 px-3 py-2.5 text-left"
                  >
                    <MessageSquare
                      className={cn(
                        "h-3.5 w-3.5 shrink-0",
                        activeConversationId === conversation.id
                          ? "text-indigo-500"
                          : "text-slate-300",
                      )}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[11px] font-medium">
                        {conversation.title}
                      </span>
                      <span className="mt-0.5 block text-[8px] text-slate-400">
                        {formatDate(conversation.updatedAt)}
                      </span>
                    </span>
                  </button>
                  <div className="absolute right-1.5 hidden items-center gap-0.5 rounded-lg bg-inherit pl-1 group-hover:flex">
                    <button
                      onClick={() => {
                        setDialog({ type: "rename", conversation });
                        setDialogInput(conversation.title);
                      }}
                      title="Rename"
                      className="grid h-7 w-7 place-items-center rounded-md text-slate-400 hover:bg-white hover:text-indigo-500"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      onClick={() => {
                        setDialog({ type: "delete-chat", conversation });
                        setDialogInput("");
                      }}
                      title="Delete"
                      className="grid h-7 w-7 place-items-center rounded-md text-slate-400 hover:bg-white hover:text-rose-500"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="px-4 py-8 text-center">
              <MessageSquare className="mx-auto h-6 w-6 text-slate-200" />
              <p className="mt-3 text-[10px] leading-5 text-slate-400">
                {search
                  ? "No conversations match your search."
                  : "Your saved conversations will appear here."}
              </p>
            </div>
          )}
        </div>

        <div className="shrink-0 border-t border-slate-100 p-3">
          <button
            onClick={() => setFilesOpen((value) => !value)}
            className={cn(
              "mb-2 flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition",
              filesOpen
                ? "bg-indigo-50 text-indigo-700"
                : "text-slate-500 hover:bg-slate-50",
            )}
          >
            <FolderOpen className="h-4 w-4" />
            <span className="min-w-0 flex-1">
              <span className="block text-[11px] font-medium">Computer workspace</span>
              <span className="block truncate text-[8px] text-slate-400">
                {folderRoot
                  ? `${folderRoot.name}${isSourceFolder ? " · source connected" : ""}`
                  : "Connect a local folder"}
              </span>
            </span>
            {folderRoot ? (
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-slate-300" />
            )}
          </button>
          <div className="flex items-center gap-2.5 rounded-2xl bg-slate-50 p-2.5">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-500 text-xs font-bold text-white">
              {user.name.charAt(0)}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[11px] font-semibold">{user.name}</div>
              <div className="text-[8px] text-slate-400">Private workspace</div>
            </div>
            <button
              onClick={() => setSettingsOpen(true)}
              title="Settings"
              className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-white hover:text-indigo-500"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      <section className="relative flex min-w-0 flex-1 flex-col">
        <header className="flex h-[68px] shrink-0 items-center gap-3 border-b border-slate-200/70 bg-white/75 px-4 backdrop-blur-xl sm:px-5">
          <button
            onClick={() => setSidebarOpen(true)}
            className="grid h-9 w-9 place-items-center rounded-xl text-slate-500 hover:bg-slate-100 md:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-sm font-semibold text-slate-700">
                {activeConversation?.title ?? "New conversation"}
              </h1>
              {isSourceFolder ? (
                <span className="hidden rounded-md bg-violet-50 px-2 py-0.5 text-[8px] font-bold uppercase tracking-wide text-violet-500 sm:inline">
                  Self-edit ready
                </span>
              ) : null}
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 text-[9px] text-slate-400">
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  effectiveEngine === "cloud" ? "bg-emerald-500" : "bg-indigo-500",
                  streaming && "animate-pulse",
                )}
              />
              {answeringWith
                ? `${answeringWith} · ${isReasoning && !streamingContent ? "thinking" : "streaming"}`
                : effectiveEngine === "cloud"
                  ? `${selectedCloudModel.name} · Free cloud`
                  : `${selectedPuterModel.name} · Puter cloud`}
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={() => {
                setDialog({ type: "diagram" });
                setDialogInput("");
              }}
              className="hidden h-9 items-center gap-1.5 rounded-xl px-3 text-[11px] font-medium text-slate-500 transition hover:bg-violet-50 hover:text-violet-600 sm:flex"
            >
              <Shapes className="h-4 w-4" /> Diagram
            </button>
            <button
              onClick={() => setFilesOpen((value) => !value)}
              className={cn(
                "flex h-9 items-center gap-1.5 rounded-xl px-3 text-[11px] font-medium transition",
                filesOpen
                  ? "bg-indigo-50 text-indigo-600"
                  : "text-slate-500 hover:bg-slate-100",
              )}
            >
              <FolderOpen className="h-4 w-4" />
              <span className="hidden sm:inline">Files</span>
              {contextPaths.length ? (
                <span className="grid h-4 min-w-4 place-items-center rounded-full bg-indigo-600 px-1 text-[8px] text-white">
                  {contextPaths.length}
                </span>
              ) : null}
            </button>
            <button
              onClick={() => exportCurrentChat("md")}
              title="Export conversation as Markdown"
              className="grid h-9 w-9 place-items-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            >
              <Download className="h-4 w-4" />
            </button>
            <button
              onClick={() => setSettingsOpen(true)}
              title="Settings"
              className="hidden h-9 w-9 place-items-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-600 sm:grid"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </header>

        <div
          ref={scrollRef}
          className="scrollbar-thin relative min-h-0 flex-1 overflow-y-auto"
        >
          <div className="pointer-events-none absolute inset-x-0 top-0 h-48 bg-gradient-to-b from-white/45 to-transparent" />
          {!messages.length && !streaming ? (
            <div className="relative mx-auto flex min-h-full w-full max-w-4xl flex-col items-center justify-center px-5 py-12">
              <ThinkingOrb className="h-28 w-28" />
              <div className="mt-6 inline-flex items-center gap-1.5 rounded-full border border-indigo-100 bg-white/80 px-3 py-1.5 text-[9px] font-semibold uppercase tracking-widest text-indigo-500 shadow-sm">
                <Sparkles className="h-3 w-3" /> Ready when you are
              </div>
              <h2 className="mt-5 text-center text-3xl font-semibold tracking-[-0.045em] text-slate-800 sm:text-4xl">
                {greeting()}, {user.name}.
              </h2>
              <p className="mt-3 max-w-lg text-center text-sm leading-6 text-slate-400">
                Your personal AI workspace for ideas, code, local files, and
                editable visual thinking.
              </p>
              <div className="mt-9 grid w-full max-w-2xl gap-3 sm:grid-cols-2">
                {SUGGESTIONS.map((suggestion) => (
                  <button
                    key={suggestion.title}
                    onClick={() => {
                      if (suggestion.diagram) {
                        setDialog({ type: "diagram" });
                        setDialogInput("");
                      } else if (suggestion.files) {
                        setFilesOpen(true);
                        if (!folderRoot) void connectFolder();
                      } else if (suggestion.prompt) {
                        setInput(suggestion.prompt);
                        composerRef.current?.focus();
                      }
                    }}
                    className="group flex items-start gap-3 rounded-2xl border border-slate-200/80 bg-white/75 p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-indigo-200 hover:bg-white hover:shadow-lg hover:shadow-indigo-900/5"
                  >
                    <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-slate-50 text-slate-500 transition group-hover:bg-indigo-50 group-hover:text-indigo-600">
                      {suggestion.icon}
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-slate-700">
                        {suggestion.title}
                      </div>
                      <div className="mt-1 text-[10px] leading-4 text-slate-400">
                        {suggestion.description}
                      </div>
                    </div>
                    <ChevronRight className="ml-auto h-4 w-4 self-center text-slate-200 transition group-hover:translate-x-0.5 group-hover:text-indigo-400" />
                  </button>
                ))}
              </div>
              <div className="mt-7 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[9px] text-slate-400">
                <span className="flex items-center gap-1.5">
                  <Zap className="h-3 w-3 text-amber-500" /> No API key
                </span>
                <span className="flex items-center gap-1.5">
                  <Cpu className="h-3 w-3 text-indigo-500" />
                  {effectiveEngine === "cloud"
                    ? "Fast free cloud streaming"
                    : "Puter cloud streaming"}
                </span>
                <span className="flex items-center gap-1.5">
                  <CheckCheck className="h-3 w-3 text-emerald-500" /> Chats saved to your profile
                </span>
              </div>
            </div>
          ) : (
            <div className="relative mx-auto w-full max-w-4xl px-4 py-8 sm:px-7">
              {messages.map((message) => {
                const visible = visibleMessageContent(message.content);
                const batches =
                  message.role === "assistant"
                    ? parseFileActionBatches(message.content)
                    : [];
                const diagrams =
                  message.role === "assistant"
                    ? parseDiagrams(message.content)
                    : [];
                return (
                  <article
                    key={message.id}
                    className={cn(
                      "message-enter group mb-7 flex gap-3",
                      message.role === "user" && "flex-row-reverse",
                    )}
                  >
                    {message.role === "assistant" ? (
                      <JarvisLogo className="mt-0.5 h-8 w-8 shrink-0 text-sm" />
                    ) : (
                      <div className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-slate-200 text-[10px] font-bold text-slate-600">
                        {user.name.charAt(0)}
                      </div>
                    )}
                    <div
                      className={cn(
                        "min-w-0 max-w-[85%]",
                        message.role === "user" && "flex flex-col items-end",
                      )}
                    >
                      <div className="mb-1.5 flex items-center gap-2 text-[9px] font-semibold text-slate-400">
                        <span>
                          {message.role === "assistant" ? "Jarvis" : user.name}
                        </span>
                        <span className="font-normal text-slate-300">
                          {formatDate(message.createdAt)}
                        </span>
                      </div>
                      {visible ? (
                        <div
                          className={cn(
                            "relative rounded-2xl px-4 py-3",
                            message.role === "user"
                              ? "rounded-tr-md bg-indigo-600 text-white shadow-lg shadow-indigo-600/10"
                              : "rounded-tl-md border border-slate-200/70 bg-white text-slate-700 shadow-sm",
                          )}
                        >
                          {message.role === "assistant" ? (
                            <Markdown
                              content={visible}
                              onSaveCode={openSaveCode}
                            />
                          ) : (
                            <div className="whitespace-pre-wrap text-sm leading-6">
                              {visible}
                            </div>
                          )}
                        </div>
                      ) : null}

                      {batches.map((batch) => {
                        const key = `${message.id}:${batch.id}`;
                        const state = appliedBatches[key];
                        if (state === "dismissed") return null;
                        return (
                          <div
                            key={batch.id}
                            className="mt-2 w-full overflow-hidden rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50/80 to-white shadow-sm"
                          >
                            <div className="flex items-center gap-2 border-b border-indigo-100 px-3.5 py-2.5">
                              <FileCode2 className="h-4 w-4 text-indigo-500" />
                              <span className="text-[11px] font-semibold text-slate-700">
                                {batch.actions.length} proposed file operation
                                {batch.actions.length === 1 ? "" : "s"}
                              </span>
                              {state === "applied" ? (
                                <span className="ml-auto flex items-center gap-1 text-[9px] font-semibold text-emerald-600">
                                  <CheckCheck className="h-3.5 w-3.5" /> Applied
                                </span>
                              ) : null}
                            </div>
                            <div className="divide-y divide-indigo-100/70">
                              {batch.actions.map((action, index) => (
                                <details key={`${action.path}-${index}`} className="group/action">
                                  <summary className="flex cursor-pointer list-none items-center gap-2 px-3.5 py-2 text-[10px]">
                                    <span
className={cn(
                                          "rounded px-1.5 py-0.5 font-bold uppercase tracking-wide",
                                          action.type === "write"
                                            ? "bg-indigo-100 text-indigo-600"
                                            : action.type === "replace"
                                              ? "bg-cyan-100 text-cyan-700"
                                              : action.type === "delete"
                                                ? "bg-rose-100 text-rose-600"
                                                : "bg-amber-100 text-amber-600",
                                        )}
                                    >
                                      {action.type}
                                    </span>
                                    <span className="min-w-0 flex-1 truncate font-mono text-slate-500">
                                      {action.path}
                                    </span>
                                    <ChevronRight className="h-3 w-3 text-slate-300 transition group-open/action:rotate-90" />
                                  </summary>
{action.type === "write" ? (
                                     <pre className="scrollbar-thin mx-3 mb-3 max-h-44 overflow-auto rounded-xl bg-slate-950 p-3 font-mono text-[9px] leading-4 text-slate-300">
                                       {action.content.slice(0, 12_000)}
                                       {action.content.length > 12_000
                                         ? "\n… preview truncated; full content will be written"
                                         : ""}
                                     </pre>
                                   ) : action.type === "replace" ? (
                                     <div className="mx-3 mb-3 grid gap-2">
                                       <pre className="scrollbar-thin max-h-32 overflow-auto rounded-xl bg-rose-50 p-3 font-mono text-[9px] leading-4 text-rose-700">
                                         − {action.search.slice(0, 6_000)}
                                       </pre>
                                       <pre className="scrollbar-thin max-h-32 overflow-auto rounded-xl bg-emerald-50 p-3 font-mono text-[9px] leading-4 text-emerald-700">
                                         + {action.replace.slice(0, 6_000)}
                                       </pre>
                                       <p className="text-[8px] text-slate-400">
                                         The exact search block must occur once. A backup is created first.
                                       </p>
                                     </div>
                                   ) : (
                                     <p className="px-3.5 pb-3 text-[9px] text-slate-400">
                                       {action.type === "delete"
                                         ? "A backup will be created before deletion."
                                         : "The folder will be created if it does not exist."}
                                     </p>
                                   )}
                                </details>
                              ))}
                            </div>
                            {state !== "applied" ? (
                              <div className="flex items-center gap-2 border-t border-indigo-100 bg-white/60 px-3 py-2.5">
                                <span className="mr-auto hidden text-[8px] text-slate-400 sm:block">
                                  Restricted to {folderRoot?.name ?? "the selected folder"}
                                </span>
                                <button
                                  onClick={() =>
                                    setAppliedBatches((items) => ({
                                      ...items,
                                      [key]: "dismissed",
                                    }))
                                  }
                                  className="h-8 rounded-lg px-3 text-[10px] font-medium text-slate-400 hover:bg-slate-100"
                                >
                                  Ignore
                                </button>
                                <button
                                  onClick={() => void applyFileBatch(message.id, batch)}
                                  disabled={Boolean(applyingBatch)}
                                  className="flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-[10px] font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                                >
                                  {applyingBatch === key ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : (
                                    <Check className="h-3 w-3" />
                                  )}
                                  {applyingBatch === key ? "Applying…" : "Approve & apply"}
                                </button>
                              </div>
                            ) : null}
                          </div>
                        );
                      })}

                      {diagrams.map((diagram, index) => (
                        <button
                          key={`${diagram.id}-${index}`}
                          onClick={() => {
                            setActiveDiagram(diagram);
                            setDiagramOpen(true);
                          }}
                          className="mt-2 flex w-full items-center gap-3 rounded-2xl border border-violet-200 bg-gradient-to-r from-violet-50 to-cyan-50 p-3.5 text-left transition hover:-translate-y-0.5 hover:shadow-md"
                        >
                          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white text-violet-500 shadow-sm">
                            <Shapes className="h-5 w-5" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-semibold text-slate-700">
                              {diagram.title}
                            </div>
                            <div className="mt-1 text-[9px] text-slate-400">
                              {diagram.nodes.length} editable nodes · {diagram.edges.length} connectors
                            </div>
                          </div>
                          <span className="rounded-lg bg-white px-2.5 py-1.5 text-[9px] font-semibold text-violet-600 shadow-sm">
                            Open studio
                          </span>
                        </button>
                      ))}

                      <div
                        className={cn(
                          "mt-1 flex items-center gap-1 opacity-0 transition group-hover:opacity-100",
                          message.role === "user" && "justify-end",
                        )}
                      >
                        <button
                          onClick={() => void copyMessage(message)}
                          className="flex items-center gap-1 rounded-md px-2 py-1 text-[9px] text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                        >
                          {copiedMessage === message.id ? (
                            <Check className="h-3 w-3 text-emerald-500" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          {copiedMessage === message.id ? "Copied" : "Copy"}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}

              {streaming ? (
                <article className="message-enter mb-7 flex gap-3">
                  <JarvisLogo className="mt-0.5 h-8 w-8 shrink-0 text-sm" animated />
                  <div className="min-w-0 max-w-[85%]">
                    <div className="mb-1.5 text-[9px] font-semibold text-slate-400">
                      Jarvis
                    </div>
                    <div className="rounded-2xl rounded-tl-md border border-slate-200/70 bg-white px-4 py-3 shadow-sm">
                      {streamingContent ? (
                        <Markdown
                          content={visibleMessageContent(streamingContent)}
                          onSaveCode={openSaveCode}
                        />
                      ) : (
                        <div className="flex items-center gap-2 py-1 text-xs text-slate-400">
                          <span className="flex gap-1">
                            <span className="thinking-dot h-1.5 w-1.5 rounded-full bg-indigo-400" />
                            <span className="thinking-dot h-1.5 w-1.5 rounded-full bg-indigo-400" />
                            <span className="thinking-dot h-1.5 w-1.5 rounded-full bg-indigo-400" />
                          </span>
                          {isReasoning
                            ? "Thinking…"
                            : answeringWith
                              ? `Connecting to ${answeringWith}…`
                              : "Thinking…"}
                        </div>
                      )}
                      {streamingContent ? (
                        <span className="ml-0.5 inline-block h-4 w-1 animate-pulse rounded-full bg-indigo-400 align-middle" />
                      ) : null}
                    </div>
                  </div>
                </article>
              ) : null}
              <div className="h-4" />
            </div>
          )}
        </div>

        <div className="relative shrink-0 bg-gradient-to-t from-[#f7f8fc] via-[#f7f8fc] to-transparent px-4 pb-3 pt-5 sm:px-7">
          <div className="mx-auto w-full max-w-4xl">
            {contextPaths.length ? (
              <div className="mb-2 flex flex-wrap gap-1.5">
                {contextPaths.map((path) => (
                  <span
                    key={path}
                    className="flex max-w-[210px] items-center gap-1.5 rounded-lg border border-indigo-100 bg-indigo-50 px-2 py-1 text-[9px] text-indigo-600"
                  >
                    <FileCode2 className="h-3 w-3 shrink-0" />
                    <span className="truncate font-mono">{path}</span>
                    <button
                      onClick={() =>
                        setContextPaths((items) =>
                          items.filter((item) => item !== path),
                        )
                      }
                      className="text-indigo-300 hover:text-rose-500"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            ) : null}

            <form
              onSubmit={(event) => {
                event.preventDefault();
                void sendMessage();
              }}
              className="soft-shadow rounded-[22px] border border-slate-200/90 bg-white p-2 transition focus-within:border-indigo-300 focus-within:ring-4 focus-within:ring-indigo-100/60"
            >
              <textarea
                ref={composerRef}
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    void sendMessage();
                  }
                }}
                placeholder={
                  folderRoot
                    ? `Ask Jarvis anything, or describe files to change in ${folderRoot.name}…`
                    : "Ask Jarvis anything…"
                }
                rows={1}
                className="scrollbar-thin block max-h-[190px] min-h-[54px] w-full resize-none bg-transparent px-3 py-3 text-sm leading-6 text-slate-700 outline-none placeholder:text-slate-300"
              />
              <div className="flex items-center gap-1 px-1 pb-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setFilesOpen(true);
                    if (!folderRoot) void connectFolder();
                  }}
                  title="Connect files"
                  className={cn(
                    "grid h-8 w-8 place-items-center rounded-xl transition",
                    folderRoot
                      ? "bg-emerald-50 text-emerald-600"
                      : "text-slate-400 hover:bg-slate-100 hover:text-indigo-500",
                  )}
                >
                  <FolderInput className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDialog({ type: "diagram" });
                    setDialogInput("");
                  }}
                  title="Create a diagram"
                  className="grid h-8 w-8 place-items-center rounded-xl text-slate-400 transition hover:bg-violet-50 hover:text-violet-500"
                >
                  <Shapes className="h-4 w-4" />
                </button>
                <div className="mx-1 h-4 w-px bg-slate-200" />
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  title="Change AI model"
                  className="hidden items-center gap-1.5 rounded-lg px-2 py-1 text-[9px] font-medium text-slate-400 transition hover:bg-slate-100 hover:text-indigo-600 sm:flex"
                >
                  <Cpu className="h-3 w-3" />
                  {effectiveEngine === "cloud"
                    ? selectedCloudModel.name
                    : selectedPuterModel.name}
                </button>
                <span className="ml-auto hidden text-[8px] text-slate-300 md:block">
                  Enter to send · Shift + Enter for a new line
                </span>
                {streaming ? (
                  <button
                    type="button"
                    onClick={() => void stopGeneration()}
                    className="ml-2 grid h-9 w-9 place-items-center rounded-xl bg-slate-900 text-white transition hover:bg-rose-500"
                    title="Stop generating"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!input.trim()}
                    className="ml-2 grid h-9 w-9 place-items-center rounded-xl bg-indigo-600 text-white shadow-md shadow-indigo-500/20 transition hover:-translate-y-0.5 hover:bg-indigo-700 disabled:translate-y-0 disabled:bg-slate-100 disabled:text-slate-300 disabled:shadow-none"
                    title="Send message"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                )}
              </div>
            </form>
            <p className="mt-2 text-center text-[8px] text-slate-300">
              Cloud AI can make mistakes. Review generated code and file
              changes before using them.
            </p>
          </div>
        </div>
      </section>

      <FilesPanel
        open={filesOpen}
        userId={user.id}
        root={folderRoot}
        tree={fileTree}
        isSource={isSourceFolder}
        loading={folderLoading}
        contextPaths={contextPaths}
        autoApply={autoApply}
        onAutoApplyChange={(value) => {
          if (value && !autoApply) {
            const accepted = window.confirm(
              "Auto-apply lets Jarvis write to the granted folder without another approval. Backups are created before changes. Enable for this session?",
            );
            if (!accepted) return;
          }
          setAutoApply(value);
        }}
        onToggleContext={(path) => {
          setContextPaths((items) => {
            if (items.includes(path)) {
              return items.filter((item) => item !== path);
            }
            if (items.length >= 8) {
              toast("You can attach up to eight files at once.", "error");
              return items;
            }
            return [...items, path];
          });
        }}
        onChooseFolder={() => void connectFolder()}
        onDisconnect={() => void disconnectFolder()}
        onRefresh={() => folderRoot && void hydrateFolder(folderRoot)}
        onSelfEdit={handleSelfEdit}
        onClose={() => setFilesOpen(false)}
        onToast={toast}
      />

      <DiagramStudio
        open={diagramOpen}
        userId={user.id}
        initialDiagram={activeDiagram}
        onClose={() => setDiagramOpen(false)}
        onAskAI={() => {
          setDiagramOpen(false);
          setDialog({ type: "diagram" });
          setDialogInput("");
        }}
        onToast={toast}
      />

      <SettingsDialog
        open={settingsOpen}
        user={user}
        settings={settings}
        sessionToken={sessionToken}
        onTokenChange={(token) => updateToken(token)}
        onSettingsChange={setSettings}
        onClose={() => setSettingsOpen(false)}
        onLogout={() => void logout()}
        onExport={() => void exportAllChats()}
        onClearChats={() => void clearAllChats()}
        onToast={toast}
      />

      {dialog ? (
        <div className="fixed inset-0 z-[78] grid place-items-center bg-slate-950/25 p-4 backdrop-blur-sm">
          <form
            onSubmit={submitDialog}
            className="modal-enter w-full max-w-md rounded-[24px] border border-white bg-white p-5 shadow-2xl"
          >
            <div className="flex items-start gap-3">
              <div
                className={cn(
                  "grid h-10 w-10 shrink-0 place-items-center rounded-2xl",
                  dialog.type === "diagram"
                    ? "bg-violet-50 text-violet-600"
                    : dialog.type === "self-edit"
                      ? "bg-amber-50 text-amber-600"
                      : dialog.type === "delete-chat"
                        ? "bg-rose-50 text-rose-600"
                        : "bg-indigo-50 text-indigo-600",
                )}
              >
                {dialog.type === "diagram" ? (
                  <Shapes className="h-5 w-5" />
                ) : dialog.type === "self-edit" ? (
                  <Code2 className="h-5 w-5" />
                ) : dialog.type === "delete-chat" ? (
                  <Trash2 className="h-5 w-5" />
                ) : dialog.type === "rename" ? (
                  <Pencil className="h-5 w-5" />
                ) : (
                  <FileCode2 className="h-5 w-5" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-sm font-semibold text-slate-800">
                  {dialog.type === "diagram"
                    ? "What should Jarvis draw?"
                    : dialog.type === "self-edit"
                      ? "How should Jarvis improve itself?"
                      : dialog.type === "rename"
                        ? "Rename conversation"
                        : dialog.type === "delete-chat"
                          ? "Delete conversation?"
                          : "Save code to your folder"}
                </h2>
                <p className="mt-1 text-[10px] leading-5 text-slate-400">
                  {dialog.type === "diagram"
                    ? "Describe a flowchart, architecture, mind map, or process. You can edit every shape afterward."
                    : dialog.type === "self-edit"
                      ? "Jarvis will inspect selected source files and propose a patch for your approval. A rebuild is required to run it."
                      : dialog.type === "rename"
                        ? "Enter a new title for this saved conversation."
                        : dialog.type === "delete-chat"
                          ? `"${dialog.conversation.title}" will be permanently removed from your profile.`
                          : `The file will be written inside ${folderRoot?.name ?? "the granted folder"} after this confirmation.`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDialog(null)}
                className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {dialog.type === "save-code" || dialog.type === "rename" ? (
              <label className="mt-5 block">
                <span className="mb-1.5 block text-[10px] font-semibold text-slate-500">
                  {dialog.type === "rename"
                    ? "Conversation title"
                    : "Relative file path"}
                </span>
                <input
                  autoFocus
                  value={dialogInput}
                  onChange={(event) => setDialogInput(event.target.value)}
                  placeholder={
                    dialog.type === "rename"
                      ? "My conversation"
                      : "src/example.ts"
                  }
                  className={cn(
                    "h-11 w-full rounded-xl border border-slate-200 px-3 text-xs outline-none focus:border-indigo-300 focus:ring-4 focus:ring-indigo-100",
                    dialog.type === "save-code" && "font-mono",
                  )}
                />
              </label>
            ) : dialog.type === "delete-chat" ? null : (
              <textarea
                autoFocus
                value={dialogInput}
                onChange={(event) => setDialogInput(event.target.value)}
                rows={4}
                placeholder={
                  dialog.type === "diagram"
                    ? "Example: a user authentication flow with email verification and error paths"
                    : "Example: add a dark mode toggle and make the sidebar animations smoother"
                }
                className="mt-5 w-full resize-none rounded-xl border border-slate-200 p-3 text-xs leading-5 outline-none focus:border-indigo-300 focus:ring-4 focus:ring-indigo-100"
              />
            )}

            {dialog.type === "self-edit" ? (
              <div className="mt-3 flex gap-2 rounded-xl bg-amber-50 p-3 text-[9px] leading-4 text-amber-700">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                The running app cannot safely rewrite its own live bundle.
                Jarvis will create source-file proposals, back up changed files,
                and wait for your approval.
              </div>
            ) : null}

            <div className="mt-5 flex items-center justify-end gap-2">
              {dialog.type === "diagram" ? (
                <button
                  type="button"
                  onClick={() => {
                    setDialog(null);
                    setActiveDiagram(null);
                    setDiagramOpen(true);
                  }}
                  className="mr-auto h-10 rounded-xl border border-violet-200 px-3.5 text-xs font-medium text-violet-600 hover:bg-violet-50"
                >
                  Open blank canvas
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setDialog(null)}
                className="h-10 rounded-xl px-4 text-xs font-medium text-slate-500 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  (dialog.type !== "delete-chat" && !dialogInput.trim()) ||
                  dialogBusy
                }
                className={cn(
                  "flex h-10 items-center gap-2 rounded-xl px-5 text-xs font-semibold text-white disabled:opacity-40",
                  dialog.type === "delete-chat"
                    ? "bg-rose-600 hover:bg-rose-700"
                    : "bg-slate-900 hover:bg-indigo-600",
                )}
              >
                {dialogBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                {dialog.type === "diagram"
                  ? "Create diagram"
                  : dialog.type === "self-edit"
                    ? "Propose upgrade"
                    : dialog.type === "rename"
                      ? "Save name"
                      : dialog.type === "delete-chat"
                        ? "Delete"
                        : "Save file"}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      <div className="pointer-events-none fixed bottom-5 right-5 z-[100] flex w-full max-w-sm flex-col gap-2">
        {toasts.map((item) => (
          <div
            key={item.id}
            className={cn(
              "message-enter pointer-events-auto flex items-start gap-2.5 rounded-2xl border bg-white px-4 py-3 text-xs shadow-xl",
              item.tone === "error"
                ? "border-rose-100 text-rose-600"
                : "border-emerald-100 text-slate-600",
            )}
          >
            {item.tone === "error" ? (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
            ) : (
              <CheckCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
            )}
            <span className="leading-5">{item.message}</span>
          </div>
        ))}
      </div>
    </main>
  );
}

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}
