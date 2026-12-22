"use client";

import { FormEvent, useState } from "react";
import { ArrowRight, Cpu, Eye, EyeOff, LockKeyhole, ShieldCheck } from "lucide-react";
import { JarvisLogo, ThinkingOrb } from "@/components/jarvis-logo";
import { parseJsonResponse, setSessionToken } from "@/lib/session-client";

export function LockScreen({
  onUnlock,
  notice,
}: {
  onUnlock: (user: { id: string; name: string }, sessionToken: string | null) => void;
  notice?: string;
}) {
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!password || loading) return;
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify({ password }),
      });
      const { data } = await parseJsonResponse<{
        user?: { id: string; name: string };
        sessionToken?: string;
        error?: string;
      }>(response);
      if (!response.ok || !data.user) {
        throw new Error(
          data.error || `Could not unlock Jarvis (HTTP ${response.status}).`,
        );
      }
      const token =
        typeof data.sessionToken === "string" ? data.sessionToken : null;
      if (token) {
        setSessionToken(token);
      }
      onUnlock(data.user, token);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not unlock Jarvis.",
      );
      setPassword("");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#f8f9fd] text-slate-900">
      <div className="aurora pointer-events-none absolute -inset-12" />
      <div className="jarvis-grid pointer-events-none absolute inset-0 [mask-image:linear-gradient(to_bottom,black,transparent_85%)]" />

      <div className="relative mx-auto flex min-h-screen w-full max-w-6xl flex-col px-6 py-7 sm:px-10">
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <JarvisLogo className="h-10 w-10 text-xl" animated />
            <div>
              <div className="text-sm font-extrabold tracking-[0.22em]">JARVIS</div>
              <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                Personal intelligence
              </div>
            </div>
          </div>
          <div className="hidden items-center gap-2 rounded-full border border-white/80 bg-white/60 px-3.5 py-2 text-xs font-medium text-slate-500 shadow-sm backdrop-blur sm:flex">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shadow-[0_0_0_3px_rgba(16,185,129,0.12)]" />
            Systems online
          </div>
        </header>

        <div className="grid flex-1 items-center gap-12 py-12 lg:grid-cols-[1.05fr_0.95fr] lg:py-16">
          <section className="hidden lg:block">
            <div className="relative mx-auto h-[350px] w-[350px]">
              <ThinkingOrb className="h-full w-full" />
              <div className="absolute inset-0 animate-spin-slow rounded-full border border-dashed border-indigo-200/70" />
              <div className="absolute -right-4 top-16 rounded-2xl border border-white bg-white/70 px-4 py-3 text-xs shadow-xl shadow-indigo-900/5 backdrop-blur-xl">
                <div className="mb-1 flex items-center gap-2 font-semibold text-slate-700">
                  <Cpu className="h-3.5 w-3.5 text-indigo-500" /> Cloud intelligence
                </div>
                <div className="text-slate-400">Smart · fast · no API key</div>
              </div>
              <div className="absolute -left-8 bottom-20 rounded-2xl border border-white bg-white/70 px-4 py-3 text-xs shadow-xl shadow-cyan-900/5 backdrop-blur-xl">
                <div className="mb-1 flex items-center gap-2 font-semibold text-slate-700">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" /> Your workspace, your control
                </div>
                <div className="text-slate-400">Folders need your permission</div>
              </div>
            </div>
            <div className="mx-auto mt-8 max-w-md text-center">
              <h1 className="text-4xl font-semibold tracking-[-0.045em] text-slate-900">
                Intelligence, at your command.
              </h1>
              <p className="mt-4 leading-7 text-slate-500">
                Chat, build, draw, and shape your computer with an AI workspace
                designed around you.
              </p>
            </div>
          </section>

          <section className="mx-auto w-full max-w-[430px]">
            <div className="glass rounded-[28px] p-7 sm:p-9">
              <div className="mb-8 flex items-center justify-between lg:hidden">
                <ThinkingOrb className="h-20 w-20" />
                <div className="rounded-full bg-indigo-50 px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest text-indigo-600">
                  Secure workspace
                </div>
              </div>
              <div className="mb-8">
                <div className="mb-4 hidden h-12 w-12 place-items-center rounded-2xl bg-indigo-50 text-indigo-600 lg:grid">
                  <LockKeyhole className="h-5 w-5" />
                </div>
                <h2 className="text-2xl font-semibold tracking-[-0.035em]">
                  Welcome back
                </h2>
                <p className="mt-2 text-sm leading-6 text-slate-500">
                  Enter your password to open your personal Jarvis workspace.
                </p>
              </div>

              <form onSubmit={submit}>
                <label
                  htmlFor="workspace-password"
                  className="mb-2 block text-xs font-semibold text-slate-600"
                >
                  Workspace password
                </label>
                <div className="relative">
                  <input
                    id="workspace-password"
                    autoFocus
                    autoComplete="current-password"
                    type={visible ? "text" : "password"}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="Enter your password"
                    className="h-[52px] w-full rounded-2xl border border-slate-200 bg-white/80 px-4 pr-12 text-sm outline-none transition placeholder:text-slate-300 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
                  />
                  <button
                    type="button"
                    onClick={() => setVisible((value) => !value)}
                    className="absolute right-2 top-2 grid h-9 w-9 place-items-center rounded-xl text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
                    aria-label={visible ? "Hide password" : "Show password"}
                  >
                    {visible ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>

                {error || notice ? (
                  <div
                    role="alert"
                    className="mt-3 rounded-xl border border-rose-100 bg-rose-50 px-3.5 py-2.5 text-xs leading-5 text-rose-600"
                  >
                    {error || notice}
                  </div>
                ) : null}

                <button
                  type="submit"
                  disabled={!password || loading}
                  className="mt-5 flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-slate-900 text-sm font-semibold text-white shadow-lg shadow-slate-900/10 transition hover:-translate-y-0.5 hover:bg-indigo-600 hover:shadow-indigo-500/20 disabled:translate-y-0 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {loading ? (
                    <>
                      <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                      Opening workspace…
                    </>
                  ) : (
                    <>
                      Unlock Jarvis
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </form>

              <div className="mt-7 flex items-start gap-2.5 border-t border-slate-100 pt-5 text-[11px] leading-5 text-slate-400">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                Passwords are salted and hashed with database-backed sessions.
                Each password opens a separate saved chat history.
              </div>
            </div>
            <p className="mt-5 text-center text-[11px] text-slate-400">
              JARVIS · CLOUD AI WORKSPACE
            </p>
          </section>
        </div>
      </div>
    </main>
  );
}