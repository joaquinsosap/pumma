"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "@/components/icons";
import { buildMonthCells, MonthCells } from "@/components/shell/MonthCells";
import { useTimezone } from "@/components/shell/TimeZoneProvider";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { addDays, formatDay, iso } from "@/lib/date";
import { dayIn, daysApart, hourIn, onDay } from "@/lib/task-dates";
import { cn } from "@/lib/utils";

const field =
  "h-[30px] min-w-0 rounded-lg border px-2.5 text-left font-mono text-[11.5px] font-semibold outline-none transition-colors focus-visible:border-faint";
const filled = "border-border bg-surface text-ink hover:border-faint";
const empty =
  "border-dashed border-faint2 bg-transparent text-faint hover:text-ink";
const jump =
  "flex-1 rounded-lg border border-border bg-surface2 py-1 font-mono text-[10.5px] font-semibold text-muted hover:border-faint hover:text-ink";
const arrow =
  "flex h-7 w-7 items-center justify-center rounded-lg text-muted hover:bg-hover hover:text-ink";

/** One date in a list of them: its name, its day, its hour when it can have one, and a cross that takes it off. */
export function DateLine({
  label,
  value,
  onChange,
  withHour = false,
  clearable = true,
  late = false,
  mixed = false,
  max,
}: {
  label: string;
  /** "YYYY-MM-DD", with "THH:MM" after it when it has an hour. */
  value: string | null;
  onChange: (value: string | null) => void;
  withHour?: boolean;
  clearable?: boolean;
  late?: boolean;
  /** Several tasks at once, and they do not have the same day. */
  mixed?: boolean;
  /** The last day that can be picked. */
  max?: string;
}) {
  const timeZone = useTimezone();
  const today = iso(new Date(), timeZone);
  const day = dayIn(value);
  const hour = hourIn(value);
  const said = day
    ? formatDay(day, timeZone) +
      (Math.abs(daysApart(today, day)) < 300 ? "" : `, ${day.slice(0, 4)}`)
    : mixed
      ? "Different days"
      : "Pick a day";
  const pick = (next: string) => {
    if (next !== day && !(max && next > max)) onChange(onDay(next, value));
  };

  return (
    <div className="flex items-center gap-1.5">
      <span className="w-[62px] shrink-0 text-[12.5px] text-muted">
        {label}
      </span>
      <DayField
        label={label}
        day={day}
        said={said}
        today={today}
        timeZone={timeZone}
        onPick={pick}
        onClear={clearable ? () => onChange(null) : undefined}
        className={cn(
          day ? filled : empty,
          late &&
            "!border-[color:var(--prio-high)] !text-[color:var(--prio-high-ink)]",
        )}
      />
      {withHour && day && (
        <HourField
          key={day}
          label={label}
          hour={hour}
          onPick={(next) => onChange(next ? `${day}T${next}` : day)}
        />
      )}
      {clearable && (
        <button
          type="button"
          onClick={() => onChange(null)}
          aria-label={`Take the ${label.toLowerCase()} off`}
          title="Take it off"
          className={cn(
            "flex h-6 w-5 shrink-0 items-center justify-center rounded-md text-faint hover:text-ink",
            !day && !mixed && "invisible",
          )}
        >
          <X className="h-3 w-3" strokeWidth={2.4} />
        </button>
      )}
    </div>
  );
}

function DayField({
  label,
  day,
  said,
  today,
  timeZone,
  onPick,
  onClear,
  className,
}: {
  label: string;
  day: string | null;
  said: string;
  today: string;
  timeZone: string;
  onPick: (day: string) => void;
  onClear?: () => void;
  className: string;
}) {
  const [open, setOpen] = useState(false);
  const [coarse, setCoarse] = useState(false);
  useEffect(() => {
    setCoarse(window.matchMedia("(pointer: coarse)").matches);
  }, []);
  const look = cn(field, "flex-1 truncate", className);

  // A finger gets the phone's own calendar.
  if (coarse) {
    return (
      <span className={cn(look, "relative flex items-center")}>
        {said}
        <input
          type="date"
          aria-label={`${label}, ${said}`}
          value={day ?? ""}
          onChange={(e) =>
            e.target.value ? onPick(e.target.value) : onClear?.()
          }
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </span>
    );
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={`${label}, ${said}`} className={look}>
          {said}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[268px] p-0">
        <Month
          day={day}
          today={today}
          timeZone={timeZone}
          onPick={(next) => {
            onPick(next);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

function Month({
  day,
  today,
  timeZone,
  onPick,
}: {
  day: string | null;
  today: string;
  timeZone: string;
  onPick: (day: string) => void;
}) {
  const [y, m] = (day ?? today).split("-").map(Number);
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
  return (
    <>
      <div className="flex gap-1.5 border-b border-border2 p-2.5">
        <button type="button" className={jump} onClick={() => onPick(today)}>
          Today
        </button>
        <button
          type="button"
          className={jump}
          onClick={() =>
            onPick(iso(addDays(1, new Date(), timeZone), timeZone))
          }
        >
          Tomorrow
        </button>
      </div>
      <div className="flex items-center gap-1 px-2.5 pt-2">
        <button
          type="button"
          aria-label="Previous month"
          className={arrow}
          onClick={() => shift(-1)}
        >
          <ChevronLeft className="h-3.5 w-3.5" />
        </button>
        <span className="flex-1 text-center text-[12px] font-bold text-ink">
          {monthLabel}
        </span>
        <button
          type="button"
          aria-label="Next month"
          className={arrow}
          onClick={() => shift(1)}
        >
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
      <MonthCells cells={cells} selected={day} today={today} onPick={onPick} />
    </>
  );
}

/** Saved when it is left, so a half-typed hour is never kept. */
function HourField({
  label,
  hour,
  onPick,
}: {
  label: string;
  hour: string | null;
  onPick: (hour: string | null) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  if (draft === null) {
    return (
      <button
        type="button"
        onClick={() => setDraft(hour ?? "")}
        aria-label={`${label}, hour${hour ? ` ${hour}` : ""}`}
        className={cn(field, "shrink-0", hour ? filled : empty)}
      >
        {hour ?? "Hour"}
      </button>
    );
  }
  return (
    <input
      type="time"
      autoFocus
      aria-label={`${label}, hour`}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== (hour ?? "")) onPick(draft || null);
        setDraft(null);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          e.stopPropagation();
          setDraft(null);
        }
      }}
      className={cn(
        field,
        "w-[84px] shrink-0 px-1.5 [&::-webkit-calendar-picker-indicator]:hidden",
        filled,
      )}
    />
  );
}
