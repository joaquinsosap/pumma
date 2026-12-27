"use client";

import Link from "next/link";
import { useOptimistic, useTransition } from "react";
import { Check } from "@/components/icons";
import type { Habit, HabitEntry } from "@/lib/schemas";
import { iso, type WeekStart } from "@/lib/date";
import { lastSevenDays, withHabitMark, type HabitMark } from "@/lib/habit-marks";
import { useTimezone } from "@/components/shell/TimeZoneProvider";
import { toggleHabitPeriod } from "@/lib/actions/habits";
import { trySave } from "@/lib/try-save";
import {
  currentHabitPeriod,
  habitAppliesOn,
  habitStreak,
  normalizeHabitFrequency,
} from "@/lib/habit-visibility";
import { cn } from "@/lib/utils";
import type { Goal } from "@/lib/schemas";
import {
  WidgetHeader,
  WidgetHeaderLink,
  WidgetRowLink,
} from "@/components/home/WidgetLink";
import { hrefWithLife, type LifeView } from "@/lib/life-area";
import { CaptureButton } from "@/components/shell/CaptureButton";
import {
  habitWeekRowClass,
  habitWeekCellClass,
  HabitWeekStrip,
} from "@/components/habits/habit-week-layout";

type Props = {
  habits: Habit[];
  habitEntries: HabitEntry[];
  goals: Goal[];
  topStreak: number;
  lifeView: LifeView;
  weekStart?: WeekStart;
};

