import { iso } from "@/lib/date";
import { entityHref } from "@/lib/entity-href";
import { hrefWithLife, type LifeView } from "@/lib/life-area";
import type { Task } from "@/lib/schemas";
import { isOnMyPlate } from "@/lib/sharing/rules";

export type TasksTab = "today" | "upcoming" | "all";

/** Links to the tasks list. Defaults to the full list — pass a tab when the
 *  link means a specific slice (e.g. Home's "Today's tasks" widget). */
export function tasksListHref(
  lifeView: LifeView,
  tab: TasksTab = "all",
): string {
  return hrefWithLife(`/tasks?tab=${tab}`, lifeView);
}

export function taskDetailHref(
  task: Task,
  lifeView: LifeView,
  today = iso(),
): string {
  const d = (task.due ?? "").slice(0, 10);
  const tab: TasksTab =
    d && d < today
      ? "today"
      : d === today
        ? "today"
        : d > today
          ? "upcoming"
          : "all";
  return hrefWithLife(`/tasks?tab=${tab}&task=${task.id}`, lifeView);
}

/**
 * Where one task opens. Tasks leaves out the ones this person can only look
 * at, so those open on their board.
 */
export function openTaskHref(
  task: Pick<Task, "id" | "projectId" | "shared">,
): string {
  return isOnMyPlate(task) || !task.projectId
    ? entityHref("task", task.id)
    : `${entityHref("project", task.projectId)}&task=${task.id}`;
}
