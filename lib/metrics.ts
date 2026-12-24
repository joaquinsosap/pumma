import type { Habit, HabitEntry, Task } from "@/lib/schemas";
import { iso } from "@/lib/date";
import { isOn } from "@/lib/task-dates";

/** A habit switched off on the Habits page is kept there, and counts nowhere else. */
const switchedOn = (habits: Habit[]) => habits.filter((h) => !h.archived);

export function dayDonePercent(
  tasks: Task[],
  habits: Habit[],
  habitEntries: HabitEntry[],
  today: string = iso(),
): number {
  const todayTasks = tasks.filter((t) => isOn(t, today));
  const tasksDone = todayTasks.filter((t) => t.status === "done").length;
  const live = switchedOn(habits);
  const habitsDone = live.filter((h) =>
    habitEntries.some((e) => e.habitId === h.id && e.date === today),
  ).length;
  const total = todayTasks.length + live.length;
  if (!total) return 0;
  return Math.round(((tasksDone + habitsDone) / total) * 100);
}

export function projectProgress(
  projectId: string,
  tasks: Task[],
): { progress: number; label: string } {
  const linked = tasks.filter((t) => t.projectId === projectId);
  if (!linked.length) return { progress: 0, label: "0/0" };
  const done = linked.filter((t) => t.status === "done").length;
  return {
    progress: Math.round((done / linked.length) * 100),
    label: `${done}/${linked.length}`,
  };
}

type Tagged = { tagIds: string[] };

/** Count each row once per tag, even on old rows with repeated ids. */
export function tagCounts(...groups: Tagged[][]) {
  const counts = new Map<string, number>();
  for (const rows of groups) {
    for (const { tagIds } of rows) {
      for (const id of new Set(tagIds)) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  return counts;
}

/** A deleted task may still be selected when the menu opens. Ignore it. */
export function selectionTagState(tasks: (Tagged & { id: string })[], ids: string[]) {
  const selected = new Set(ids);
  const rows = tasks.filter((task) => selected.has(task.id));
  const counts = tagCounts(rows);
  return (id: string) => {
    const count = counts.get(id);
    return !count ? "none" : count === rows.length ? "all" : "some";
  };
}

export function tagsByUsage<T extends { id: string; name: string }>(
  tags: T[],
  tasks: Tagged[],
  notes: Tagged[],
): (T & { count: number })[] {
  const counts = tagCounts(tasks, notes);
  return tags
    .map((tag) => ({
      ...tag,
      count: counts.get(tag.id) ?? 0,
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function openTaskCount(tasks: Task[]): number {
  return tasks.filter((t) => t.status !== "done").length;
}

export function habitsDoneToday(
  habits: Habit[],
  habitEntries: HabitEntry[],
  today: string = iso(),
): { done: number; total: number; label: string } {
  const live = switchedOn(habits);
  const done = live.filter((h) =>
    habitEntries.some((e) => e.habitId === h.id && e.date === today),
  ).length;
  return { done, total: live.length, label: `${done} / ${live.length}` };
}

export function topStreak(
  habits: Habit[],
  habitEntries: HabitEntry[],
  streakFn: (dates: Set<string>, habit: Habit) => number,
): number {
  return Math.max(
    0,
    ...switchedOn(habits).map((h) => {
      const set = new Set(
        habitEntries.filter((e) => e.habitId === h.id).map((e) => e.date),
      );
      return streakFn(set, h);
    }),
  );
}
