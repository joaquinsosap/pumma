"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { LifeDay, LifeWeek, Task } from "@/lib/schemas";
import { iso } from "@/lib/date";
import { useTimezone } from "@/components/shell/TimeZoneProvider";
import {
  buildLifeWeekGrid,
  buildLifeWeekMap,
  computeLifeStats,
  LIFE_GRID_COLS,
  LIFE_MOODS,
  clampLifeSpanYears,
  weekHoldsBirthday,
  type LifeWeekSlot,
} from "@/lib/life-calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ChevronDown, Star } from "@/components/icons";
import { LifeWeekCell, LifeWeekEmpty } from "@/components/life/LifeWeekCell";
import { LifeWeekDialog } from "@/components/life/LifeWeekDialog";
import { Topbar } from "@/components/shell/Topbar";
import { Switch } from "@/components/ui/switch";
import { updateSettingsAction } from "@/lib/actions/settings";
import { cn } from "@/lib/utils";
import { trySave } from "@/lib/try-save";

type Props = {
  birthDate: string | null;
  lifeSpanYears: number;
  lifeCalendarFullView: boolean;
  lifeDays: LifeDay[];
  lifeWeeks: LifeWeek[];
  tasks: Task[];
  stats: { dayPct: number; habitsLabel: string; topStreak: number };
};

