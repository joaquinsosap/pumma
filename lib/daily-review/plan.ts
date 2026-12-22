// What a day had planned, and what became of it. Pure, so each case can be
// tested on its own. The plan holds ids, dates and states, never words.
import type { DayPlan, PlannedTask } from "@/lib/schemas/daily-review";
import type { Task } from "@/lib/schemas";
import { dayOfStamp } from "@/lib/timezone";

export type PlanTask = Pick<
  Task,
  "id" | "due" | "status" | "completedAt" | "updatedAt"
>;

const dueDay = (task: { due: string | null }) => task.due?.slice(0, 10) ?? null;

/** On that day's plan: due then, and still to do or finished that same day. */
function isPlanned(task: PlanTask, date: string, timezone: string): boolean {
  return (
    dueDay(task) === date &&
    (task.status !== "done" || dayOfStamp(task.completedAt, timezone) === date)
  );
}

const planned = (task: PlanTask, from: PlannedTask["from"]): PlannedTask => ({
  taskId: task.id,
  due: task.due ?? "",
  status: task.status,
  from,
  now: task.status === "done" ? "done" : "open",
  movedTo: null,
});

/**
 * The plan of a day, saved the first time anything looks. It is whole when it
 * is saved that day, before any task was written: then this is what the day
 * began with. Later than that something may have moved already, and it says so.
 */
export function startPlan(
  tasks: PlanTask[],
  date: string,
  now: string,
  timezone: string,
): DayPlan {
  return {
    at: now,
    whole:
      dayOfStamp(now, timezone) === date &&
      !tasks.some((t) => dayOfStamp(t.updatedAt, timezone) === date),
    tasks: tasks
      .filter((t) => isPlanned(t, date, timezone))
      .map((t) => planned(t, "start")),
  };
}

/** What became of a planned task. Given another date first and finished on a later day, it was moved. */
function became(
  task: PlanTask,
  date: string,
  timezone: string,
): "open" | "done" | "moved" {
  const here = dueDay(task) === date;
  if (task.status !== "done") return here ? "open" : "moved";
  const finished = dayOfStamp(task.completedAt, timezone);
  return here || (finished !== null && finished <= date) ? "done" : "moved";
}

/**
 * The same plan brought up to now: what was put on it since, finished, given
 * another date or deleted. A task keeps the date it was planned with, and one
 * finished and then deleted still counts as finished. Hands back the plan it
 * was given when nothing is different, so nobody writes that.
 */
export function followPlan(
  plan: DayPlan,
  tasks: PlanTask[],
  date: string,
  timezone: string,
): DayPlan {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  let changed = false;
  const followed = plan.tasks.map((p) => {
    const task = byId.get(p.taskId);
    const now = task
      ? became(task, date, timezone)
      : p.now === "done"
        ? "done"
        : "gone";
    const movedTo = now === "moved" ? (task?.due ?? null) : null;
    if (now === p.now && movedTo === p.movedTo) return p;
    changed = true;
    return { ...p, now, movedTo } satisfies PlannedTask;
  });
  const known = new Set(plan.tasks.map((p) => p.taskId));
  const added = tasks
    .filter((t) => !known.has(t.id) && isPlanned(t, date, timezone))
    .map((t) => planned(t, "later"));
  if (!changed && !added.length) return plan;
  return { ...plan, tasks: [...followed, ...added] };
}

export type PlanCount = {
  planned: number;
  later: number;
  done: number;
  moved: number;
  gone: number;
  open: number;
};

/** The day in numbers. */
export function countPlan(plan: DayPlan): PlanCount {
  const is = (now: PlannedTask["now"]) =>
    plan.tasks.filter((t) => t.now === now).length;
  return {
    planned: plan.tasks.filter((t) => t.from === "start").length,
    later: plan.tasks.filter((t) => t.from === "later").length,
    done: is("done"),
    moved: is("moved"),
    gone: is("gone"),
    open: is("open"),
  };
}
