// The dates of a task, and the one place that says what they mean.
//
// `start` and `end` are the days it is worked on, `due` the day it has to be
// ready. Each is optional and is "YYYY-MM-DD", with "THH:MM" after it when it
// has an hour. The day it was finished is `completedAt` and nothing else.
//
// Pure. Every screen asks here whether a task is late, or on a day.

import type { Task } from "@/lib/schemas";

export type Dates = Pick<Task, "due" | "start" | "end" | "days">;
export type DatedTask = Dates & Pick<Task, "status" | "completedAt">;
type Plan = { start: string | null; end: string | null };
/** What changes in a task when its dates do. */
export type DatesPatch = Partial<Pick<Task, "due" | "start" | "end" | "days">>;

const DAY_MS = 86_400_000;
const at = (day: string) => Date.parse(`${day.slice(0, 10)}T00:00Z`);

/** The day of a date, its hour left out. */
export const dayIn = (date: string | null | undefined): string | null =>
  date ? date.slice(0, 10) : null;

/** The hour of a date, "HH:MM". Null when it has none. */
export const hourIn = (date: string | null | undefined): string | null =>
  date?.split("T")[1]?.slice(0, 5) || null;

export const shiftDays = (day: string, by: number): string =>
  new Date(at(day) + by * DAY_MS).toISOString().slice(0, 10);

/** How many days from one to the other. The same day is 0. */
export const daysApart = (from: string, to: string): number =>
  Math.round((at(to) - at(from)) / DAY_MS);

/** The same date on another day, its hour kept. */
export const onDay = (day: string, date: string | null | undefined): string => {
  const hour = hourIn(date);
  return hour ? `${day}T${hour}` : day;
};

/**
 * The days it is planned for. A task stretched on a timeline before there were
 * two dates kept how many days it takes, `due` the last of them: read as those.
 */
export function planOf({ start, end, days, due }: Dates): Plan {
  if (start || end || !due || !days || days < 2) {
    return { start: start ?? null, end: end ?? null };
  }
  const last = due.slice(0, 10);
  return { start: shiftDays(last, 1 - days), end: last };
}

export const hasPlan = (task: Dates): boolean => {
  const { start, end } = planOf(task);
  return Boolean(start || end);
};

/** The one date it goes by where only one fits: when it is due, else when its work ends, else when it starts. */
export function dateOf(task: Dates): string | null {
  const { start, end } = planOf(task);
  return task.due ?? end ?? start;
}

/** What that one date is, in a word. */
export const dateWord = (task: Dates): "Due" | "Ends" | "Starts" =>
  task.due ? "Due" : planOf(task).end ? "Ends" : "Starts";

/**
 * How many days late it is, 0 when it is not. Past its due date, or past the
 * end of its work when it has none. One that only says when it starts is late
 * while nobody started it, and once somebody did it is just running.
 */
export function daysLate(task: DatedTask, today: string): number {
  if (task.status === "done") return 0;
  if (task.status === "doing" && !task.due && !planOf(task).end) return 0;
  const day = dayIn(dateOf(task));
  return day && day < today ? daysApart(day, today) : 0;
}

export const isLate = (task: DatedTask, today: string): boolean =>
  daysLate(task, today) > 0;

/**
 * Whether it is on a day's list: due that day, or worked on then. A start with
 * no end counts on that day alone, or a task left running would be on every
 * list for months. One finished early is off the days that were left.
 */
export function isOn(task: DatedTask, day: string): boolean {
  if (dayIn(task.due) === day) return true;
  const { start, end } = planOf(task);
  const first = dayIn(start ?? end);
  let last = dayIn(end ?? start);
  if (!first || !last) return false;
  const finished = task.status === "done" ? dayIn(task.completedAt) : null;
  if (finished && finished < last) last = finished;
  return first <= day && day <= last;
}

/** Whether any of its days, or the one it is due, falls in these. Both ends count. */
export function touches(task: Dates, from: string, to: string): boolean {
  const { start, end } = planOf(task);
  const first = dayIn(start ?? end);
  const last = dayIn(end ?? start);
  const due = dayIn(task.due);
  return Boolean(
    (due && due >= from && due <= to) ||
      (first && last && first <= to && last >= from),
  );
}

/** Whether anything about it is still to come after a day. */
export function isAfter(task: DatedTask, day: string): boolean {
  const { start, end } = planOf(task);
  return [task.due, start, end].some((d) => d && d.slice(0, 10) > day);
}

