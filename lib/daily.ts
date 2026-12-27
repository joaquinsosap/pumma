import type { Task, Habit, HabitEntry, Note } from "@/lib/schemas";
import { addDaysToIsoDate, dayOfStamp } from "@/lib/timezone";
import {
  habitAppliesOn,
  normalizeHabitFrequency,
  currentHabitPeriod,
  habitStreak,
} from "@/lib/habit-visibility";
import type { WeekStart } from "@/lib/date";
import { dateOf, isLate, isOn } from "@/lib/task-dates";

export function showEdition(
  today: string,
  last: string | undefined,
  params: Record<string, unknown>,
  tourSeen: boolean,
) {
  return (
    tourSeen &&
    last !== "off" &&
    last !== today &&
    Object.keys(params).every((key) => key === "life")
  );
}

type Work = Pick<
  Task,
  | "id"
  | "title"
  | "priority"
  | "due"
  | "start"
  | "end"
  | "days"
  | "status"
  | "completedAt"
  | "ticketUrl"
  | "sourceUrl"
  | "ticketMine"
>;
type Routine = Pick<
  Habit,
  "id" | "name" | "archived" | "createdAt" | "frequency"
>;
type Entry = Pick<HabitEntry, "habitId" | "date" | "done">;
type Memo = Pick<
  Note,
  "id" | "title" | "hidden" | "pinned" | "updatedAt" | "body"
>;

const shift = (date: string, n: number) => addDaysToIsoDate(date, n, "UTC");
const rank = { high: 0, med: 1, low: 2 };
function byPriority(a: Work, b: Work) {
  return (
    rank[a.priority] - rank[b.priority] ||
    (dateOf(a) ?? "").localeCompare(dateOf(b) ?? "")
  );
}

export function dailyReport(input: {
  today: string;
  timezone: string;
  weekStart: WeekStart;
  tasks: Work[];
  habits: Routine[];
  habitEntries: Entry[];
  notes: Memo[];
}) {
  const { today, timezone, weekStart, tasks, habitEntries } = input;
  const yesterday = shift(today, -1);
  const dayOf = (date: string | null) => dayOfStamp(date, timezone);
  const work = tasks.map(
    ({
      id,
      title,
      due,
      start,
      end,
      days,
      priority,
      status,
      ticketMine,
      ticketUrl,
      sourceUrl,
      completedAt,
    }) => ({
      id,
      title,
      due,
      start,
      end,
      days,
      priority,
      status,
      ticketMine,
      ticketUrl,
      sourceUrl,
      completedAt,
    }),
  );
  const open = work.filter((t) => t.status !== "done");
  const plan = work
    .filter((t) => isOn(t, today))
    .sort(
      (a, b) =>
        Number(a.status === "done") - Number(b.status === "done") ||
        byPriority(a, b),
    );
  // One worked on today is in the plan, late or not.
  const late = open
    .filter((t) => isLate(t, today) && !isOn(t, today))
    .sort(byPriority);
  const backlog = open.filter((t) => !dateOf(t)).sort(byPriority);
  const completed = work.filter(
    (t) => t.status === "done" && dayOf(t.completedAt) === yesterday,
  );
  const counts = new Map<string, number>();
  for (const task of work) {
    const date = task.status === "done" && dayOf(task.completedAt);
    if (date) counts.set(date, (counts.get(date) ?? 0) + 1);
  }
  const week = Array.from({ length: 7 }, (_, i) => {
    const date = shift(today, i - 7);
    return { date, count: counts.get(date) ?? 0 };
  });
  const entries = new Map<string, Set<string>>();
  for (const e of habitEntries) {
    if (!e.done || e.date > today) continue;
    const set = entries.get(e.habitId) ?? new Set<string>();
    set.add(e.date);
    entries.set(e.habitId, set);
  }
  const active = input.habits.filter((h) => !h.archived);
  const yesterdayHabits = active.filter(
    (h) =>
      h.frequency.type === "daily" &&
      (dayOf(h.createdAt) ?? today) <= yesterday &&
      habitAppliesOn(h.frequency, yesterday),
  );
  const missed = yesterdayHabits
    .filter((h) => !entries.get(h.id)?.has(yesterday))
    .map((h) => h.name);
  const habits = active
    .filter((h) => habitAppliesOn(h.frequency, today))
    .map((h) => {
      const frequency = normalizeHabitFrequency(h.frequency.type);
      const dates = entries.get(h.id) ?? new Set<string>();
      // The account's today is already a calendar date. Use the same period
      // boundaries and scheduled days off as the Habits screen.
      const { start, end } = currentHabitPeriod(frequency, weekStart, today);
      const done = Array.from(dates).some((day) => day >= start && day <= end);
      const streak = habitStreak(
        frequency,
        dates,
        weekStart,
        today,
        h.frequency,
      );
      return { id: h.id, name: h.name, frequency, streak, done, start, end };
    });
  const visible = input.notes
    .filter((n) => !n.hidden)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  // An existing MCP client can file a briefing as a normal dated note.
  const brief = visible.find(
    (n) => n.title.trim().toLowerCase() === "daily brief " + today,
  );
  const notes = visible
    .filter(
      (n) =>
        n !== brief &&
        (n.pinned || [yesterday, today].includes(dayOf(n.updatedAt) ?? "")),
    )
    .slice(0, 4)
    .map(({ id, title }) => ({ id, title }));
  return {
    today,
    yesterday,
    plan,
    late,
    backlog,
    completed,
    week,
    habits,
    missed,
    yesterdayTotal: yesterdayHabits.length,
    notes,
    brief: brief ? { id: brief.id, text: brief.body.slice(0, 700) } : null,
  };
}
export type DailyReport = ReturnType<typeof dailyReport>;
