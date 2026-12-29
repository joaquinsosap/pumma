// The review as the page shows it: what is stored, laid over the tasks as they
// are now. Pure. Tasks that are due are never stored as questions, they are
// read off the tasks, so one finished or moved elsewhere is not asked about.
import type { Project, Tag, Task } from "@/lib/schemas";
import {
  reviewRowSchema,
  type DailyReview,
  type ReviewRow,
} from "@/lib/schemas/daily-review";
import { coveredBy, leftOf, standing } from "@/lib/daily-review/answer";
import { knownFiling, sideOfWork } from "@/lib/daily-review/filing";
import { asking, isKnown, smallIn } from "@/lib/daily-review/known";
import {
  countPlan,
  followPlan,
  startPlan,
  type PlanCount,
} from "@/lib/daily-review/plan";
import { settled } from "@/lib/daily-review/settle";
import { toldBy } from "@/lib/daily-review/from";
import { cardOf, wholeTitle, type Card } from "@/lib/daily-review/tile";
import { statusLockLine } from "@/lib/jira/status-lock";
import { filterByLifeView } from "@/lib/life-area";
import { isLifeTag } from "@/lib/life-area-sync";
import {
  addRefusal,
  isOnMyPlate,
  othersIn,
  taskRefusal,
} from "@/lib/sharing/rules";
import { dateOf, dateWord, dayIn, isLate, shiftDays } from "@/lib/task-dates";
import { ticketFromUrl } from "@/lib/ticket-link";
import { dayOfStamp } from "@/lib/timezone";
import type { LifeView } from "@/lib/types";

export type { Card };

export type ViewRow = Pick<
  ReviewRow,
  | "id"
  | "kind"
  | "taskId"
  | "why"
  | "said"
  | "likely"
  | "changed"
  | "pick"
  | "to"
  | "ticks"
  | "stamp"
  | "state"
  | "problem"
> & {
  /** The task's own name, or what the work is called while it has no task. */
  title: string;
  /** What the helper called the work, to start a new task from when the match is wrong. */
  work: string;
  /** The chat it was done in, by the name that chat has. */
  chat: string | null;
  /** Its own task. Null while it has none. */
  card: Card | null;
  /** The date it goes by, and which one that is. */
  due: string | null;
  dueWord: string;
  projectId: string | null;
  tagIds: string[];
  project: { title: string; color: string } | null;
  tags: { id: string; name: string; color: string }[];
  /** Tasks this work made, finished or changed. */
  cards: Card[];
  /** A task that may be this very work. */
  maybe: Card | null;
  /** What this line saves together: the names of the small ones. */
  gathers: string[];
  /** Work the helper could not place, so it asks which project. */
  unplaced: boolean;
  /** Checklist items nobody ticked yet. */
  left: { id: string; title: string; likely: boolean }[];
  /** Why its status can't be changed here, as the screen says it. */
  lock: string | null;
  /** Why nothing else about it can be changed here, or why nothing can be added there. */
  held: string | null;
  /** The ticket it follows. Nothing is sent there from a review, and the preview says so. */
  ticket: string | null;
  /** Who else sees the change. */
  others: string | null;
};

export type Receipt = Pick<
  ReviewRow,
  "id" | "taskId" | "pick" | "dueBefore" | "dueAfter"
> & {
  title: string;
  result: NonNullable<ReviewRow["result"]>;
  /** False once the task was deleted, so nothing links to it. */
  here: boolean;
};

export type ReviewView = {
  date: string;
  today: string;
  /** Work a helper thinks finished one of the person's tasks. */
  finished: ViewRow[];
  /** Work on one of them that did not finish it, or does not say. */
  worked: ViewRow[];
  /** Work with no task yet. */
  missing: ViewRow[];
  /** Work that is on its tasks already, or was left out before. Nothing to ask. */
  known: ViewRow[];
  /** Errands with no project of their own. Offered together, not asked. */
  small: ViewRow[];
  /** Projects in the order the page has them: the one with the most open tasks first. */
  order: string[];
  /** Due that day and still open. */
  due: ViewRow[];
  /** Due before it and still open. */
  older: ViewRow[];
  /** Done that day already. Nothing to ask. */
  tracked: {
    id: string;
    title: string;
    project: string | null;
    doneOn: string;
  }[];
  /** What this review changed. */
  receipt: Receipt[];
  plan: PlanCount & { whole: boolean };
  /** none: no helper sends drafts. waiting: one does, and this day's has not come. */
  notes: "none" | "waiting" | "here";
  coverage: DailyReview["coverage"];
  /** Activity the helper could not name, by project title. */
  loose: { project: string | null; count: number }[];
  /** Other days where work from a helper still waits. */
  waiting: { date: string; count: number }[];
  /** What this day still needs: see `leftOf`. The older list is offered, not counted. */
  open: number;
  /** All that waits here and on other days: the badge. */
  pending: number;
  /** The same, on the side of life that is not showing. */
  elsewhere: number;
};

