"use client";

import { useState } from "react";
import {
  Check,
  Cloud,
  Cpu,
  Database,
  Download,
  KeyRound,
  Loader2,
  LogOut,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  WandSparkles,
  X,
  Zap,
} from "lucide-react";
import { CLOUD_MODELS } from "@/lib/cloud-models";
import { SMART_MODELS } from "@/lib/puter-ai";
import type { AppSettings } from "@/lib/protocol";
import {
  apiPost,
  parseJsonResponse,
  setSessionToken,
} from "@/lib/session-client";
import { cn } from "@/lib/utils";

export function SettingsDialog({
  open,
  user,
  settings,
  onSettingsChange,
  onTokenChange,
  sessionToken,
  onClose,
  onLogout,
  onExport,
  onClearChats,
  onToast,
}: {
  open: boolean;
  user: { id: string; name: string };
  settings: AppSettings;
  onSettingsChange: (settings: AppSettings) => void;
  onTokenChange?: (token: string) => void;
  sessionToken?: string | null;
  onClose: () => void;
  onLogout: () => void;
  onExport: () => void;
  onClearChats: () => void;
  onToast: (message: string, tone?: "success" | "error") => void;
}) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [changing, setChanging] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  if (!open) return null;

  async function changePassword(event: React.FormEvent) {
    event.preventDefault();
    if (changing) return;
    setChanging(true);
    try {
      const response = await apiPost(
        "/api/auth/password",
        { currentPassword, newPassword },
        { tokenOverride: sessionToken },
      );
      const { data } = await parseJsonResponse<{
        sessionToken?: string;
        error?: string;
      }>(response);
      if (!response.ok) {
        throw new Error(data.error || "Could not change password.");
      }
      if (typeof data.sessionToken === "string") {
        setSessionToken(data.sessionToken);
        onTokenChange?.(data.sessionToken);
      }
      setCurrentPassword("");
      setNewPassword("");
      onToast("Password updated. Other sessions were signed out.");
    } catch (error) {
      onToast(
        error instanceof Error ? error.message : "Could not change password.",
        "error",
      );
    } finally {
      setChanging(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[75] grid place-items-center bg-slate-950/25 p-3 backdrop-blur-sm">
      <section className="modal-enter flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-[24px] border border-white bg-[#f9fafc] shadow-2xl">
        <header className="flex h-[68px] shrink-0 items-center gap-3 border-b border-slate-200/70 bg-white px-5">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-slate-100 text-slate-600">
            <Settings2 className="h-4 w-4" />
          </div>
          <div className="flex-1">
            <h2 className="text-sm font-semibold">Workspace settings</h2>
            <p className="text-[10px] text-slate-400">
              Signed in as {user.name} · private saved history
            </p>
          </div>
          <button
            onClick={onClose}
            className="grid h-9 w-9 place-items-center rounded-xl text-slate-400 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="scrollbar-thin min-h-0 flex-1 space-y-6 overflow-y-auto p-5 sm:p-6">
          <section>
            <div className="mb-3 flex items-center gap-2">
              <Cloud className="h-4 w-4 text-indigo-500" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                Cloud AI · no API key
              </h3>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {([
                {
                  id: "cloud",
                  label: "Free cloud",
                  description: "No signup · no popup · fast failover",
                  icon: <Zap className="h-4 w-4" />,
                },
                {
                  id: "puter",
                  label: "Puter cloud",
                  description: "Optional · uses free Puter sign-in",
                  icon: <WandSparkles className="h-4 w-4" />,
                },
              ] as const).map((engine) => (
                <button
                  key={engine.id}
                  onClick={() =>
                    onSettingsChange({ ...settings, engine: engine.id })
                  }
                  className={cn(
                    "rounded-2xl border p-3.5 text-left transition",
                    settings.engine === engine.id
                      ? "border-indigo-300 bg-indigo-50 text-indigo-700"
                      : "border-slate-200 bg-white text-slate-500 hover:border-indigo-200",
                  )}
                >
                  <div className="flex items-center gap-2">
                    {engine.icon}
                    <span className="text-xs font-semibold">{engine.label}</span>
                    {settings.engine === engine.id ? (
                      <Check className="ml-auto h-3.5 w-3.5 text-indigo-600" />
                    ) : null}
                  </div>
                  <div className="mt-1.5 text-[9px] leading-4 text-slate-400">
                    {engine.description}
                  </div>
                </button>
              ))}
            </div>

            {settings.engine === "cloud" ? (
              <>
                <div className="mb-2 mt-5 text-[10px] font-bold uppercase tracking-widest text-slate-400">
                  Cloud model
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {CLOUD_MODELS.map((model) => (
                    <button
                      key={model.id}
                      onClick={() =>
                        onSettingsChange({ ...settings, cloudModel: model.id })
                      }
                      className={cn(
                        "relative rounded-2xl border p-3.5 text-left transition",
                        settings.cloudModel === model.id
                          ? "border-indigo-300 bg-indigo-50 shadow-sm"
                          : "border-slate-200 bg-white hover:border-indigo-200",
                      )}
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-slate-700">
                          {model.name}
                        </span>
                        {model.badge ? (
                          <span className="rounded-md bg-white px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wide text-indigo-500 shadow-sm">
                            {model.badge}
                          </span>
                        ) : null}
                        {settings.cloudModel === model.id ? (
                          <Check className="ml-auto h-3.5 w-3.5 text-indigo-600" />
                        ) : null}
                      </div>
                      <p className="mt-1.5 text-[10px] leading-4 text-slate-400">
                        {model.description}
                      </p>
                    </button>
                  ))}
                </div>
                <div className="mt-3 flex gap-2.5 rounded-2xl border border-sky-100 bg-sky-50/70 p-3.5 text-[10px] leading-5 text-sky-800">
                  <Cloud className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
                  Streams immediately with zero API keys or sign-in popups,
                  automatically failing over across OVHcloud, Kilo Gateway, and
                  Pollinations if a model is busy.
                </div>
              </>
            ) : (
              <>
                <div className="mb-2 mt-5 text-[10px] font-bold uppercase tracking-widest text-slate-400">
                  Puter model
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {SMART_MODELS.map((model) => (
                    <button
                      key={model.id}
                      onClick={() =>
                        onSettingsChange({ ...settings, smartModel: model.id })
                      }
                      className={cn(
                        "relative rounded-2xl border p-3.5 text-left transition",
                        settings.smartModel === model.id
                          ? "border-indigo-300 bg-indigo-50 shadow-sm"
                          : "border-slate-200 bg-white hover:border-indigo-200",
                      )}
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-slate-700">
                          {model.name}
                        </span>
                        {model.badge ? (
                          <span className="rounded-md bg-white px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wide text-indigo-500 shadow-sm">
                            {model.badge}
                          </span>
                        ) : null}
                        {settings.smartModel === model.id ? (
                          <Check className="ml-auto h-3.5 w-3.5 text-indigo-600" />
                        ) : null}
                      </div>
                      <p className="mt-1.5 text-[10px] leading-4 text-slate-400">
                        {model.description}
                      </p>
                    </button>
                  ))}
                </div>
                <div className="mt-3 flex gap-2.5 rounded-2xl border border-indigo-100 bg-indigo-50/70 p-3.5 text-[10px] leading-5 text-indigo-800">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
                  Puter cloud may open a sign-in popup on first use (best opened
                  in a full tab rather than an embedded frame). If it cannot
                  start, Jarvis falls back to Free cloud.
                </div>
              </>
            )}
            <p className="mt-3 text-[9px] leading-4 text-slate-400">
              Jarvis adds no topic filter of its own. Cloud providers may still
              apply their own safety rules. Direct mode reduces unsolicited
              warnings and moralizing.
            </p>
          </section>

          <section className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4 text-violet-500" />
                <h3 className="text-xs font-semibold">Generation</h3>
              </div>
              <label className="mt-4 block">
                <span className="flex items-center justify-between text-[10px] text-slate-500">
                  Creativity
                  <strong className="text-slate-700">
                    {settings.temperature.toFixed(2)}
                  </strong>
                </span>
                <input
                  type="range"
                  min="0.1"
                  max="1.2"
                  step="0.05"
                  value={settings.temperature}
                  onChange={(event) =>
                    onSettingsChange({
                      ...settings,
                      temperature: Number(event.target.value),
                    })
                  }
                  className="mt-3 w-full accent-indigo-600"
                />
                <span className="mt-1 flex justify-between text-[8px] text-slate-300">
                  <span>Precise</span>
                  <span>Creative</span>
                </span>
              </label>
              <label className="mt-4 flex cursor-pointer items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={settings.directMode}
                  onChange={(event) =>
                    onSettingsChange({
                      ...settings,
                      directMode: event.target.checked,
                    })
                  }
                  className="mt-0.5 h-3.5 w-3.5 accent-indigo-600"
                />
                <span>
                  <span className="block text-[10px] font-semibold text-slate-600">
                    Direct response style
                  </span>
                  <span className="mt-0.5 block text-[9px] leading-4 text-slate-400">
                    Less preamble and more action-oriented answers.
                  </span>
                </span>
              </label>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex items-center gap-2">
                <Database className="h-4 w-4 text-emerald-500" />
                <h3 className="text-xs font-semibold">Your data</h3>
              </div>
              <p className="mt-2 text-[10px] leading-5 text-slate-400">
                Conversations are saved to this Jarvis database under your
                password profile. Diagrams are saved in this browser.
              </p>
              <button
                onClick={onExport}
                className="mt-3 flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 text-[10px] font-semibold text-slate-600 hover:border-indigo-200 hover:text-indigo-600"
              >
                <Download className="h-3.5 w-3.5" /> Export all chats as JSON
              </button>
              <button
                onClick={() => {
                  if (!confirmClear) {
                    setConfirmClear(true);
                    return;
                  }
                  setConfirmClear(false);
                  onClearChats();
                }}
                onMouseLeave={() => setConfirmClear(false)}
                className={cn(
                  "mt-2 flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border text-[10px] font-semibold transition",
                  confirmClear
                    ? "border-rose-500 bg-rose-500 text-white hover:bg-rose-600"
                    : "border-rose-100 text-rose-500 hover:bg-rose-50",
                )}
              >
                <Trash2 className="h-3.5 w-3.5" />
                {confirmClear ? "Click again to delete all" : "Delete all my chats"}
              </button>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-amber-500" />
              <h3 className="text-xs font-semibold">Change workspace password</h3>
            </div>
            <form
              onSubmit={changePassword}
              className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]"
            >
              <input
                type="password"
                autoComplete="current-password"
                required
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                placeholder="Current password"
                className="h-10 rounded-xl border border-slate-200 px-3 text-xs outline-none focus:border-indigo-300"
              />
              <input
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                placeholder="New password (8+ characters)"
                className="h-10 rounded-xl border border-slate-200 px-3 text-xs outline-none focus:border-indigo-300"
              />
              <button
                disabled={changing || !currentPassword || newPassword.length < 8}
                className="flex h-10 items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-[10px] font-semibold text-white hover:bg-indigo-600 disabled:opacity-40"
              >
                {changing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                Update
              </button>
            </form>
            <p className="mt-2 text-[9px] leading-4 text-slate-400">
              There is no password recovery. Keep the new password somewhere
              safe; changing it signs out other sessions.
            </p>
          </section>
        </div>

        <footer className="flex shrink-0 items-center justify-between border-t border-slate-200/70 bg-white px-5 py-3">
          <span className="hidden items-center gap-1.5 text-[9px] text-slate-400 sm:flex">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
            Database-backed session · hashed passwords
          </span>
          <button
            onClick={onLogout}
            className="ml-auto flex h-9 items-center gap-1.5 rounded-xl px-3 text-[10px] font-semibold text-slate-500 hover:bg-rose-50 hover:text-rose-500"
          >
            <LogOut className="h-3.5 w-3.5" /> Lock workspace
          </button>
        </footer>
      </section>
    </div>
  );
}
