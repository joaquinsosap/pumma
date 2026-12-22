"use client";

import { useState } from "react";
import { toast } from "sonner";

/** A link that is shown once: the address, what is true of it, and a button that copies it. */
export function LinkToCopy({
  url,
  label,
  children,
}: {
  url: string;
  label: string;
  children: React.ReactNode;
}) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      toast("Your browser did not let PUMMA copy. Select the link and copy it.");
    }
  };

  return (
    <div className="px-5 py-4">
      <input
        readOnly
        autoFocus
        aria-label={label}
        value={url}
        onFocus={(e) => e.currentTarget.select()}
        className="w-full rounded-lg border border-border bg-surface2 px-2.5 py-2 font-mono text-[11px] text-ink outline-none focus:border-faint"
      />
      <p className="m-0 mb-3 mt-2 text-[11.5px] leading-relaxed text-faint">
        {children}
      </p>
      <button
        type="button"
        onClick={() => void copy()}
        className="w-full rounded-lg border border-ink bg-ink px-3.5 py-2 text-[12.5px] font-bold text-background transition-colors hover:bg-ink/90"
      >
        {copied ? "Copied" : "Copy link"}
      </button>
    </div>
  );
}