/** Its hours on a day, "HH:MM". One with an hour to be ready by has that one alone. Null when it takes no place in the day. */
export function hoursOn(
  task: Dates,
  day: string,
): { from: string; to: string | null } | null {
  const { start, end } = planOf(task);
  const from = dayIn(start) === day ? hourIn(start) : null;
  if (from) {
    const to = dayIn(end) === day ? hourIn(end) : null;
    return { from, to: to && to > from ? to : null };
  }
  const by = dayIn(task.due) === day ? hourIn(task.due) : null;
  return by ? { from: by, to: null } : null;
}

export type BarDays = {
  first: string;
  last: string;
  /** plan: from its start to its end. running: started, no end picked, so as far as today.
      due: only the day it is due, no plan yet. done: until it was finished. */
  kind: "plan" | "running" | "due" | "done";
};

/** The days of its bar on a timeline. Null when it has no day at all. */
export function barOf(task: DatedTask, today: string): BarDays | null {
  const { start, end } = planOf(task);
  const first = dayIn(start);
  const finished = task.status === "done" ? dayIn(task.completedAt) : null;
  if (finished) {
    const from = first && first < finished ? first : finished;
    return { first: from, last: finished, kind: "done" };
  }
  const last = dayIn(end);
  if (first && !last && first <= today && task.status !== "done") {
    return { first, last: today, kind: "running" };
  }
  const one = first ?? last;
  if (one) return { first: one, last: last ?? one, kind: "plan" };
  const due = dayIn(task.due);
  return due ? { first: due, last: due, kind: "due" } : null;
}

/** A plan where the end does not come before the start. The one that was just set stays, the other goes along. */
export function inOrder(plan: Plan, set: "start" | "end"): Plan {
  const { start, end } = plan;
  if (!start || !end) return plan;
  const kept = set === "start" ? start : end;
  let other = set === "start" ? end : start;
  if (end.slice(0, 10) < start.slice(0, 10)) {
    other = onDay(kept.slice(0, 10), other);
  }
  const next = set === "start" ? { start, end: other } : { start: other, end };
  const sameDay = dayIn(next.start) === dayIn(next.end);
  const from = hourIn(next.start);
  const to = hourIn(next.end);
  // Two hours of one day the wrong way round: the one that was not touched loses its hour.
  if (sameDay && from && to && to <= from) {
    const day = kept.slice(0, 10);
    return set === "start" ? { start, end: day } : { start: day, end };
  }
  return next;
}

/** The save that gives a task these planned days. */
export const planPatch = (
  task: Pick<Dates, "days">,
  { start, end }: Plan,
): DatesPatch => ({
  start,
  end,
  // How it was kept before: left there, it would come back once both are cleared.
  ...((task.days ?? 1) > 1 ? { days: 1 } : {}),
});

/** One date of a task set, moved, or taken off with null. */
export function setDate(
  task: Dates,
  which: "start" | "end" | "due",
  date: string | null,
): DatesPatch {
  const plan = planOf(task);
  if (which === "due") {
    // The old way kept the plan inside the due date, so it is written out before that moves.
    return {
      ...((task.days ?? 1) > 1 ? planPatch(task, plan) : {}),
      due: date,
    };
  }
  return planPatch(task, inOrder({ ...plan, [which]: date }, which));
}

/** What can be asked of a task's dates at once. Null takes one off, one left out stays. */
export type AskedDates = Partial<Pick<Task, "start" | "end" | "due">>;

/** Several dates of a task set, one after the other. */
export function setDates(task: Dates, asked: AskedDates): DatesPatch {
  let patch: DatesPatch = {};
  for (const which of ["start", "end", "due"] as const) {
    const date = asked[which];
    if (date === undefined) continue;
    patch = { ...patch, ...setDate({ ...task, ...patch }, which, date) };
  }
  return patch;
}

/** The planned days, all moved so that the first is this one. */
function shifted(plan: Plan, day: string): Plan {
  const first = dayIn(plan.start ?? plan.end)!;
  const by = daysApart(first, day);
  const move = (date: string | null) =>
    date && onDay(shiftDays(date.slice(0, 10), by), date);
  return { start: move(plan.start), end: move(plan.end) };
}

