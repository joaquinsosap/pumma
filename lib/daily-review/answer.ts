// What can be answered about a row of the review, and which answers change a
// task. Pure: the screen offers by these rules and the server holds to them.
import type { Task } from "@/lib/schemas";
import type { ReviewPick, ReviewRow } from "@/lib/schemas/daily-review";
import { GONE, taskRefusal } from "@/lib/sharing/rules";
import { hasPlan, isOn, onDay, planOf } from "@/lib/task-dates";

export const PICKS: Record<ReviewRow["kind"], readonly ReviewPick[]> = {
  match: ["done", "still_open", "wrong"],
  new: ["add_done", "add_open", "skip"],
  due: ["done", "move", "leave"],
};

/** The answers that can put the task on a day. Only "move" has to. */
const DATED: readonly ReviewPick[] = ["move", "still_open", "add_open"];
const TICKING: readonly ReviewPick[] = ["done", "still_open"];

export type Answer = {
  pick: ReviewPick | null;
  /** "today" is the day it is applied. */
  to: string | null;
  ticks: string[];
};

/** Applying this answer makes or changes a task. The others only close the row. */
export function writes(row: Pick<ReviewRow, "pick" | "to" | "ticks">): boolean {
  if (row.pick === "still_open") return row.to !== null || row.ticks.length > 0;
  return (
    row.pick === "done" ||
    row.pick === "move" ||
    row.pick === "add_done" ||
    row.pick === "add_open"
  );
}

/** How much these still need: an answer each, and once all of them have one, a yes to the changes. */
export const leftOf = (rows: Pick<ReviewRow, "pick">[]): number =>
  Math.max(
    rows.filter((r) => r.pick === null).length,
    Math.min(rows.length, 1),
  );

/** The row with its answer taken back, open again. */
export const withoutAnswer = (row: ReviewRow): ReviewRow => ({
  ...row,
  state: "open",
  problem: "",
  pick: null,
  to: null,
  ticks: [],
  seen: null,
});

/** The row as things stand: work matched to a task that is gone has no task yet, so it is asked about as new. */
export function standing(row: ReviewRow, task: Task | null): ReviewRow {
  const asked = row.state === "open" || row.state === "failed";
  if (row.kind !== "match" || task || !asked) return row;
  return { ...withoutAnswer(row), kind: "new", taskId: null };
}

/**
 * The line that speaks for this one's task already: one with an answer, about
 * its date or its work, or another piece of work on it that comes first. One
 * question per task is enough. A wrong match says nothing about the task.
 */
export function coveredBy(
  row: ReviewRow,
  rows: ReviewRow[],
): ReviewRow | undefined {
  if (row.kind !== "match" || row.pick !== null) return undefined;
  // What a helper matched itself goes before what was linked by hand.
  const turn = (r: ReviewRow) =>
    rows.indexOf(r) + (r.edited ? rows.length : 0);
  return rows.find(
    (r) =>
      r !== row &&
      r.taskId === row.taskId &&
      r.pick !== "wrong" &&
      (r.pick !== null || (r.kind === "match" && turn(r) < turn(row))),
  );
}

/** The date a task has to meet. Its start is left out: starting the work gives it one, and that is no new date. */
const meets = (task: Task) => task.due ?? planOf(task).end;

/** Where a task put on another day lands: its due date keeps its hour, days of work are just that day. */
export const landing = (task: Task | null | undefined, day: string): string =>
  task?.due && !hasPlan(task) ? onDay(day, task.due) : day;

/** Whether it is there. */
export const landed = (task: Task, on: string): boolean =>
  task.due === on || (hasPlan(task) && isOn(task, on.slice(0, 10)));

const openItems = (task: Task) =>
  task.subtasks.filter((s) => !s.done).map((s) => s.id);

/** Why this can't be answered so, as the screen says it. Null when it can. `lock` is why Jira holds the task's status. */
export function answerRefusal(
  row: ReviewRow,
  { pick, to, ticks }: Answer,
  task: Task | null,
  today: string,
  lock: string | null,
): string | null {
  if (pick === null) return null;
  if (!PICKS[row.kind].includes(pick)) return "Invalid input";
  if (row.kind !== "new" && !task) return GONE;
  if (pick === "move" && !to) return "Pick a date first.";
  if (to && DATED.includes(pick) && to !== "today" && to < today) {
    return "Pick today or a later date.";
  }
  if (!task) return null;
  if (pick === "done") {
    const refused = taskRefusal(task, "tick") ?? lock;
    if (refused) return refused;
  }
  const edits =
    (to && DATED.includes(pick)) || (ticks.length && TICKING.includes(pick));
  return edits ? taskRefusal(task, "edit") : null;
}

/** The row with this answer on it. A draft: nothing happens to a task until it is applied. */
export function withAnswer(
  row: ReviewRow,
  { pick, to, ticks }: Answer,
  task: Task | null,
  stamp: string,
): ReviewRow {
  const open = task ? openItems(task) : [];
  return {
    ...row,
    state: "open",
    problem: "",
    changed: false,
    stamp,
    pick,
    to: pick && DATED.includes(pick) ? to : null,
    ticks:
      pick && TICKING.includes(pick)
        ? open.filter((id) => ticks.includes(id))
        : [],
    seen:
      pick && task
        ? {
            status: task.status,
            due: meets(task),
            updatedAt: task.updatedAt ?? null,
          }
        : null,
  };
}

/**
 * Whether the task moved on since it was answered: somebody gave it another
 * date, so "I did it" or "move it" may not be meant any more. Finished
 * meanwhile is no clash: there is nothing left to do then.
 */
export function movedOn(row: Pick<ReviewRow, "seen">, task: Task): boolean {
  return row.seen !== null && row.seen.due !== meets(task);
}
