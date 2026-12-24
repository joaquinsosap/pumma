// Lines of the review nobody has to answer: work that is on its tasks already,
// and errands too small for a question each. Pure. They stay on the page, so
// nothing somebody did is missing from it.
import type { ReviewRow } from "@/lib/schemas/daily-review";

const untouched = (row: ReviewRow) =>
  row.kind === "new" &&
  row.pick === null &&
  !row.edited &&
  (row.state === "open" || row.state === "failed");

/**
 * Work that asks nothing. Once every task it was on is deleted it has no place
 * any more, so it is asked about like any other.
 */
export const isKnown = (
  row: ReviewRow,
  tasks: ReadonlyMap<string, unknown>,
): boolean =>
  !row.asks &&
  untouched(row) &&
  (row.cards.length === 0 || row.cards.some((id) => tasks.has(id)));

/** The small ones that go into one task with a line added by hand, whether it was applied or not. */
const gathered = (rows: ReviewRow[]) => new Set(rows.flatMap((r) => r.gathers));

/** Errands that still wait at the end of the page. */
export const smallIn = (rows: ReviewRow[]): ReviewRow[] => {
  const taken = gathered(rows);
  return rows.filter((r) => r.small && untouched(r) && !taken.has(r.id));
};

/** Rows that ask for an answer, of those that may. */
export const asking = (
  rows: ReviewRow[],
  tasks: ReadonlyMap<string, unknown>,
): ReviewRow[] => {
  const taken = gathered(rows);
  return rows.filter(
    (r) => !isKnown(r, tasks) && !(r.small && untouched(r)) && !taken.has(r.id),
  );
};

/** One line for all of these. Its project is theirs when they share one. */
export const togetherOf = (small: ReviewRow[]) => ({
  gathers: small.map((r) => r.id),
  projectId: small.every((r) => r.projectId === small[0].projectId)
    ? small[0].projectId
    : null,
});
