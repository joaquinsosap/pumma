"use client";

import { useState, type ReactNode } from "react";
import { ChevronDown } from "@/components/icons";

/** The first few of a list, the rest a click away. */
export function More({
  items,
  limit = 4,
}: {
  items: ReactNode[];
  limit?: number;
}) {
  const [expanded, set] = useState(false);
  return (
    <>
      {items.slice(0, limit)}
      {items.length > limit && (
        <>
          <div
            className="paper-more"
            inert={!expanded}
            data-expanded={expanded}
          >
            <div className="min-h-0 overflow-hidden">{items.slice(limit)}</div>
          </div>
          <button
            type="button"
            className="paper-link flex min-h-10 items-center gap-1"
            aria-expanded={expanded}
            onClick={() => set(!expanded)}
          >
            {expanded ? "Show less" : `Show ${items.length - limit} more`}
            <ChevronDown
              className={
                "size-3 transition-transform " + (expanded ? "rotate-180" : "")
              }
            />
          </button>
        </>
      )}
    </>
  );
}
