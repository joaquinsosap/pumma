import type { Habit, HabitEntry, Project, Task } from "@/lib/schemas";
import { habitAppliesOn, normalizeHabitFrequency } from "@/lib/habit-visibility";
import { lifeSideOfProject } from "@/lib/project-tags";
import { dateOf, dayIn } from "@/lib/task-dates";
import { sortTasksByPriority } from "@/lib/task-order";

/**
 * What Home's Pending view shows: what you are on, then what you jotted down.
 *
 * "Doing" comes first from anywhere, since it is what you said you are on.
 * After it, the open tasks with no date that live nowhere in particular: no
 * project, a project that is gone, or Personal or Work, which are where a
 * typed #personal or #work files a loose task. A task in a real project has
 * its board; a task with a date shows on that day. Newest first, because the
 * thing you just wrote down is the one you came to see.
 *
 * `projects` are the ones in view, which name Personal and Work.
 * `allProjectIds` are every project the account has, so a project hidden by
 * the Personal or Work view still counts as real rather than gone.
 */
export function pendingTasks(
  tasks: Task[],
  projects: Pick<Project, "id" | "title">[],
  allProjectIds: string[] = projects.map((p) => p.id),
): Task[] {
  const existing = new Set(allProjectIds);
  const lifeProjects = new Set(
    projects.filter((p) => lifeSideOfProject(p.title) !== null).map((p) => p.id),
  );
  const isLoose = (projectId: string | null) =>
    !projectId || !existing.has(projectId) || lifeProjects.has(projectId);
  const doing = sortTasksByPriority(tasks.filter((t) => t.status === "doing"));
  const loose = tasks
    .filter((t) => t.status === "todo" && !dateOf(t) && isLoose(t.projectId))
    // createdAt is a day, so two tasks from one day go by `order`, which a
    // capture sets lower than everything before it.
    .sort((a, b) =>
      a.createdAt !== b.createdAt
        ? a.createdAt < b.createdAt
          ? 1
          : -1
        : a.order - b.order,
    );
  return [...doing, ...loose];
}

export type DayTaskSummary = {
  /** Finished on that day, whatever day they were due. */
  done: Task[];
  /** Due that day, or its work ended then, and still not done. */
  leftOpen: Task[];
};

/** The tasks behind Home's Yesterday view, for any one day. */
export function dayTaskSummary(tasks: Task[], day: string): DayTaskSummary {
  return {
    done: sortTasksByPriority(
      tasks.filter(
        (t) =>
          t.status === "done" && (t.completedAt ?? "").slice(0, 10) === day,
      ),
    ),
    leftOpen: sortTasksByPriority(
      tasks.filter(
        (t) => t.status !== "done" && dayIn(dateOf(t)) === day,
      ),
    ),
  };
}

export type DayHabitSummary = {
  /** Daily habits that applied that day and existed by then. */
  due: number;
  /** Of those, the ones ticked that day. */
  kept: number;
};

/**
 * The habit numbers behind Home's Yesterday view, for any one day.
 *
 * Only daily habits count: a weekly or monthly one is not missed by skipping a
 * day. A daily habit archived, or set to skip that weekday, is not counted
 * against it either, nor is one made later than the day unless it was ticked
 * for it anyway (past days can be ticked in the habit grid). Worked out on the
 * server, so the entries never travel to the card for two numbers.
 */
export function dayHabitSummary(
  habits: Habit[],
  habitEntries: HabitEntry[],
  day: string,
): DayHabitSummary {
  const ticked = new Set(
    habitEntries.filter((e) => e.date === day && e.done).map((e) => e.habitId),
  );
  const due = habits.filter(
    (h) =>
      !h.archived &&
      normalizeHabitFrequency(h.frequency.type) === "daily" &&
      habitAppliesOn(h.frequency, day) &&
      (h.createdAt.slice(0, 10) <= day || ticked.has(h.id)),
  );
  return { due: due.length, kept: due.filter((h) => ticked.has(h.id)).length };
}
