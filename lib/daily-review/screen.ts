// What a press does to the review on the screen, and which rows get applied.
// Pure: the same answers go to the server, which checks them again.
import { quickFind, type FindContext } from "@/lib/quick-find";
import { leftOf, type Answer } from "@/lib/daily-review/answer";
import type { ReviewView, ViewRow } from "@/lib/daily-review/view";
import type { ShellTask } from "@/lib/schemas";
import type { ReviewPick } from "@/lib/schemas/daily-review";
import { normalizeSearch } from "@/lib/task-search";

/** The rows that count. The older list is offered, not asked. */
export const askedRows = (v: ReviewView) => [
  ...v.finished,
  ...v.worked,
  ...v.missing,
  ...v.due,
];
export const allRows = (v: ReviewView) => [
  ...askedRows(v),
  ...v.older,
  ...v.known,
  ...v.small,
];

/** The answers a person gave that can be applied now. */
export const chosen = (v: ReviewView) =>
  allRows(v).filter((r) => r.pick !== null && r.state !== "saving");

/** One project's work on the page: what is asked first, then what is on its tasks already. */
export type Place = {
  id: string | null;
  title: string;
  color: string | null;
  asked: ViewRow[];
  known: ViewRow[];
};

/** The work of the day by project, in the order of the projects. Work with none comes last. */
export function places(v: ReviewView): Place[] {
  const asked = [...v.finished, ...v.worked, ...v.missing];
  const found = new Map<string | null, Place>();
  const at = (row: ViewRow) => {
    const id = row.project ? row.projectId : null;
    const place = found.get(id) ?? {
      id,
      title: row.project?.title ?? "No project",
      color: row.project?.color ?? null,
      asked: [],
      known: [],
    };
    found.set(id, place);
    return place;
  };
  for (const row of asked) at(row).asked.push(row);
  for (const row of v.known) at(row).known.push(row);
  const rank = ({ id }: Place) => {
    if (id === null) return v.order.length + 1;
    const n = v.order.indexOf(id);
    return n < 0 ? v.order.length : n;
  };
  return [...found.values()].sort((a, b) => rank(a) - rank(b));
}

/** Something here waits for the person: a question, or an answer not applied yet. */
export const isAsking = (v: ReviewView) =>
  v.open > 0 || v.older.some((r) => r.pick !== null || r.state !== "open");

/** Tasks the review shows itself, so the paper's other lists leave them out. */
export const tasksShown = (v: ReviewView): Set<string> =>
  new Set([
    ...allRows(v).flatMap((r) => r.taskId ?? []),
    ...v.known.flatMap((r) => r.cards.map((c) => c.id)),
    ...v.tracked.map((t) => t.id),
  ]);

/** Every task the review names, so each of them can open over it. */
export const tasksNamed = (v: ReviewView): Set<string> =>
  new Set([
    ...tasksShown(v),
    ...allRows(v)
      .flatMap((r) => [...r.cards, ...(r.maybe ? [r.maybe] : [])])
      .map((c) => c.id),
    ...v.receipt.flatMap((r) => r.taskId ?? []),
  ]);

const counted = (v: ReviewView): ReviewView => ({
  ...v,
  open: leftOf(askedRows(v)),
});

/** The view with one row answered, while its save runs. */
export const withPressed =
  (id: string, answer: Answer, stamp: string) =>
  (v: ReviewView): ReviewView => {
    const put = (rows: ViewRow[]) =>
      rows.map((r) =>
        r.id === id
          ? {
              ...r,
              ...answer,
              stamp,
              changed: false,
              state: "open" as const,
              problem: "",
            }
          : r,
      );
    return counted({
      ...v,
      finished: put(v.finished),
      worked: put(v.worked),
      missing: put(v.missing),
      due: put(v.due),
      older: put(v.older),
    });
  };

/** The view with one row taken out: work somebody added here and took back. */
export const withoutRow =
  (id: string) =>
  (v: ReviewView): ReviewView =>
    counted({ ...v, missing: v.missing.filter((r) => r.id !== id) });

/** Added here by hand, so skipping it takes it out. */
export const isOwn = (row: Pick<ViewRow, "id">) => row.id.startsWith("m:");

const NONE: Answer = { pick: null, to: null, ticks: [] };
const keepsTicks = (pick: ReviewPick | null) =>
  pick === "done" || pick === "still_open";
const takesDay = (pick: ReviewPick | null) =>
  pick === "still_open" || pick === "add_open";