export type ReviewInput = {
  date: string;
  today: string;
  now: string;
  timezone: string;
  life: LifeView;
  review: DailyReview | null;
  /** Other days lately, without their words. */
  days: DailyReview[];
  /** Everything this person can open, both sides of life. */
  tasks: Task[];
  projects: Project[];
  tags: Tag[];
  /** Whether a Jira is connected. */
  jira: boolean;
};

/** Said about work whose project was deleted since it came in. */
export const PROJECT_GONE =
  "Its project is gone. Edit this one and pick another.";

const BLANK = reviewRowSchema.parse({ id: "", kind: "due" });
export const dueRowId = (taskId: string) => `t:${taskId}`;
/** The question about a task that was due, before anybody answered it. */
export const dueRow = (taskId: string): ReviewRow => ({
  ...BLANK,
  id: dueRowId(taskId),
  taskId,
});

/** A line a helper sent is called like its chat, until somebody gives it other words. */
const helpersName = (row: ReviewRow) =>
  row.id.startsWith("w:") && !row.edited ? row.title : null;

/** Its day has come by the end of this one, and it is still open. */
export const dueBy = (task: Task, date: string): boolean =>
  isLate(task, shiftDays(date, 1));
const rank = { high: 0, med: 1, low: 2 };
const byPriority = (a: Task, b: Task) =>
  rank[a.priority] - rank[b.priority] ||
  (dateOf(a) ?? "").localeCompare(dateOf(b) ?? "");

