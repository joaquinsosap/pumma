// Pure goal-progress computation. No data-layer imports, so this module is safe
// to import from Client Components. The async sync helpers that read/write the
// database live in lib/goal-sync-server.ts.
import type { Habit, HabitEntry, Project, Task } from "@/lib/schemas";
import { iso, streakOf } from "@/lib/date";
import { projectProgress } from "@/lib/metrics";

export const DEFAULT_HABIT_GOAL_STREAK = 30;

export function habitEntryDates(
  habitId: string,
  habitEntries: HabitEntry[],
): Set<string> {
  return new Set(
    habitEntries.filter((e) => e.habitId === habitId).map((e) => e.date),
  );
}

export function habitStreakProgress(
  habitId: string,
  habitEntries: HabitEntry[],
  targetStreak: number,
  today: string = iso(),
): { streak: number; target: number; progress: number } {
  const target = Math.max(1, targetStreak || DEFAULT_HABIT_GOAL_STREAK);
  const streak = streakOf(habitEntryDates(habitId, habitEntries), today);
  const progress = Math.min(100, Math.round((streak / target) * 100));
  return { streak, target, progress };
}

/** The share of tasks carrying any of these tags that are done; following a tag nothing carries yet is 0%. */
export function tagGoalProgress(
  tagIds: string[],
  tasks: Task[],
): { done: number; total: number; progress: number } {
  const followed = new Set(tagIds);
  const counted = tasks.filter((t) => t.tagIds.some((id) => followed.has(id)));
  const done = counted.filter((t) => t.status === "done").length;
  const total = counted.length;
  return { done, total, progress: total ? Math.round((done / total) * 100) : 0 };
}

export function computeGoalProgress(
  goalId: string,
  projects: Project[],
  habits: Habit[],
  habitEntries: HabitEntry[],
  tasks: Task[],
  trackTagIds: string[] = [],
): number | null {
  const linkedProjects = projects.filter((p) => p.goalId === goalId);
  const linkedHabits = habits.filter(
    (h) => h.goalIds.includes(goalId) && !h.archived,
  );

  if (!linkedProjects.length && !linkedHabits.length && !trackTagIds.length) {
    return null;
  }

  const parts: number[] = [];

  if (trackTagIds.length) parts.push(tagGoalProgress(trackTagIds, tasks).progress);

  if (linkedProjects.length) {
    const sum = linkedProjects.reduce(
      (acc, p) => acc + projectProgress(p.id, tasks).progress,
      0,
    );
    parts.push(sum / linkedProjects.length);
  }

  if (linkedHabits.length) {
    const sum = linkedHabits.reduce((acc, h) => {
      const target = h.goalTargetStreak ?? DEFAULT_HABIT_GOAL_STREAK;
      return acc + habitStreakProgress(h.id, habitEntries, target).progress;
    }, 0);
    parts.push(sum / linkedHabits.length);
  }

  return Math.round(parts.reduce((a, b) => a + b, 0) / parts.length);
}

/** Goals with the progress the app shows, worked out from the work under them now; a goal with nothing linked keeps its typed number. */
export function withLiveProgress<G extends { id: string; progress: number; trackTagIds: string[] }>(
  goals: G[],
  projects: Project[],
  habits: Habit[],
  habitEntries: HabitEntry[],
  tasks: Task[],
): G[] {
  return goals.map((g) => ({
    ...g,
    progress:
      computeGoalProgress(
        g.id,
        projects,
        habits,
        habitEntries,
        tasks,
        g.trackTagIds,
      ) ?? g.progress,
  }));
}

export function goalProgressBreakdown(
  goalId: string,
  projects: Project[],
  habits: Habit[],
  habitEntries: HabitEntry[],
  tasks: Task[],
  trackTagIds: string[] = [],
) {
  const linkedProjects = linkedProjectsForGoal(goalId, projects);
  const linkedHabits = linkedHabitsForGoal(goalId, habits);
  const projectParts = linkedProjects.map((project) => ({
    project,
    ...projectProgress(project.id, tasks),
  }));
  const habitParts = linkedHabits.map((habit) => ({
    habit,
    ...habitStreakProgress(
      habit.id,
      habitEntries,
      habit.goalTargetStreak ?? DEFAULT_HABIT_GOAL_STREAK,
    ),
  }));
  const overall = computeGoalProgress(
    goalId,
    projects,
    habits,
    habitEntries,
    tasks,
    trackTagIds,
  );

  return { projectParts, habitParts, overall };
}

export function goalHasLinks(
  goalId: string,
  projects: Project[],
  habits: Habit[],
  trackTagIds: string[] = [],
): boolean {
  return (
    trackTagIds.length > 0 ||
    projects.some((p) => p.goalId === goalId) ||
    habits.some((h) => h.goalIds.includes(goalId) && !h.archived)
  );
}

export function linkedProjectsForGoal(goalId: string, projects: Project[]) {
  return projects.filter((p) => p.goalId === goalId);
}

export function linkedHabitsForGoal(goalId: string, habits: Habit[]) {
  return habits.filter((h) => h.goalIds.includes(goalId) && !h.archived);
}