/** Press a choice. The same one again takes the answer back. */
export function press(row: ViewRow, pick: ReviewPick): Answer {
  if (row.pick === pick) return NONE;
  return {
    pick,
    to: takesDay(pick) && takesDay(row.pick) ? row.to : null,
    ticks: keepsTicks(pick) ? row.ticks : [],
  };
}

/** Press a day. For a task that was due that is the whole answer, for open work it adds to it. */
export function pressDay(row: ViewRow, to: string): Answer {
  if (row.kind !== "due") {
    return {
      pick: row.pick,
      to: row.to === to ? null : to,
      ticks: row.ticks,
    };
  }
  return row.pick === "move" && row.to === to
    ? NONE
    : { pick: "move", to, ticks: [] };
}

/** Tick a checklist item. With no answer yet, the task itself stays open. */
export function pressTick(row: ViewRow, item: string): Answer {
  const ticks = row.ticks.includes(item)
    ? row.ticks.filter((t) => t !== item)
    : [...row.ticks, item];
  const pick = keepsTicks(row.pick) ? row.pick : "still_open";
  return { pick, to: takesDay(pick) ? row.to : null, ticks };
}

/** Checklist items show where ticking them can be part of the answer. */
export const asksChecks = (row: ViewRow) =>
  row.left.length > 0 && (row.kind === "match" || row.pick === "done");

/** Open work can be put on a day. Not on the one it is on already. */
export const offersDay = (row: ViewRow) => takesDay(row.pick);

/** What was shared from a phone, open ones first and then the latest. */
export const latestShared = (
  tasks: ShellTask[],
  not: string | null,
  limit = 40,
): ShellTask[] =>
  tasks
    .filter((t) => t.id !== not && t.shared?.edit !== false)
    .sort(
      (a, b) =>
        Number(a.status === "done") - Number(b.status === "done") ||
        (b.createdAt ?? "").localeCompare(a.createdAt ?? "") ||
        b.title.localeCompare(a.title),
    )
    .slice(0, limit);

/** The words that can tell two titles apart. The shortest ones mostly hold a sentence together. */
const wordsOf = (line: string) =>
  new Set(
    normalizeSearch(line)
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length > 3),
  );

/**
 * Tasks a piece of work may belong to: those of its project first. With
 * nothing typed, the ones that share its words, then the latest touched.
 */
export function likelyTasks(
  tasks: ShellTask[],
  work: { title: string; projectId: string | null; not: string | null },
  query: string,
  names: FindContext,
  limit = 8,
): ShellTask[] {
  const pool = tasks.filter(
    (t) => t.id !== work.not && t.shared?.edit !== false,
  );
  const inProject = (t: ShellTask) =>
    work.projectId !== null && t.projectId === work.projectId;
  const projectFirst = (found: ShellTask[]) =>
    [...found.filter(inProject), ...found.filter((t) => !inProject(t))].slice(
      0,
      limit,
    );

  if (query.trim()) {
    const byId = new Map(pool.map((t) => [t.id, t]));
    const items = pool.map((t) => ({
      kind: "task" as const,
      id: t.id,
      title: t.title,
      tagIds: t.tagIds,
      projectId: t.projectId,
      done: t.status === "done",
      updatedAt: t.updatedAt,
    }));
    const hits = quickFind(items, query, names, {
      includeDone: true,
      snippetsPerKind: 0,
    });
    return projectFirst(hits.flatMap((h) => byId.get(h.item.id) ?? []));
  }

  // A word many tasks use ("with", "para", "review") says nothing about which one it is.
  const uses = new Map<string, number>();
  for (const t of pool) {
    for (const w of wordsOf(t.title)) uses.set(w, (uses.get(w) ?? 0) + 1);
  }
  const common = Math.max(3, pool.length / 20);
  const words = new Set(
    [...wordsOf(work.title)].filter((w) => (uses.get(w) ?? 0) <= common),
  );
  const shared = (t: ShellTask) =>
    [...wordsOf(t.title)].filter((w) => words.has(w)).length;
  const scored = pool
    .map((task) => ({ task, score: shared(task) }))
    .filter(
      ({ task, score }) =>
        score > 0 || (task.status !== "done" && inProject(task)),
    )
    .sort(
      (a, b) =>
        b.score - a.score ||
        (b.task.updatedAt ?? "").localeCompare(a.task.updatedAt ?? ""),
    );
  return projectFirst(scored.map((s) => s.task));
}
