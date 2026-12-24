"use client";

import { useMemo, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "@/components/icons";
import { buildMonthCells, MonthCells } from "@/components/shell/MonthCells";
import { useTimezone } from "@/components/shell/TimeZoneProvider";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/popover";
import { isReservedTagName } from "@/lib/omni-reserved";

/** A small window beside something the engine drew, which React has no element of. */
function Beside({
  rect,
  onClose,
  label,
  align,
  className,
  children,
}: {
  rect: DOMRect;
  onClose: () => void;
  label: string;
  align: "center" | "end";
  className?: string;
  children: ReactNode;
}) {
  const anchor = useMemo(
    () => ({ current: { getBoundingClientRect: () => rect } }),
    [rect],
  );
  return (
    <Popover open onOpenChange={(open) => !open && onClose()}>
      <PopoverAnchor virtualRef={anchor} />
      <PopoverContent
        align={align}
        collisionPadding={10}
        aria-label={label}
        className={className}
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}

const ARROW =
  "flex h-7 w-7 items-center justify-center rounded-lg text-muted hover:bg-hover hover:text-ink";

/** A month, to give a day to what was dropped on "Pick a day". */
export function PickDay({
  rect,
  value,
  today,
  onPick,
  onClose,
}: {
  rect: DOMRect;
  value: string | null;
  today: string;
  onPick: (day: string | null) => void;
  onClose: () => void;
}) {
  const timeZone = useTimezone();
  const [y, m] = (value ?? today).split("-").map(Number);
  const [shown, setShown] = useState({ year: y, month: m - 1 });
  const { monthLabel, cells } = buildMonthCells(
    shown.year,
    shown.month,
    timeZone,
  );
  const shift = (by: number) => {
    const d = new Date(shown.year, shown.month + by, 1);
    setShown({ year: d.getFullYear(), month: d.getMonth() });
  };
  const pick = (day: string | null) => {
    onPick(day);
    onClose();
  };
  return (
    <Beside
      rect={rect}
      onClose={onClose}
      label="Pick a day"
      align="center"
      className="w-[268px] p-0"
    >
      <div className="flex items-center gap-1 border-b border-border2 px-3 py-2">
        <span className="min-w-0 flex-1 truncate text-[13px] font-bold">
          {monthLabel}
        </span>
        <button
          type="button"
          onClick={() => shift(-1)}
          aria-label="Previous month"
          className={ARROW}
        >
          <ChevronLeft className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => shift(1)}
          aria-label="Next month"
          className={ARROW}
        >
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
      <MonthCells cells={cells} selected={value} today={today} onPick={pick} />
      <button
        type="button"
        onClick={() => pick(null)}
        className="w-full border-t border-border2 py-2 text-[12px] font-semibold text-muted hover:bg-hover hover:text-ink"
      >
        No day
      </button>
    </Beside>
  );
}

const TAG_MAX = 40;

/** The name of a tag being made, for the cards let go on the well. Null: thought better of it. */
export function NameTag({
  rect,
  onName,
}: {
  rect: DOMRect;
  onName: (name: string | null) => void;
}) {
  const [text, setText] = useState("");
  const name = text
    .trim()
    .toLowerCase()
    .replace(/^#+/, "")
    .replace(/\s+/g, "-");
  const wrong =
    name && isReservedTagName(name)
      ? `The bar already uses the word "${name}"`
      : null;
  return (
    <Beside
      rect={rect}
      onClose={() => onName(null)}
      label="Name of the tag"
      align="end"
      className="p-2"
    >
      <form
        className="flex gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (name && !wrong) onName(name);
        }}
      >
        <Input
          autoFocus
          value={text}
          maxLength={TAG_MAX}
          onChange={(e) => setText(e.target.value)}
          placeholder="Name of the tag"
          aria-label="Name of the tag"
          className="h-9 w-[210px]"
        />
        <button
          type="submit"
          disabled={!name || Boolean(wrong)}
          className="h-9 cursor-pointer rounded-lg bg-primary px-3.5 text-[12.5px] font-bold text-background disabled:cursor-not-allowed disabled:opacity-50"
        >
          Make it
        </button>
      </form>
      {wrong && (
        <p
          role="alert"
          className="mt-1.5 px-1 text-[12px] text-[var(--prio-high-ink)]"
        >
          {wrong}
        </p>
      )}
    </Beside>
  );
}
