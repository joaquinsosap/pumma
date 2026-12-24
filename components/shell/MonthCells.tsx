"use client";

import { iso } from "@/lib/date";
import { cn } from "@/lib/utils";

/** A month as six weeks from Monday, with the ends of its neighbours. */
export function buildMonthCells(year: number, month: number, timeZone: string) {
  const firstDow = (new Date(year, month, 1).getDay() + 6) % 7;
  const start = new Date(year, month, 1);
  start.setDate(1 - firstDow);

  return {
    monthLabel: new Date(year, month, 1).toLocaleDateString("en-GB", {
      month: "long",
      year: "numeric",
    }),
    cells: Array.from({ length: 42 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return {
        ds: iso(d, timeZone),
        day: d.getDate(),
        inMonth: d.getMonth() === month,
      };
    }),
  };
}

/** The days of a month, to pick one. */
export function MonthCells({
  cells,
  selected,
  today,
  onPick,
}: {
  cells: ReturnType<typeof buildMonthCells>["cells"];
  selected: string | null;
  today: string;
  onPick: (day: string) => void;
}) {
  return (
    <>
      <div className="grid grid-cols-7 gap-0.5 px-2.5 pt-2">
        {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
          <div
            key={`${d}-${i}`}
            className="py-0.5 text-center font-mono text-[9px] font-medium text-faint2"
          >
            {d}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-0.5 px-2.5 pb-3 pt-1">
        {cells.map((c) => {
          const isSelected = selected !== null && c.ds === selected;
          const isToday = c.ds === today;
          return (
            <button
              key={c.ds}
              type="button"
              onClick={() => onPick(c.ds)}
              className={cn(
                "flex h-8 w-full items-center justify-center rounded-lg border font-mono text-[11px] transition-[color,background-color,border-color,box-shadow] duration-150 ease-out",
                isSelected
                  ? "animate-chip-pick border-primary bg-primary/20 font-bold text-primary shadow-[inset_0_0_0_1px_var(--primary),1px_1px_0_var(--primary)]"
                  : "border-transparent text-ink hover:border-border hover:bg-surface2",
                !c.inMonth && !isSelected && "text-faint2",
                isToday && !isSelected && "font-bold text-primary",
              )}
            >
              {c.day}
            </button>
          );
        })}
      </div>
    </>
  );
}
