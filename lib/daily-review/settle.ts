// A row whose save never said how it ended: the server stopped in the middle, or
// the answer was lost. Pure. It is settled by looking at the tasks, never by
// doing it again: what is not there is offered to the person to apply again.
import type { Task } from "@/lib/schemas";
import type { ReviewRow } from "@/lib/schemas/daily-review";
import { landed } from "@/lib/daily-review/answer";

/** A save still running after this long is not running any more. */
export const SAVE_MS = 60_000;

const NOT_SAVED = "This did not get saved. Apply it again.";

/** What the tasks show an answer about one of them came to. Null when it did not happen. */
function outcome(
  row: ReviewRow,
  tasks: ReadonlyMap<string, Task>,
): Pick<ReviewRow, "taskId" | "result"> | null {
  const task = row.taskId ? tasks.get(row.taskId) : undefined;
  if (!task) return null;
  const ticked = row.ticks.every(
    (id) => task.subtasks.find((s) => s.id === id)?.done !== false,
  );
  if (!ticked) return null;
  if (row.pick === "done") {
    return task.status === "done" ? { taskId: task.id, result: "done" } : null;
  }
  if (row.to) {
    return row.dueAfter && landed(task, row.dueAfter)
      ? { taskId: task.id, result: "moved" }
      : null;
  }
  return { taskId: task.id, result: row.ticks.length ? "ticked" : "kept" };
}

/**
 * The row, settled when its save is over and never said so. A new task that is
 * there was made, whatever was said about it at the time. Any other row comes
 * back as it is.
 */
export function settled(
  row: ReviewRow,
  tasks: ReadonlyMap<string, Task>,
  now: string,
): ReviewRow {
  if (row.state === "saved") return row;
  const over = Date.parse(now) - Date.parse(row.triedAt ?? "") >= SAVE_MS;
  if (row.state === "saving" && !over) return row;
  const made = row.opId !== null && tasks.has(row.opId);
  if (row.state !== "saving" && !made) return row;
  const came = made
    ? { taskId: row.opId, result: "added" as const }
    : outcome(row, tasks);
  if (!came) return { ...row, state: "failed", problem: NOT_SAVED };
  return {
    ...row,
    ...came,
    state: "saved",
    problem: "",
    dueBefore: row.seen?.due ?? null,
    savedAt: row.triedAt,
  };
}
