"use client";

import { useState, type KeyboardEvent, type ReactNode } from "react";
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

/** The capture bar takes a space and Tab. On these lines a space presses, and Tab goes to the next one. */
export const lineKeys = (e: KeyboardEvent<HTMLElement>) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (!(e.target instanceof HTMLElement)) return;
  if (e.key === "Tab" && e.target.matches(":focus-visible")) {
    e.stopPropagation();
  }
  if (e.key === " " && e.target.matches("button")) {
    e.preventDefault();
    if (!e.repeat) e.target.click();
  }
};

/** A line of a small table: what it is on the left, how much of it on the right. */
export function Line({
  name,
  note,
  value,
  open,
  onOpen,
}: {
  name: string;
  /** A few words under the name. */
  note?: string | null;
  value: ReactNode;
  open?: boolean;
  /** Left out where there is nothing more to it. */
  onOpen?: () => void;
}) {
  // The spaces are for a screen reader, which reads the line as one name.
  const cells = (
    <>
      <span>
        {name} {note && <small>{note}</small>}
      </span>{" "}
      <b>{value}</b>
      {onOpen ? <ChevronDown /> : <i />}
    </>
  );
  if (!onOpen) return <div className="paper-line">{cells}</div>;
  return (
    <button
      type="button"
      className="paper-line"
      aria-expanded={open}
      onClick={onOpen}
    >
      {cells}
    </button>
  );
}

/** A line with what it counts under it, one press away. */
export function Opens({
  items,
  ...line
}: {
  name: string;
  note?: string | null;
  value: ReactNode;
  items: ReactNode[];
}) {
  const [open, set] = useState(false);
  if (!items.length) return <Line {...line} />;
  return (
    <div>
      <Line {...line} open={open} onOpen={() => set(!open)} />
      <Unfold open={open}>
        <div className="paper-inside">{items}</div>
      </Unfold>
    </div>
  );
}

/** The first few of a list, the rest a click away. */
export function More({
  items,
  limit = 4,
  at = -1,
}: {
  items: ReactNode[];
  limit?: number;
  /** The one somebody is on. It unfolds for one of the rest. */
  at?: number;
}) {
  const [expanded, set] = useState(false);
  const [was, setWas] = useState(-1);
  if (at !== was) {
    setWas(at);
    if (at >= limit) set(true);
  }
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
