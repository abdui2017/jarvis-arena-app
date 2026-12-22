"use client";

import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, Copy, FilePlus2 } from "lucide-react";

export function Markdown({
  content,
  onSaveCode,
}: {
  content: string;
  onSaveCode?: (code: string, language: string) => void;
}) {
  const [copied, setCopied] = useState("");

  async function copy(code: string, id: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(id);
      setTimeout(() => setCopied(""), 1600);
    } catch {
      // Ignore when clipboard permissions are blocked in an embedded frame.
    }
  }

  return (
    <div className="markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          code({ className, children }) {
            const match = /language-([\w-]+)/.exec(className || "");
            const code = String(children).replace(/\n$/, "");
            if (!match) {
              return <code className={className}>{children}</code>;
            }
            const id = `${match[1]}-${code.length}-${code.slice(0, 20)}`;
            return (
              <div>
                <div className="flex items-center justify-between border-b border-slate-200/80 bg-slate-100/70 px-3.5 py-2">
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    {match[1]}
                  </span>
                  <div className="flex items-center gap-1">
                    {onSaveCode ? (
                      <button
                        type="button"
                        onClick={() => onSaveCode(code, match[1])}
                        className="flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-medium text-slate-400 transition hover:bg-white hover:text-indigo-600"
                      >
                        <FilePlus2 className="h-3 w-3" /> Save
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => copy(code, id)}
                      className="flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-medium text-slate-400 transition hover:bg-white hover:text-slate-700"
                    >
                      {copied === id ? (
                        <Check className="h-3 w-3 text-emerald-500" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      {copied === id ? "Copied" : "Copy"}
                    </button>
                  </div>
                </div>
                <code className={className}>{children}</code>
              </div>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}