"use client";

import { Pencil } from "@/components/icons";
import { FindButton } from "@/components/find/QuickFind";
import { CAPTURE_SHEET_EVENT } from "@/lib/ask-capture";

/** Share the notification trigger with desktop so there's only one poller. */
export function MobileShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-2 min-[34rem]:flex-1 lg:contents">
      <button
        type="button"
        onClick={() => window.dispatchEvent(new Event(CAPTURE_SHEET_EVENT))}
        aria-label="Capture or ask the assistant"
        className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-xl border border-border bg-surface px-3 text-left text-[14px] font-medium text-muted lg:hidden"
      >
        <Pencil className="h-4 w-4 shrink-0 text-primary" />
        <span className="truncate">Capture or ask…</span>
      </button>
      {children}
      <FindButton
        variant="icon"
        className="h-10 w-10 rounded-xl border border-border bg-surface lg:hidden"
        iconClassName="text-muted"
      />
    </div>
  );
}
