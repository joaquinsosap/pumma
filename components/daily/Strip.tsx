"use client";

import type { CSSProperties, MouseEvent } from "react";
import { Check } from "@/components/icons";
import { choicesOf } from "@/lib/daily-review/choices";
import { willDo } from "@/lib/daily-review/said";
import type { ViewRow } from "@/lib/daily-review/view";
import { LETTERS } from "@/lib/improvements/rules";

/** One project's part of the day, or what was due. */
export type Lane = {
  id: string;
  title: string;
  /** Ready to paint with. */
  color: string;
  asked: ViewRow[];
  known: ViewRow[];
};

/** With more than this the blocks get small. */
const TIGHT = 26;

/** The day at a glance, a block for each thing. A question mark waits, a letter is the answer it has, a tick needs nothing. */
export function Strip({
  lanes,
  date,
  today,
  open,
  onOpen,
}: {
  lanes: Lane[];
  date: string;
  today: string;
  /** The question that is open. */
  open: string | null;
  onOpen: (id: string, e: MouseEvent) => void;
}) {
  const sizeOf = (lane: Lane) => lane.asked.length + lane.known.length;
  const count = lanes.reduce((n, lane) => n + sizeOf(lane), 0);
  if (count < 2) return null;
  return (
    <div
      role="group"
      aria-label="The day, by project"
      className="paper-day"
      data-tight={count > TIGHT || undefined}
    >
      {lanes.map((lane) => (
        <div
          key={lane.id}
          className="paper-lane"
          style={
            { "--lane": lane.color, "--n": sizeOf(lane) } as CSSProperties
          }
        >
          <div>
            {lane.asked.map((row) => {
              const at = choicesOf(row, today).findIndex((c) => c.on);
              return (
                <button
                  key={row.id}
                  type="button"
                  className="paper-block"
                  data-on={at >= 0 || undefined}
                  aria-current={open === row.id || undefined}
                  title={row.title}
                  aria-label={`${row.title}, ${at < 0 ? "not answered" : willDo(row, date, today)}`}
                  onClick={(e) => onOpen(row.id, e)}
                >
                  {at < 0 ? "?" : LETTERS[at]}
                </button>
              );
            })}
            {lane.known.map((row) => (
              <span
                key={row.id}
                aria-hidden
                className="paper-block"
                title={row.title}
              >
                <Check className="size-3.5" />
              </span>
            ))}
          </div>
          <span>{lane.title}</span>
        </div>
      ))}
    </div>
  );
}
