"use client";

import { useState } from "react";

/** A shell command with a copy button. */
export function CopyCommand({ command, className = "" }: { command: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className={`flex items-center gap-3 rounded-xl bg-foreground px-4 py-3 font-mono text-sm text-background ${className}`}>
      <span aria-hidden className="select-none text-background/50">$</span>
      <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap">{command}</code>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard?.writeText(command).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          });
        }}
        className="shrink-0 rounded-md px-2 py-1 font-sans text-xs text-background/70 hover:bg-background/10 hover:text-background"
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}
