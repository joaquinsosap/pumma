"use client";

import { useState, type ReactNode } from "react";
import { ChevronDown } from "@/components/icons";

/** Opens and closes by its height. */
export function Unfold({
  open,
  children,
}: {
  open: boolean;
  children: ReactNode;
}) {
  return (
    <div className="paper-more" inert={!open} data-expanded={open}>
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  );
}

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
          <Unfold open={expanded}>{items.slice(limit)}</Unfold>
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
