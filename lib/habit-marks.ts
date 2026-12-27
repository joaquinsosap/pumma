import type { HabitEntry } from "@/lib/schemas";
import { addDaysToIsoDate, getDefaultTimezone } from "@/lib/timezone";
import { DOW_LETTERS_SUN } from "@/lib/date";

/** One press on a habit's box: the period it stands for, and which way the press wants it. */
export type HabitMark = {
  habitId: string;
  start: string;
  end: string;
  markDate: string;
  done: boolean;
};

const inPeriod = (mark: Omit<HabitMark, "done" | "markDate">) => (e: HabitEntry) =>
  e.habitId === mark.habitId && e.date >= mark.start && e.date <= mark.end;

/**
 * The entries once a press is saved, so a screen can show it on the click.
 * Same rule as the server: a period is done when ANY entry falls in it, so
 * undoing clears the whole period.
 */
export function withHabitMark(entries: HabitEntry[], mark: HabitMark): HabitEntry[] {
  const inside = inPeriod(mark);
  if (!mark.done) return entries.filter((e) => !inside(e));
  if (entries.some(inside)) return entries;
  return [
    ...entries,
    {
      id: `optimistic:${mark.habitId}:${mark.markDate}`,
      userId: "optimistic",
      habitId: mark.habitId,
      date: mark.markDate,
      done: true,
    },
  ];
}

/** The last seven days with today at the end, each with the letter of its weekday. */
export function lastSevenDays(
  today: string,
  timeZone: string = getDefaultTimezone(),
): { date: string; letter: string; weekday: string }[] {
  return [6, 5, 4, 3, 2, 1, 0].map((back) => {
    const date = addDaysToIsoDate(today, -back, timeZone);
    const day = new Date(date + "T00:00");
    return {
      date,
      letter: DOW_LETTERS_SUN[day.getDay()]!,
      weekday: day.toLocaleDateString("en-US", { weekday: "long" }),
    };
  });
}
