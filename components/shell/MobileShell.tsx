"use client";

import { DemoBanner } from "@/components/shell/DemoBanner";
import { AboutPummaButton } from "@/components/shell/AboutPummaButton";
import { PummaMark } from "@/components/shell/PummaMark";
import { FindButton } from "@/components/find/QuickFind";
import { cn } from "@/lib/utils";

/**
 * Phone header: the brand row and the quick find magnifier. Navigation lives
 * in the floating dock (MobileDock) and the More sheet; the old hamburger
 * drawer is gone.
 * Demo accounts get a compact pill on this row (same layout as normal).
 */
export function MobileShell({
  demo,
}: {
  sidebar?: React.ReactNode;
  demo?: { expiresAt: string | null } | null;
}) {
  return (
    <div className="lg:hidden">
      <div
        className="mb-3 flex shrink-0 items-center gap-2.5"
        style={{ paddingTop: "env(safe-area-inset-top)" }}
      >
        <PummaMark className="h-7 w-7 shrink-0 rounded-lg" />
        <span className="text-[15px] font-extrabold tracking-tight">
          P.U.M.M.A
        </span>
        <AboutPummaButton />
        {demo && <DemoBanner expiresAt={demo.expiresAt} className="ml-auto" />}
        {/* Quick find on a phone, where there is no ⌘F. */}
        <FindButton
          variant="icon"
          className={cn("h-9 w-9 rounded-xl border border-border bg-surface", !demo && "ml-auto")}
          iconClassName="text-muted"
        />
      </div>
    </div>
  );
}