export function reviewView(input: ReviewInput): ReviewView {
  const { date, today, now, timezone, life, review, projects, tags } = input;
  const lists = { projects, tags };
  const byId = new Map(input.tasks.map((t) => [t.id, t]));
  const taskOf = (row: ReviewRow) =>
    (row.taskId && byId.get(row.taskId)) || null;
  const projectById = new Map(projects.map((p) => [p.id, p]));
  const tagById = new Map(tags.map((t) => [t.id, t]));
  const plate = input.tasks.filter(isOnMyPlate);

  const shows = (area: Task["lifeArea"]) =>
    filterByLifeView([{ lifeArea: area }], life).length > 0;
  const rowShows = (row: ReviewRow) =>
    shows(taskOf(row)?.lifeArea ?? sideOfWork(row, lists));

  /** The rows of a day as they stand now, the ones about finished tasks left out. */
  const current = (day: DailyReview) =>
    day.rows.map((r) => {
      const row = settled(r, byId, now);
      return standing(row, taskOf(row));
    });
  const isOver = (row: ReviewRow) => taskOf(row)?.status === "done";
  const asks = (row: ReviewRow) => row.state !== "saved" && !isOver(row);

  /** The work of a day that still needs an answer. */
  const workIn = (rows: ReviewRow[]) =>
    asking(rows, byId).filter(
      (r) => r.kind !== "due" && asks(r) && !coveredBy(r, rows),
    );
  const lockOf = (task: Task) =>
    taskRefusal(task, "tick") ?? statusLockLine(task, input.jira);
  const card = (id: string | null): Card[] => {
    const task = id ? byId.get(id) : undefined;
    if (!task) return [];
    const project = (task.projectId && projectById.get(task.projectId)) || null;
    return [cardOf(task, { project, lock: lockOf(task), date, timezone })];
  };

  const rows = review ? current(review) : [];
  const saved = rows.filter((r) => r.state === "saved");
  // One row per task: work a helper found says more than its date does.
  const found = workIn(rows);
  const answered = new Map(
    rows.filter((r) => r.kind === "due" && asks(r)).map((r) => [r.taskId, r]),
  );
  const settledTasks = new Set(
    [...saved, ...found].flatMap((r) => r.taskId ?? []),
  );
  const late = plate
    .filter((t) => dueBy(t, date))
    .filter((t) => !settledTasks.has(t.id))
    .sort(byPriority)
    .map((t) => answered.get(t.id) ?? dueRow(t.id));

  const toView = (row: ReviewRow): ViewRow => {
    const task = taskOf(row);
    const filing = task ?? knownFiling(row, lists);
    const project = filing.projectId
      ? (projectById.get(filing.projectId) ?? null)
      : null;
    return {
      id: row.id,
      kind: row.kind,
      taskId: row.taskId,
      why: row.why,
      said: row.said,
      cards: row.cards.flatMap(card),
      maybe:
        (row.kind === "new" && !row.edited && card(row.maybeTaskId)[0]) || null,
      gathers: row.gathers.flatMap(
        (id) => rows.find((r) => r.id === id)?.title ?? [],
      ),
      likely: row.likely,
      changed: row.changed,
      pick: row.pick,
      to: row.to,
      ticks: row.ticks,
      stamp: row.stamp,
      state: row.state,
      problem: row.problem,
      title: task ? wholeTitle(task) : row.title,
      work: row.title,
      chat: toldBy(row.why).chat ?? helpersName(row),
      card: card(row.taskId)[0] ?? null,
      due: task && dateOf(task),
      dueWord: task ? dateWord(task) : "Due",
      projectId: filing.projectId,
      tagIds: filing.tagIds,
      project: project && { title: project.title, color: project.color },
      tags: filing.tagIds.flatMap((id) => {
        const tag = tagById.get(id);
        return tag && !isLifeTag(tag.name) && !tag.isProjectPrimary
          ? [{ id, name: tag.name, color: tag.color }]
          : [];
      }),
      unplaced: row.kind === "new" && filing.projectId === null && !row.edited,
      left: (task?.subtasks ?? [])
        .filter((s) => !s.done)
        .map((s) => ({
          id: s.id,
          title: s.title,
          likely: row.likelyTicks.includes(s.id),
        })),
      lock: task ? lockOf(task) : null,
      held: task
        ? taskRefusal(task, "edit")
        : row.projectId && !project
          ? PROJECT_GONE
          : addRefusal(project),
      ticket: ticketFromUrl(task?.ticketUrl)?.key ?? null,
      others: othersIn(project),
    };
  };

  const list = (from: ReviewRow[]) =>
    from.filter((r) => rowShows(r)).map(toView);
  const known = list(rows.filter((r) => isKnown(r, byId)));
  const small = list(smallIn(rows));
  const openTasks = new Map<string, number>();
  for (const t of plate) {
    if (t.status === "done" || !t.projectId) continue;
    openTasks.set(t.projectId, (openTasks.get(t.projectId) ?? 0) + 1);
  }
  const order = [...openTasks].sort((x, y) => y[1] - x[1]).map(([id]) => id);

  const matches = list(found.filter((r) => r.kind === "match"));
  const finished = matches.filter((r) => r.likely === "done");
  const worked = matches.filter((r) => r.likely !== "done");
  const missing = list(found.filter((r) => r.kind === "new"));
  const onDay = (r: ReviewRow) => dayIn(dateOf(taskOf(r)!)) === date;
  const due = list(late.filter(onDay));
  const older = list(late.filter((r) => !onDay(r)));

  const others = input.days
    .filter((d) => d.date !== date && d.date < today)
    .map((d) => ({ date: d.date, rows: workIn(current(d)) }));
  const waitingIn = (shown: (r: ReviewRow) => boolean) =>
    others
      .map((d) => ({ date: d.date, count: leftOf(d.rows.filter(shown)) }))
      .filter((d) => d.count > 0);
  /** What this day still needs, apart from its older list, and the days before it. */
  const total = (shown: (r: ReviewRow) => boolean) =>
    waitingIn(shown).reduce(
      (n, d) => n + d.count,
      leftOf([...found, ...late.filter(onDay)].filter(shown)),
    );

  // Named by the work that finished them, so not once more under "Already tracked".
  const mine = new Set([
    ...saved.flatMap((r) => r.taskId ?? []),
    ...known.flatMap((r) => r.cards.map((c) => c.id)),
  ]);
  const matched = new Set(
    rows.filter((r) => r.kind === "match" && isOver(r)).map((r) => r.taskId),
  );
  const tracked = plate.flatMap((t) => {
    const doneOn = dayOfStamp(t.completedAt, timezone);
    if (t.status !== "done" || !doneOn || mine.has(t.id)) return [];
    if ((doneOn !== date && !matched.has(t.id)) || !shows(t.lifeArea))
      return [];
    const project = t.projectId ? projectById.get(t.projectId) : undefined;
    return [
      { id: t.id, title: t.title, project: project?.title ?? null, doneOn },
    ];
  });

  const plan = followPlan(
    review?.plan ?? startPlan(plate, date, now, timezone),
    plate,
    date,
    timezone,
  );
  const planned = plan.tasks.filter((p) => {
    const task = byId.get(p.taskId);
    return task ? shows(task.lifeArea) : life === "both";
  });

  const loose = new Map<string | null, number>();
  for (const { projectId, count } of review?.loose ?? []) {
    const project = projectId ? projectById.get(projectId) : undefined;
    if (project && !shows(project.lifeArea)) continue;
    const title = project?.title ?? null;
    loose.set(title, (loose.get(title) ?? 0) + count);
  }

  return {
    date,
    today,
    finished,
    worked,
    missing,
    known,
    small,
    order,
    due,
    older,
    tracked,
    receipt: saved
      .filter((r) => r.result && r.result !== "kept" && rowShows(r))
      .map((r) => {
        const task = taskOf(r);
        return {
          id: r.id,
          taskId: r.taskId,
          title: task?.title ?? (r.title || "A deleted task"),
          pick: r.pick,
          result: r.result!,
          dueBefore: r.dueBefore,
          dueAfter: r.dueAfter,
          here: Boolean(task),
        };
      }),
    plan: { ...countPlan({ ...plan, tasks: planned }), whole: plan.whole },
    notes: review?.draft
      ? "here"
      : input.days.some((d) => d.draft)
        ? "waiting"
        : "none",
    coverage: review?.coverage ?? [],
    loose: [...loose].map(([project, count]) => ({ project, count })),
    waiting: waitingIn(rowShows),
    open: leftOf([...matches, ...missing, ...due]),
    pending: total(rowShows),
    elsewhere: total((r) => !rowShows(r)),
  };
}
