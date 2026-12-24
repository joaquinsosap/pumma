import type { Task } from "@/lib/schemas";
import type { TaskPriority } from "@/lib/types";
import { dateOf, dayIn, hourIn } from "@/lib/task-dates";

const PRIORITY_RANK: Record<TaskPriority, number> = { high: 0, med: 1, low: 2 };

/** Its date as strings that sort: no date after every real one, no hour after every hour. */
function dateKeys(task: Task): [day: string, hour: string] {
  const date = dateOf(task);
  return [dayIn(date) ?? "\uffff", hourIn(date) ?? "\uffff"];
}

/**
 * Order tasks by priority, highest first.
 *
 * Strictly by priority — done tasks are NOT sunk to the bottom. Sinking them
 * split the list into two priority runs, so a MID sitting under a LOW read as
 * a broken sort even though both runs were ordered. The strikethrough already
 * says a task is finished; the order shouldn't have to say it twice.
 *
 * Within a priority band tasks run by day, then by hour: an Oct 20 14:00 sits
 * above an Oct 21 09:00, a timed task leads the untimed ones on its day, and
 * undated tasks go last. Ties hold the order they arrived in, since the sort is
 * stable.
 */
export function sortTasksByPriority(tasks: Task[]): Task[] {
  return tasks
    .map((task, index) => ({ task, index }))
    .sort((a, b) => {
      const rankDelta =
        PRIORITY_RANK[a.task.priority] - PRIORITY_RANK[b.task.priority];
      if (rankDelta) return rankDelta;

      const [dayA, hourA] = dateKeys(a.task);
      const [dayB, hourB] = dateKeys(b.task);
      if (dayA !== dayB) return dayA < dayB ? -1 : 1;
      if (hourA !== hourB) return hourA < hourB ? -1 : 1;

      return a.index - b.index;
    })
    .map((entry) => entry.task);
}