export function HomeHabitsGoals({
  habits: allHabits,
  habitEntries,
  goals,
  topStreak,
  lifeView,
  weekStart = "mon",
}: Props) {
  // Switched off on the Habits page: kept there to switch back on, not shown here.
  const habits = allHabits.filter((h) => !h.archived);
  const timeZone = useTimezone();
  const td = iso(new Date(), timeZone);
  // Today is always the last box: on a Monday, a calendar week has no day to catch up on.
  const days = lastSevenDays(td, timeZone);
  const [, startTransition] = useTransition();
  const [optimisticEntries, applyMark] = useOptimistic(
    habitEntries,
    withHabitMark,
  );

  const entriesFor = (habitId: string) =>
    new Set(
      optimisticEntries.filter((e) => e.habitId === habitId).map((e) => e.date),
    );

  const habitsDone = habits.filter((h) =>
    optimisticEntries.some((e) => e.habitId === h.id && e.date === td),
  ).length;

  // A press on a habit: its own period (a weekly habit "undone" has to clear
  // the whole week, or leftover entries keep it green) or one past day.
  const toggle = (period: Omit<HabitMark, "done">) => {
    const done = !optimisticEntries.some(
      (e) =>
        e.habitId === period.habitId &&
        e.date >= period.start &&
        e.date <= period.end,
    );
    startTransition(async () => {
      applyMark({ ...period, done });
      // The action revalidates the route; the optimistic entry above holds
      // until that lands — no extra refresh round-trip.
      await trySave(() => toggleHabitPeriod({ ...period, done }));
    });
  };

  return (
    <div className="flex flex-col gap-4 max-xl:shrink-0 xl:min-h-0 xl:overflow-y-auto">
      <section className="flex min-h-0 flex-col rounded-[13px] border border-border bg-surface px-[18px] py-[15px] max-xl:flex-none xl:min-h-[205px] xl:flex-1 xl:overflow-hidden">
        <WidgetHeader accent="habits">
          <WidgetHeaderLink href={hrefWithLife("/habits", lifeView)}>
            <span className="h-2.5 w-2.5 rounded-full bg-habits" />
            <h3 className="m-0 text-sm font-bold">Habits</h3>
            <span className="font-mono text-[11px] text-faint">
              {habitsDone} / {habits.length} today
            </span>
          </WidgetHeaderLink>
          <CaptureButton type="habit" compact />
        </WidgetHeader>
        {/* Room for the list's scrollbar here too, or each letter sits beside its box. */}
        <div
          className={cn(
            "mb-2 overflow-hidden border-b border-border2 pb-2 xl:[scrollbar-gutter:stable]",
            habitWeekRowClass,
          )}
        >
          <span />
          <span />
          <HabitWeekStrip>
            {days.map((d) => (
              <span
                key={d.date}
                className={cn(
                  habitWeekCellClass,
                  "text-center font-mono text-[9px] leading-[15px]",
                  d.date === td ? "font-bold text-ink" : "text-faint2",
                )}
              >
                {d.letter}
              </span>
            ))}
          </HabitWeekStrip>
          <span />
        </div>
        <div className="flex flex-col gap-2 max-xl:overflow-visible xl:overflow-y-auto xl:[scrollbar-gutter:stable]">
          {habits.map((h) => {
            const set = entriesFor(h.id);
            const freq = normalizeHabitFrequency(h.frequency.type);
            const period = currentHabitPeriod(freq, weekStart, td, timeZone);
            const doneToday = [...set].some(
              (d) => d >= period.start && d <= period.end,
            );
            const streak = habitStreak(freq, set, weekStart, td, h.frequency);
            return (
              <div key={h.id} className={habitWeekRowClass}>
                <button
                  type="button"
                  onClick={() =>
                    toggle({ habitId: h.id, ...period, markDate: td })
                  }
                  className={cn(
                    "flex h-[19px] w-[19px] shrink-0 items-center justify-center rounded-md border-[1.8px]",
                    doneToday
                      ? "border-none bg-habits"
                      : "border-border bg-transparent",
                  )}
                >
                  {doneToday && (
                    <Check
                      className="h-[11px] w-[11px] text-white"
                      strokeWidth={3.2}
                    />
                  )}
                </button>
                <Link
                  href={hrefWithLife(`/habits?habit=${h.id}`, lifeView)}
                  className={cn(
                    "min-w-0 truncate text-[13px] transition-colors hover:underline",
                    doneToday ? "text-ink" : "text-muted",
                  )}
                >
                  {h.name}
                </Link>
                {freq === "daily" ? (
                  <HabitWeekStrip>
                    {days.map(({ date: ds, weekday }) => {
                      const on = set.has(ds);
                      const isToday = ds === td;
                      // A day this habit does not run on keeps its slot and
                      // shows nothing at all: no fill, no outline, not even
                      // an empty box. An empty box is a miss, and a habit
                      // that runs Mon to Fri was reading as two misses every
                      // single weekend. The slot stays so the week keeps its
                      // shape and Wednesday is always the third mark along.
                      const applies = habitAppliesOn(h.frequency, ds);
                      if (!applies) {
                        return (
                          <span
                            key={ds}
                            className={habitWeekCellClass}
                            style={{ background: "transparent" }}
                          />
                        );
                      }
                      return (
                        <button
                          key={ds}
                          type="button"
                          onClick={() =>
                            toggle({
                              habitId: h.id,
                              start: ds,
                              end: ds,
                              markDate: ds,
                            })
                          }
                          aria-pressed={on}
                          aria-label={`${h.name}, ${isToday ? "today" : weekday}`}
                          title={`${on ? "Untick" : "Tick"} ${isToday ? "today" : weekday}`}
                          // The press lands on the gap around a box too, up to its neighbours.
                          className={cn(
                            habitWeekCellClass,
                            "relative cursor-pointer p-0 transition-transform after:absolute after:-inset-x-[2.5px] after:-inset-y-1.5 hover:scale-[1.18] motion-reduce:transform-none",
                          )}
                          style={{
                            background: on
                              ? "oklch(0.6 0.13 155)"
                              : "transparent",
                            border: on ? "none" : "1.5px solid var(--border)",
                            borderRadius: "3px",
                            outline: isToday
                              ? on
                                ? "2px solid oklch(0.6 0.13 155)"
                                : "2px solid var(--border)"
                              : "none",
                            outlineOffset: "1.5px",
                          }}
                        />
                      );
                    })}
                  </HabitWeekStrip>
                ) : (
                  <CadencePill frequency={freq} done={doneToday} today={td} />
                )}
                <span
                  className={cn(
                    "text-right font-mono text-[10px] font-semibold",
                    streak > 0 ? "text-habits" : "text-faint2",
                  )}
                >
                  {streak}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      <section className="flex flex-col rounded-[13px] border border-border bg-surface px-[18px] py-[15px] xl:min-h-[152px] xl:max-h-[250px] xl:flex-1">
        <WidgetHeader accent="goals">
          <WidgetHeaderLink href={hrefWithLife("/goals", lifeView)}>
            <span className="h-2.5 w-2.5 rotate-45 bg-goals" />
            <h3 className="m-0 text-sm font-bold">Goals</h3>
            <span className="font-mono text-[11px] text-faint">{goals.length}</span>
            <span className="ml-auto text-xs font-medium text-primary">
              View all →
            </span>
          </WidgetHeaderLink>
          <CaptureButton type="goal" compact />
        </WidgetHeader>
        <div className="flex flex-col gap-3 xl:min-h-0 xl:overflow-y-auto">
          {goals.slice(0, 3).map((g) => {
            const personal = g.category === "personal";
            return (
              <WidgetRowLink
                key={g.id}
                href={hrefWithLife(
                  `/goals?category=${g.category}&goal=${g.id}`,
                  lifeView,
                )}
              >
                <div className="mb-1.5 flex justify-between text-[13px]">
                  <span className="flex items-center gap-1.5">
                    <span
                      className="rounded px-1 py-px font-mono text-[9px]"
                      /* Off the tokens rather than fixed oklch values: these
                         were picked against a light panel and left dark text
                         on a dark ground once the theme flipped. */
                      style={{
                        color: personal ? "var(--goals)" : "var(--projects)",
                        background: personal
                          ? "color-mix(in oklab, var(--goals) 16%, transparent)"
                          : "color-mix(in oklab, var(--projects) 16%, transparent)",
                      }}
                    >
                      {personal ? "PERSONAL" : "WORK"}
                    </span>
                    {g.title}
                  </span>
                  <span className="font-mono font-semibold text-muted">
                    {g.progress}%
                  </span>
                </div>
                <div className="h-[7px] overflow-hidden rounded-full bg-border2">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${g.progress}%`,
                      background: personal
                        ? "oklch(0.58 0.17 300)"
                        : "oklch(0.58 0.14 245)",
                    }}
                  />
                </div>
              </WidgetRowLink>
            );
          })}
        </div>
      </section>

      <Link
        href={hrefWithLife("/habits", lifeView)}
        className="flex shrink-0 items-center gap-3.5 rounded-[13px] border border-border bg-[#1b1a18] p-[16px_18px] text-white transition-opacity hover:opacity-95"
      >
        <div className="text-[34px] leading-none">🔥</div>
        <div className="flex-1">
          <div className="text-[21px] font-extrabold leading-tight tracking-tight">
            {topStreak} days strong.
          </div>
          <div className="mt-0.5 text-[12.5px] text-white/60">
            {topStreak > 0
              ? "Skip today and you're back to zero. Don't."
              : "Start one today. Momentum compounds."}
          </div>
        </div>
      </Link>
    </div>
  );
}

/**
 * Weekly/monthly habits don't have a per-weekday answer, so the 7-box strip
 * (which silently implied "did you do it Tuesday?") is replaced by a pill that
 * names its own period. Same width as the strip, so rows stay aligned.
 */
function CadencePill({
  frequency,
  done,
  today,
}: {
  frequency: "weekly" | "monthly";
  done: boolean;
  today: string;
}) {
  const label =
    frequency === "weekly"
      ? "this week"
      : new Date(today + "T00:00").toLocaleDateString("en-US", {
          month: "long",
        });

  return (
    <span
      title={
        done
          ? `Done ${frequency === "weekly" ? "this week" : "this month"}`
          : `Not done yet ${frequency === "weekly" ? "this week" : "this month"}`
      }
      className={cn(
        "flex h-[15px] min-w-[135px] items-center justify-center gap-1 rounded-full border px-2 font-mono text-[8.5px] uppercase tracking-wider",
        done
          ? "border-transparent bg-habits/15 font-bold text-habits"
          : "border-border text-faint2",
      )}
    >
      {done && <Check className="h-2 w-2" strokeWidth={4} />}
      {label}
    </span>
  );
}
