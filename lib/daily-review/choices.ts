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
  /** The picture on its button. */
  look: "done" | "open" | "swap" | "link" | "out" | "today" | "day" | "keep";
  /** The answer it gives, or what has to be asked before it is one. */
  gives: Answer | "date" | "link" | "wrong";
  /** It is the answer now. */
  on: boolean;
  /** The work looks like this one. Marked, never picked by itself. */
  likely: boolean;
  /** Why it can't be picked. */
  off: string | null;
};

export const questionOf = ({ kind }: Pick<ViewRow, "kind">): string =>
  ({
    match: "Is this task finished?",
    new: "Add this to your tasks?",
    due: "Is this task finished?",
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
    look: Choice["look"],
    name: string,
    line: string,
    over: Partial<Choice> = {},
  ): Choice => ({
    name,
    look,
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
        choice("done", "done", "Yes, finished", "Ticks the task.", {
          likely: looks("done"),
          off: status,
        }),
        choice("still_open", "open", "Not yet", "Keeps it on your list.", {
          likely: looks("open"),
        }),
        choice("wrong", "swap", "Wrong task", "The work was something else.", {
          gives: "wrong",
        }),
      ];
    case "new":
      return [
        choice(
          "add_done",
          "done",
          "Add it, done",
          "Goes in as finished work.",
          {
            likely: looks("done"),
            off: edit,
          },
        ),
        choice(
          "add_open",
          "open",
          "Add it, still to do",
          "There is more to do.",
          {
            likely: looks("open"),
            off: edit,
          },
        ),
        ...(isOwn(row)
          ? [choice("skip", "out", "Remove it", "Takes it out of the review.")]
          : [
              choice("add_open", "link", "One of my tasks", "Pick which one.", {
                gives: "link",
                on: false,
              }),
              choice("skip", "out", "Leave it out", "No task is made."),
            ]),
      ];
    case "due": {
      const isMoved = row.pick === "move" && row.to !== null;
      const toToday = isMoved && dayCalled(row.to!, today) === "today";
      return [
        choice("done", "done", "Yes, finished", "Ticks the task.", {
          off: status,
        }),
        choice("move", "today", "Move to today", "Goes on today’s plan.", {
          gives: pressDay(row, "today"),
          on: toToday,
          off: edit,
        }),
        choice(
          "move",
          "day",
          "Another day",
          isMoved && !toToday
            ? `${dayCalled(row.to!, today)}.`
            : "Opens the calendar.",
          { gives: "date", on: isMoved && !toToday, off: edit },
        ),
        choice("leave", "keep", "Leave it", "Stays as it is."),
      ];
    }
  }
}

/**
 * The answer has more to it than one press: open work can go on a day, and a
 * task that was due and got finished can have a checklist to go through.
 */
export const asksMore = (row: ViewRow, { pick }: Answer): boolean =>
  pick === "still_open" ||
  pick === "add_open" ||
  (row.kind === "due" && pick === "done" && row.left.length > 0);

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