export function LifeCalendarView({
  birthDate,
  lifeSpanYears,
  lifeCalendarFullView,
  lifeDays,
  lifeWeeks,
  stats,
}: Props) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const timeZone = useTimezone();
  const today = iso(new Date(), timeZone);
  const [selectedWeek, setSelectedWeek] = useState<LifeWeekSlot | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [fullView, setFullView] = useState(lifeCalendarFullView);
  const gridScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setFullView(lifeCalendarFullView);
  }, [lifeCalendarFullView]);

  const setFullViewPersisted = (next: boolean) => {
    setFullView(next);
    startTransition(async () => {
      const res = await trySave(
        () => updateSettingsAction({ lifeCalendarFullView: next }),
        () => setFullView(!next),
      );
      if (res) router.refresh();
    });
  };

  const span = clampLifeSpanYears(lifeSpanYears);

  const lifeDayMap = useMemo(
    () => new Map(lifeDays.map((d) => [d.date, d])),
    [lifeDays],
  );

  const lifeStats = useMemo(
    () => (birthDate ? computeLifeStats(birthDate, span, today) : null),
    [birthDate, span, today],
  );

  const grid = useMemo(
    () =>
      birthDate && lifeStats
        ? buildLifeWeekGrid(birthDate, span, lifeStats.ageYears)
        : { weeks: [], rows: [], viewStartAge: 0 },
    [birthDate, span, lifeStats],
  );

  const lifeWeekMap = useMemo(
    () => buildLifeWeekMap(lifeWeeks, grid.weeks),
    [lifeWeeks, grid.weeks],
  );

  // Switching views rebuilds the grid at a different row height, so the
  // position that was centred is not centred any more — re-aim after either.
  const currentAge = lifeStats?.ageYears;
  useEffect(() => {
    if (fullView || !gridScrollRef.current || currentAge == null) return;
    const root = gridScrollRef.current;
    // The week you are in, CENTRED — not fifteen years above it pinned to the
    // top. That older aim put the current row roughly a screen down, which was
    // survivable while a year was one thin line and is not now that a year is
    // two lines on a phone: the one row the page exists to show sat below the
    // fold on open.
    const target = root.querySelector<HTMLElement>(
      `[data-life-age="${currentAge}"]`,
    );
    if (!target) return;
    // offsetTop against the scroller rather than scrollIntoView: that walks up
    // and scrolls every ancestor it can, which on the phone layout drags the
    // whole page instead of the grid.
    const centre = () => {
      root.scrollTop = Math.max(
        0,
        target.offsetTop - (root.clientHeight - target.offsetHeight) / 2,
      );
    };
    centre();
    // On rotation a year changes between one row and two. Preserve the
    // reader's position when browsing away from the current year.
    const observer = new ResizeObserver(() => {
      if (
        root.scrollTop < target.offsetTop + target.offsetHeight &&
        root.scrollTop + root.clientHeight > target.offsetTop
      )
        centre();
    });
    observer.observe(root);
    return () => observer.disconnect();
  }, [birthDate, grid.rows.length, currentAge, fullView]);

  const memoryCount = useMemo(() => {
    let n = 0;
    for (const w of lifeWeeks) {
      if (w.mood || w.note?.trim()) n += 1;
    }
    for (const d of lifeDays) {
      if (d.mood || d.note?.trim()) n += 1;
    }
    return n;
  }, [lifeWeeks, lifeDays]);

  // Worked out once: a star per year of life, not a date check in each of the grid's cells.
  const birthdayWeeks = useMemo(
    () =>
      new Set(
        grid.weeks
          .filter((w) => weekHoldsBirthday(w, birthDate))
          .map((w) => w.weekStart),
      ),
    [grid.weeks, birthDate],
  );

  const weekHasNote = (week: LifeWeekSlot) => {
    const entry = lifeWeekMap.get(week.weekStart);
    if (entry?.note?.trim()) return true;
    return week.days.some((d) => {
      const day = lifeDayMap.get(d);
      return Boolean(day?.note?.trim() || day?.mood);
    });
  };

  const openWeek = (weekStart: string) => {
    const week = grid.weeks.find((w) => w.weekStart === weekStart) ?? null;
    setSelectedWeek(week);
    setDialogOpen(true);
  };

  const fullViewControl = (
    <label className="ml-auto flex cursor-pointer items-center gap-2 text-faint">
      <span className="select-none">Full view</span>
      <Switch checked={fullView} onCheckedChange={setFullViewPersisted} />
    </label>
  );

  const report = lifeStats && (
    <>
      <div className="shrink-0 rounded-[14px] border border-border bg-surface px-5 py-3 max-lg:border-0 max-lg:p-0 lg:shadow-[2px_2px_0_var(--shadow)]">
        <div className="mb-2.5 flex flex-wrap gap-x-10 gap-y-2 max-lg:mb-2 max-lg:flex-col max-lg:gap-1 sm:gap-x-14">
          <StatLine
            label="Days"
            lived={lifeStats.livedDays}
            left={lifeStats.leftDays}
          />
          <StatLine
            label="Weeks"
            lived={lifeStats.livedWeeks}
            left={lifeStats.leftWeeks}
          />
          <StatLine
            label="Age"
            lived={lifeStats.ageYears}
            left={lifeStats.ageLeftYears}
            suffix="y"
          />
          <StatLine
            label="Of life"
            lived={lifeStats.livedPct}
            left={100 - lifeStats.livedPct}
            suffix="%"
            livedClassName="text-primary"
          />
          <StatLine
            label="Memories"
            lived={memoryCount}
            hideLeft
            livedClassName="text-tasks"
          />
        </div>
        <div className="mb-2 h-[9px] overflow-hidden rounded-full bg-border2">
          <div
            className="h-full rounded-full bg-primary transition-all"
            style={{ width: `${lifeStats.livedPct}%` }}
          />
        </div>
        <div className="flex flex-wrap justify-between gap-2 font-mono text-[11px] text-faint">
          <span>
            {lifeStats.livedPct}% of life behind you ·{" "}
            {100 - lifeStats.livedPct}% ahead
          </span>
          <span>
            {lifeStats.birthDate} → {lifeStats.endDate}
          </span>
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] text-faint max-lg:mt-2">
        {fullView ? (
          <>
            <LegendSwatch className="bg-lived" label="lived" />
            <LegendSwatch className="bg-ahead" label="ahead" />
            <LegendSwatch className="bg-[var(--life-now)]" label="this week" />
            <LegendSwatch className="bg-amber-500" label="birthday" />
            <span className="h-3 w-px bg-border" />
            {LIFE_MOODS.map((m) => (
              <LegendSwatch
                key={m.value}
                className="border-0"
                style={{ background: m.color }}
                label={m.label}
              />
            ))}
            <span className="text-faint2">
              full life · {span} years · select a week for details
            </span>
          </>
        ) : (
          <>
            <LegendSwatch className="bg-lived" label="lived" />
            <LegendSwatch
              className="border border-border2 bg-transparent"
              label="ahead"
            />
            <LegendSwatch className="bg-[var(--life-now)]" label="this week" />
            <span className="flex items-center gap-1.5">
              <Star
                aria-hidden
                fill="currentColor"
                strokeWidth={0}
                className="h-[11px] w-[11px] shrink-0 text-amber-500"
              />
              birthday
            </span>
            <span className="h-3 w-px bg-border" />
            {LIFE_MOODS.map((m) => (
              <LegendSwatch
                key={m.value}
                className="border-0"
                style={{ background: m.color }}
                label={m.label}
              />
            ))}
            <span className="text-faint2">
              each box = one week · select to add a memory + mood
            </span>
          </>
        )}
        <div className="ml-auto hidden lg:flex">{fullViewControl}</div>
      </div>
    </>
  );

  return (
    <>
      <Topbar
        title="Life calendar"
        mobileAction={
          lifeStats && (
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className="flex h-9 items-center gap-1 rounded-lg border border-border bg-surface px-2 text-xs font-semibold"
                  aria-label="Life report"
                >
                  <span className="text-primary">{lifeStats.livedPct}%</span>{" "}
                  lived
                  <ChevronDown className="size-3.5" />
                </button>
              </PopoverTrigger>
              <PopoverContent
                align="end"
                collisionPadding={12}
                className="max-h-[var(--radix-popover-content-available-height)] w-[min(340px,calc(100vw-24px))] overflow-y-auto"
              >
                {report}
              </PopoverContent>
            </Popover>
          )
        }
        dayPct={stats.dayPct}
        habitsLabel={stats.habitsLabel}
        topStreak={stats.topStreak}
        birthDate={birthDate}
        lifeSpanYears={lifeSpanYears}
      />

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden pb-0 animate-pumma-view">
        {!birthDate ? (
          <div
            className="overflow-y-auto rounded-[14px] border-2 border-dashed border-border bg-surface2/50 px-6 py-12 text-center"
            style={{ boxShadow: "2px 2px 0 var(--shadow)" }}
          >
            <p className="m-0 text-sm font-semibold text-ink">
              Set your birth date to begin
            </p>
            <p className="mx-auto mt-2 max-w-sm text-[13px] text-faint">
              Your life calendar maps up to {span} years, one square per week.
            </p>
            <Link
              href="/settings"
              className="mt-4 inline-block rounded-lg bg-ink px-4 py-2 text-sm font-bold text-background"
            >
              Open settings
            </Link>
          </div>
        ) : (
          lifeStats && (
            <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-hidden">
              <div className="hidden lg:contents">{report}</div>
              <div className="order-last flex shrink-0 items-center gap-3 text-[11px] text-muted lg:hidden">
                <div className="flex items-center gap-3">
                  <LegendSwatch className="bg-lived" label="lived" />
                  <LegendSwatch
                    className="bg-[var(--life-now)]"
                    label="this week"
                  />
                </div>
                {fullViewControl}
              </div>

              <div
                className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[14px] border border-border bg-surface px-4 py-3 max-lg:px-2 max-lg:py-2 sm:px-5"
                style={{ boxShadow: "2px 2px 0 var(--shadow)" }}
              >
                <div className="mb-2.5 flex shrink-0 items-center justify-between font-mono text-[10px] tracking-wide text-faint2">
                  <span className={cn(fullView ? "pl-[22px]" : "pl-[30px]")}>
                    AGE 0
                  </span>
                  {/* "per row" stopped being true on a phone the moment a
                      year wrapped onto two lines; a year is still 52 weeks
                      either way, so that is what it says there. */}
                  <span className={fullView ? "text-[9px]" : undefined}>
                    <span className="max-sm:hidden">
                      ← {LIFE_GRID_COLS} WEEKS PER ROW →
                    </span>
                    <span className="sm:hidden">
                      ← {LIFE_GRID_COLS} WEEKS PER YEAR →
                    </span>
                  </span>
                  <span
                    className={cn(
                      "max-sm:pr-0",
                      fullView ? "pr-[32px]" : "pr-[42px]",
                    )}
                  >
                    AGE {span}
                  </span>
                </div>
                <div
                  ref={gridScrollRef}
                  className={cn(
                    "relative min-h-0 flex-1",
                    fullView
                      ? "flex flex-col overflow-y-auto"
                      : "overflow-y-auto overflow-x-hidden",
                  )}
                >
                  <div
                    className={cn(
                      "flex flex-col",
                      fullView
                        ? "h-full flex-1 gap-px max-lg:min-h-[260px]"
                        : "gap-[3px] max-sm:gap-[5px]",
                    )}
                  >
                    {grid.rows.map((row) => (
                      <div
                        key={row.age}
                        data-life-age={row.age}
                        className={cn(
                          "flex min-h-0 items-center",
                          fullView
                            ? "flex-1 gap-px"
                            : "gap-[3px] max-sm:gap-[5px]",
                          !fullView && row.decadeGap && "mt-1.5",
                        )}
                      >
                        <span
                          className={cn(
                            "shrink-0 pr-0.5 text-right font-mono tabular-nums",
                            fullView
                              ? "w-[22px] text-[7px]"
                              : "w-[30px] text-[9px] max-sm:w-[22px] max-sm:text-[8px]",
                            row.age === lifeStats.ageYears
                              ? "font-bold text-primary"
                              : row.ageEmphasis
                                ? "font-bold text-faint"
                                : "text-faint",
                            fullView && !row.ageEmphasis && "text-faint2",
                          )}
                        >
                          {fullView
                            ? row.age % 10 === 0 ||
                              row.age === lifeStats.ageYears
                              ? row.age
                              : ""
                            : row.showAgeLabel
                              ? row.age
                              : ""}
                        </span>
                        <div
                          className={cn(
                            "flex min-h-0 min-w-0 flex-1",
                            fullView
                              ? "h-full gap-px"
                              : // 1px BETWEEN the two lines of a year, while
                                // the stacks above use 5px BETWEEN years — a
                                // year has to read as one block or wrapping it
                                // turns the grid into an undifferentiated wall
                                // and the "one row, one year" idea is lost.
                                "gap-[3px] max-sm:flex-wrap max-sm:gap-[1px]",
                          )}
                        >
                          {row.cells.map((week, col) => {
                            if (!week) {
                              return (
                                <LifeWeekEmpty
                                  key={`e-${row.age}-${col}`}
                                  fullView={fullView}
                                />
                              );
                            }
                            const entry = lifeWeekMap.get(week.weekStart);
                            return (
                              <LifeWeekCell
                                key={week.weekStart}
                                weekStart={week.weekStart}
                                weekEnd={week.weekEnd}
                                weekIndex={week.weekIndex}
                                today={today}
                                mood={entry?.mood}
                                hasNote={weekHasNote(week)}
                                hasBirthday={birthdayWeeks.has(week.weekStart)}
                                fullView={fullView}
                                onSelect={openWeek}
                              />
                            );
                          })}
                        </div>
                        <span
                          className={cn(
                            "shrink-0 pl-1 font-mono tabular-nums text-faint2 max-sm:hidden",
                            fullView
                              ? "w-[32px] text-[7px]"
                              : "w-[42px] text-[9px]",
                            row.yearEmphasis && "font-bold text-faint",
                          )}
                        >
                          {fullView
                            ? row.age % 10 === 0 ||
                              row.age === lifeStats.ageYears
                              ? row.yearLabel
                              : ""
                            : row.yearLabel}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )
        )}
      </div>

      <LifeWeekDialog
        week={selectedWeek}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        birthDate={birthDate}
        lifeWeek={
          selectedWeek
            ? (lifeWeekMap.get(selectedWeek.weekStart) ?? null)
            : null
        }
        today={today}
      />
    </>
  );
}

function StatLine({
  label,
  lived,
  left,
  suffix = "",
  livedLabel = "lived",
  leftLabel = "left",
  livedClassName,
  leftClassName = "text-primary",
  hideLeft = false,
}: {
  label: string;
  lived: number;
  left?: number;
  suffix?: string;
  livedLabel?: string;
  leftLabel?: string;
  livedClassName?: string;
  leftClassName?: string;
  hideLeft?: boolean;
}) {
  const value = (n: number, className?: string) => (
    <span className={className}>
      {n.toLocaleString()}
      {suffix && (
        <span className="text-[13px] font-medium text-faint max-lg:text-[11px]">
          {suffix}
        </span>
      )}
    </span>
  );

  return (
    <div className="max-lg:flex max-lg:items-center max-lg:justify-between">
      <div className="lg:mb-1.5 font-mono text-[10px] tracking-widest text-faint2">
        {label}
      </div>
      <div className="text-[21px] font-extrabold tracking-tight text-ink max-lg:text-[15px]">
        {hideLeft ? (
          value(lived, livedClassName)
        ) : (
          <>
            {value(lived, livedClassName)}
            <span className="ml-1.5 text-[13px] font-medium text-faint max-lg:ml-1 max-lg:text-[10px]">
              {livedLabel}
            </span>
            {value(left!, cn("ml-2", leftClassName))}
            <span className="ml-1.5 text-[13px] font-medium text-faint max-lg:ml-1 max-lg:text-[10px]">
              {leftLabel}
            </span>
          </>
        )}
      </div>
    </div>
  );
}

function LegendSwatch({
  label,
  className,
  style,
}: {
  label: string;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <span className="flex items-center gap-1.5">
      <span
        className={cn("h-[11px] w-[11px] shrink-0", className)}
        style={style}
      />
      {label}
    </span>
  );
}