/**
 * A task put on another day. Its plan goes there and keeps its length, and what
 * was started keeps its start and ends there instead. The due date stays, unless
 * that would leave it late. With only a due date, that is what moves, and with
 * no date at all it gets one day of work.
 */
export function movedTo(task: DatedTask, day: string): DatesPatch {
  const plan = planOf(task);
  if (!plan.start && !plan.end) {
    return task.due ? { due: onDay(day, task.due) } : { start: day, end: day };
  }
  const running =
    task.status === "doing" && plan.start && plan.start.slice(0, 10) <= day;
  const next = running
    ? inOrder({ start: plan.start, end: onDay(day, plan.end) }, "end")
    : shifted(plan, day);
  const late = task.due && task.due.slice(0, 10) < day;
  return {
    ...planPatch(task, next),
    ...(late ? { due: onDay(day, task.due) } : {}),
  };
}

/** What a task's status changes in its dates: started work has a start. */
export function statusDates(
  task: DatedTask,
  status: Task["status"],
  today: string,
): DatesPatch {
  if (status !== "doing" || task.status === "doing") return {};
  const { start } = planOf(task);
  if (start && start.slice(0, 10) <= today) return {};
  return setDate(task, "start", today);
}

/** The save that gives a task another status, and what that says about its dates. */
export const statusChange = (
  task: DatedTask,
  status: Task["status"],
  today: string,
  /** The day it was finished, when that is not today. */
  finished: string = today,
): DatesPatch & Pick<Task, "status" | "completedAt"> => ({
  status,
  completedAt: status === "done" ? finished : null,
  ...statusDates(task, status, today),
});

export const plural = (n: number, one: string): string =>
  `${n} ${one}${n === 1 ? "" : "s"}`;

/** What its dates come to, said in a line. */
export function datesSaid(
  task: DatedTask,
  today: string,
): { lead: string; rest: string; late: boolean } | null {
  const bar = barOf(task, today);
  if (!bar) return null;
  const due = dayIn(task.due);
  const long = plural(daysApart(bar.first, bar.last) + 1, "day");

  if (task.status === "done") {
    if (bar.kind !== "done") return null;
    const early = due ? daysApart(bar.last, due) : 0;
    const rest = !due
      ? ""
      : early > 0
        ? `finished ${plural(early, "day")} early`
        : early < 0
          ? `finished ${plural(-early, "day")} late`
          : "finished on its due date";
    return planOf(task).start
      ? { lead: `Took ${long}`, rest, late: false }
      : rest
        ? { lead: rest[0].toUpperCase() + rest.slice(1), rest: "", late: false }
        : null;
  }

  const late = daysLate(task, today);
  const work =
    bar.kind === "running"
      ? `going for ${long}`
      : bar.kind === "plan" && planOf(task).end
        ? `${long} of work`
        : "";
  if (late) {
    return { lead: `${plural(late, "day")} late`, rest: work, late: true };
  }
  const over = due && bar.kind !== "due" ? daysApart(due, bar.last) : 0;
  if (over > 0) {
    return {
      lead: `Ends ${plural(over, "day")} after it is due`,
      rest: work,
      late: true,
    };
  }
  const left = due ? daysApart(today, due) : null;
  const dueIn =
    left === null
      ? ""
      : left === 0
        ? "due today"
        : `${plural(left, "day")} left`;
  if (bar.kind === "running" || bar.kind === "due" || !work) {
    const lead = work || dueIn;
    if (lead) {
      return {
        lead: lead[0].toUpperCase() + lead.slice(1),
        rest: work ? dueIn : "",
        late: false,
      };
    }
    const until = daysApart(today, bar.first);
    return {
      lead: until > 0 ? `Starts in ${plural(until, "day")}` : "Starts today",
      rest: "",
      late: false,
    };
  }
  const spare = due ? daysApart(bar.last, due) : 0;
  return {
    lead: work,
    rest: !due
      ? ""
      : spare
        ? `${spare} to spare before it is due`
        : "ends the day it is due",
    late: false,
  };
}

/** A project's days, said next to its name. */
export function projectSaid(
  { due }: { due?: string | null },
  today: string,
  finished = false,
): { text: string; late: boolean } | null {
  if (!due || finished) return null;
  const left = daysApart(today, due);
  if (left < 0) return { text: `${plural(-left, "day")} late`, late: true };
  return {
    text: left ? `${plural(left, "day")} left` : "Due today",
    late: false,
  };
}
