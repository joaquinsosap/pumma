// How a helper's suggestions land on a day that may already hold answers.
// Pure. A draft can come twice, late or changed, and never changes a task. What
// was applied, turned down or typed here stands. An answer not applied yet is
// asked again when the suggestion under it changed.
import { createHash } from "node:crypto";
import { withoutAnswer } from "@/lib/daily-review/answer";
import { reviewRowSchema, type ReviewRow } from "@/lib/schemas/daily-review";

/** What a helper can say around a suggestion. New words for the same work, not a new question. */
export const AROUND = [
  "said",
  "cards",
  "asks",
  "maybeTaskId",
  "small",
] as const;

export type Suggestion = Pick<
  ReviewRow,
  "taskId" | "title" | "why" | "projectId" | "tagIds" | "likely" | "likelyTicks"
> &
  Partial<Pick<ReviewRow, (typeof AROUND)[number]>> & {
    /** The helper's own id for this piece of work, the same on every retry. */
    key: string;
  };

/** - added: a new row. updated: it replaced one nobody had touched, or asks again about one somebody had.
 *  - unchanged: it was here already. kept: what is here stands, and the suggestion was put aside. */
export type Landed = "added" | "updated" | "unchanged" | "kept";

/** Rows one day takes from a helper. A day's work, not a log of it. */
export const MAX_SUGGESTIONS = 80;

/** Paths, addresses, mails and long ids or keys. A summary has none of them, a pasted log does. */
const NOT_A_SUMMARY = [
  /[a-z][a-z0-9+.-]*:\/\//i,
  /(^|[\s"'`(])(~|\.{1,2})?\/[\w.-]+\/[\w.-]+/,
  /\b[a-z]:\\/i,
  /\S@\S+\.\S/,
  /(?=[\w+/=-]*\d)(?=[\w+/=-]*[a-z])[\w+/=-]{28,}/i,
];
/** Whether a line carries something that belongs on the helper's own machine. */
export const saysTooMuch = (line: string) =>
  NOT_A_SUMMARY.some((shape) => shape.test(line));

const PREFIX = "w:";
export const rowIdOf = (key: string) => PREFIX + key;
/** The helper's id for a row it sent, null for a row that is not its own. */
export const keyOf = (row: Pick<ReviewRow, "id">): string | null =>
  row.id.startsWith(PREFIX) ? row.id.slice(PREFIX.length) : null;

/** What the suggestion asks for, as one short string. Its explanation is left out: other words for the same thing are not a new question. */
export function markOf(s: Suggestion): string {
  const asks = [
    s.taskId,
    s.title,
    s.projectId,
    [...s.tagIds].sort(),
    s.likely,
    [...s.likelyTicks].sort(),
  ];
  return createHash("sha256")
    .update(JSON.stringify(asks))
    .digest("hex")
    .slice(0, 16);
}

/** Left out by an older helper, each is what a row begins with. */
const around = (s: Suggestion) => ({
  why: s.why,
  said: s.said ?? "",
  cards: s.cards ?? [],
  asks: s.asks ?? true,
  maybeTaskId: s.maybeTaskId ?? null,
  small: s.small ?? false,
});
const sameAround = (row: ReviewRow, s: Suggestion) =>
  Object.entries(around(s)).every(
    ([key, value]) =>
      JSON.stringify(row[key as keyof ReviewRow]) === JSON.stringify(value),
  );

const fields = (s: Suggestion) => ({
  ...around(s),
  kind: s.taskId ? ("match" as const) : ("new" as const),
  taskId: s.taskId,
  title: s.title,
  projectId: s.projectId,
  tagIds: s.tagIds,
  likely: s.likely,
  likelyTicks: s.likelyTicks,
});

/** One suggestion onto the day's rows. */
export function land(
  rows: ReviewRow[],
  s: Suggestion,
  stamp: string,
): { rows: ReviewRow[]; landed: Landed } {
  const id = rowIdOf(s.key);
  const mark = markOf(s);
  const here = rows.find((r) => r.id === id);

  if (!here) {
    // One question per task: a second piece of work on it says nothing new.
    const asked = rows.some((r) => r.kind === "match" && r.taskId === s.taskId);
    if (s.taskId && asked) return { rows, landed: "kept" };
    const row = reviewRowSchema.parse({ ...fields(s), id, mark, stamp });
    return { rows: [...rows, row], landed: "added" };
  }

  const put = (next: ReviewRow, landed: Landed) => ({
    rows: rows.map((r) => (r === here ? next : r)),
    landed,
  });
  if (here.state === "saved" || here.state === "saving") {
    return { rows, landed: "kept" };
  }
  if (here.mark === mark) {
    return sameAround(here, s)
      ? { rows, landed: "unchanged" }
      : put({ ...here, ...around(s) }, "unchanged");
  }
  // Said no to once: it is not asked again.
  if (here.pick === "skip" || here.pick === "wrong") {
    return put({ ...here, mark }, "kept");
  }
  if (here.edited) {
    // The person's own words and picks stay. What they said about it is asked again.
    return put(
      {
        ...withoutAnswer(here),
        ...around(s),
        likely: s.likely,
        mark,
        stamp,
        changed: true,
      },
      "updated",
    );
  }
  return put(
    {
      ...withoutAnswer(here),
      ...fields(s),
      mark,
      stamp,
      changed: here.pick !== null || here.changed,
    },
    "updated",
  );
}
