// How a line of the review can be answered: the question, the answers it can
// have, and what each of them does. Pure: the page draws these and a press goes
// through them, so what a button says and what it gives can't drift apart.
import type { Answer } from "@/lib/daily-review/answer";
import { dayCalled } from "@/lib/daily-review/said";
import { isOwn, press, pressDay } from "@/lib/daily-review/screen";
import type { ViewRow } from "@/lib/daily-review/view";
import type { ReviewPick } from "@/lib/schemas/daily-review";

export type Choice = {
  name: string;
  /** What it does. */
  line: string;
  /** The answer it gives, or what has to be asked before it is one. */
  gives: Answer | "date" | "link";
  /** It is the answer now. */
  on: boolean;
  /** The work looks like this one. Marked, never picked by itself. */
  likely: boolean;
  /** Why it can't be picked. */
  off: string | null;
};

export const questionOf = ({ kind }: Pick<ViewRow, "kind">): string =>
  ({
    match: "Is it finished?",
    new: "Keep it as a task?",
    due: "Did you finish it?",
  })[kind];

/** Why nothing about this one can be changed right now. */
export const busyWith = (row: Pick<ViewRow, "state">): string | null =>
  row.state === "saving" ? "This one is being saved." : null;

export function choicesOf(row: ViewRow, today: string): Choice[] {
  const busy = busyWith(row);
  const status = busy ?? row.lock;
  const edit = busy ?? row.held;
  const choice = (
    pick: ReviewPick,
    name: string,
    line: string,
    over: Partial<Choice> = {},
  ): Choice => ({
    name,
    line,
    gives: press(row, pick),
    on: row.pick === pick,
    likely: false,
    off: busy,
    ...over,
  });
  const looks = (as: ViewRow["likely"]) =>
    row.pick === null && row.likely === as;

  switch (row.kind) {
    case "match":
      return [
        choice("done", "Done", "Ticks the task.", {
          likely: looks("done"),
          off: status,
        }),
        choice("still_open", "Still open", "Keeps it on your list.", {
          likely: looks("open"),
        }),
        choice("wrong", "Not this task", "Pick the right one.", {
          gives: "link",
        }),
      ];
    case "new":
      return [
        choice("add_done", "Yes, done", "Goes in as finished work.", {
          likely: looks("done"),
          off: edit,
        }),
        choice("add_open", "Yes, still open", "There is more to do.", {
          likely: looks("open"),
          off: edit,
        }),
        isOwn(row)
          ? choice("skip", "Remove it", "Takes it out of the review.")
          : choice("skip", "Skip it", "Leaves it out."),
      ];
    case "due": {
      const isMoved = row.pick === "move" && row.to !== null;
      const toToday = isMoved && dayCalled(row.to!, today) === "today";
      return [
        choice("done", "I did it", "Ticks the task.", { off: status }),
        choice("move", "Move to today", "Goes on today’s plan.", {
          gives: pressDay(row, "today"),
          on: toToday,
          off: edit,
        }),
        choice(
          "move",
          "Another day",
          isMoved && !toToday
            ? `${dayCalled(row.to!, today)}.`
            : "Opens the calendar.",
          { gives: "date", on: isMoved && !toToday, off: edit },
        ),
        choice("leave", "Leave it", "Stays as it is."),
      ];
    }
  }
}

/** The answer has more to it than one press: a task that was finished can have a checklist to go through. */
export const asksMore = (row: ViewRow, { pick }: Answer): boolean =>
  row.kind === "due" && pick === "done" && row.left.length > 0;

/**
 * The rows whose work already says how they stand, each with that answer. Not
 * the ones that want a look first: work that may be a task somebody has or
 * that has no project yet, what came in again after its answer, and what could
 * not be saved.
 */
export const clearAnswers = (
  rows: ViewRow[],
  today: string,
): { row: ViewRow; answer: Answer }[] =>
  rows.flatMap((row) => {
    if (row.maybe || row.unplaced || row.changed || row.problem) return [];
    const likely = choicesOf(row, today).find((c) => c.likely && !c.off);
    return likely && typeof likely.gives !== "string"
      ? [{ row, answer: likely.gives }]
      : [];
  });
