import { formatTimeHM, iso, parseTimeToMinutes } from "@/lib/date";
import type { Task } from "@/lib/schemas";
import { hoursOn } from "@/lib/task-dates";

export const CALENDAR_PRIO = {
  high: "oklch(0.64 0.18 25)",
  med: "oklch(0.7 0.12 70)",
  low: "oklch(0.58 0.14 245)",
} as const;

export function calendarPrioBg(color: string): string {
  return color.replace(")", " / 0.1)");
}

/** Whether an hour of `day` has passed (or the whole day has). */
export function isHourPast(
  hour: string,
  day: string,
  now: Date = new Date(),
  timeZone?: string,
): boolean {
  const today = iso(now, timeZone);
  if (day < today) return true;
  if (day > today) return false;
  const nowMins = parseTimeToMinutes(formatTimeHM(now, timeZone));
  return parseTimeToMinutes(hour) < nowMins;
}

/** A day's tasks, the ones with an hour that day first. */
export function sortCalendarDayTasks(tasks: Task[], day: string): Task[] {
  const hour = (t: Task) => hoursOn(t, day)?.from ?? "\uffff";
  return [...tasks].sort((a, b) =>
    hour(a) < hour(b) ? -1 : hour(a) > hour(b) ? 1 : 0,
  );
}

/**
 * Today is already in the account's zone. Count calendar days without
 * converting device midnight back to that zone, which can move a tap to
 * yesterday when the device and account disagree.
 */
export function calendarMonth(today: string, offset: number) {
  const [year, month] = today.split("-").map(Number);
  const first = new Date(Date.UTC(year, month - 1 + offset, 1));
  if (!Number.isFinite(first.getTime())) first.setTime(Date.UTC(year, month - 1, 1));
  const label = first.toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const leading = (first.getUTCDay() + 6) % 7;
  const days = Array.from({ length: 42 }, (_, index) => {
    const date = new Date(first);
    date.setUTCDate(1 - leading + index);
    return {
      ds: date.toISOString().slice(0, 10),
      day: date.getUTCDate(),
      inM: date.getUTCMonth() === first.getUTCMonth(),
    };
  });
  return { label, days };
}
