// The review in words: what each answer will do, and what it did. Pure, so the
// preview a person says yes to is under test.
import { shiftDay } from "@/lib/daily-review/day";
import type { Receipt, ReviewView, ViewRow } from "@/lib/daily-review/view";

const say = (date: string, how: Intl.DateTimeFormatOptions) =>
  new Date(date.slice(0, 10) + "T12:00Z").toLocaleDateString("en-US", {
    ...how,
    timeZone: "UTC",
  });
/** "Dec 21" */
export const shortDay = (date: string) =>
  say(date, { month: "short", day: "numeric" });
/** "Monday, Dec 21" */
export const longDay = (date: string) =>
  say(date, { weekday: "long", month: "short", day: "numeric" });
/** "Thu, Dec 24" */
const weekdayAnd = (date: string) =>
  say(date, { weekday: "short", month: "short", day: "numeric" });

export const reviewTitle = (date: string, today: string) =>
  date === shiftDay(today, -1)
    ? "Yesterday’s review"
    : `Review of ${say(date, { weekday: "long" })}`;

/** "Build", "Build and Test", "Build, Test and Ship" */
export const listed = (words: string[]) =>
  words.length < 2
    ? (words[0] ?? "")
    : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;

/** The day a task goes to, as a button and the preview call it. */
export const dayCalled = (to: string, today: string) =>
  to === "today" || to === today ? "today" : weekdayAnd(to);

/** What applying a row does, in one line. */
export function willDo(row: ViewRow, date: string, today: string): string {
  const { pick, to, due } = row;
  const time = due?.split("T")[1]?.slice(0, 5);
  const moves = () => {
    if (!to) return "Stays open";
    const day = dayCalled(to, today) + (time ? ` at ${time}` : "");
    return due ? `Moves from ${shortDay(due)} to ${day}` : `Goes to ${day}`;
  };
  const checked = row.left
    .filter((s) => row.ticks.includes(s.id))
    .map((s) => `“${s.title}”`);
  const checks = checked.length ? `, checks off ${listed(checked)}` : "";
  switch (pick) {
    case "done":
      return `Done on ${shortDay(date)}${checks}`;
    case "still_open":
      return moves() + checks;
    case "move":
      return moves();
    case "add_done":
      return `New task, done on ${shortDay(date)}`;
    case "add_open":
      return to ? `New task for ${dayCalled(to, today)}` : "New task, no date";
    case "wrong":
      return "Not this task, nothing changes";
    case "skip":
      return "Left out";
    default:
      return "Stays as it is";
  }
}

/** What somebody should know before saying yes to a row that changes something. */
export function alsoKnow(row: ViewRow): string[] {
  const said: string[] = [];
  if (row.pick === "done") {
    const rest = row.left.filter((s) => !row.ticks.includes(s.id)).length;
    if (rest) {
      said.push(
        `${rest} checklist ${rest === 1 ? "item stays" : "items stay"} unticked.`,
      );
    }
    if (row.ticket) {
      said.push(
        `${row.ticket} stays as it is in Jira. Send it from the task if it should move.`,
      );
    }
  }
  if (row.gathers.length) {
    said.push(`Its checklist: ${row.gathers.join(", ")}.`);
  }
  if (row.others) said.push(`${row.others} can see this.`);
  return said;
}

/** What a saved row did, for the receipt. */
export function didWhat(r: Receipt): string {
  switch (r.result) {
    case "added":
      if (r.pick === "add_done") return "Added as done";
      return r.dueAfter ? `Added for ${shortDay(r.dueAfter)}` : "Added";
    case "done":
      return "Done";
    case "already":
      return "Was done already";
    case "moved":
      return r.dueBefore
        ? `Moved from ${shortDay(r.dueBefore)} to ${shortDay(r.dueAfter ?? r.dueBefore)}`
        : `Goes to ${shortDay(r.dueAfter!)}`;
    case "ticked":
      return "Checklist updated";
    default:
      return "Left as it was";
  }
}

/** The answer to Apply. `well` is false when something still needs a look. */
export function applied({
  saved,
  failed,
  passed,
}: {
  saved: number;
  failed: number;
  passed: number;
}): { text: string; well: boolean } {
  if (!failed && !passed) {
    return { text: "Saved. Today’s plan is up to date.", well: true };
  }
  const said = [`Saved ${saved}.`];
  if (failed) {
    said.push(
      `${failed} could not be saved and ${failed === 1 ? "is" : "are"} still in the review.`,
    );
  }
  if (passed) {
    said.push(
      `${passed} changed since you opened this. Look at ${passed === 1 ? "it" : "them"} again.`,
    );
  }
  return { text: said.join(" "), well: false };
}

/** Said with a plan nobody wrote down that morning. */
export const PIECED =
  "Pieced together from the dates on your tasks, so something may be missing.";

/** How the day went against its plan. Null when it had none. */
export function planSaid(plan: ReviewView["plan"]): string | null {
  const { planned, later } = plan;
  if (!planned && !later) return null;
  const set = [
    planned ? `${planned} planned` : "Nothing planned",
    ...(later ? [`${later} added during the day`] : []),
  ].join(", ");
  const parts = (
    [
      [plan.done, "done"],
      [plan.moved, "moved"],
      [plan.gone, "deleted"],
      [plan.open, "still open"],
    ] as const
  )
    .filter(([n]) => n > 0)
    .map(([n, what]) => `${n} ${what}`);
  const line = `${set}: ${parts.join(", ")}.`;
  return plan.whole ? line : `${line} ${PIECED}`;
}

/** The same in a table: how much of it got done, what it held, and what became of the rest. Null when the day had no plan. */
export function planTable(plan: ReviewView["plan"]): {
  value: string;
  held: string;
  rows: { name: string; count: number }[];
} | null {
  const { planned, later, done } = plan;
  if (!planned && !later) return null;
  const rows = [
    { name: "Planned", count: planned },
    { name: "Added during the day", count: later },
    { name: "Done", count: done },
    ...[
      { name: "Moved", count: plan.moved },
      { name: "Deleted", count: plan.gone },
      { name: "Still open", count: plan.open },
    ].filter((r) => r.count > 0),
  ];
  return {
    value: `${done} of ${planned + later}`,
    held: `${planned || "Nothing"} planned · ${later} added`,
    rows,
  };
}

const inPart = { partial: "in part", none: "missing", full: "" };

/** What the work notes leave out. Null when they cover the day. */
export function gapsSaid(coverage: ReviewView["coverage"]): string | null {
  const gaps = coverage.filter((c) => c.state !== "full");
  if (!gaps.length) return null;
  const parts = gaps.map((c) => `${c.source} ${inPart[c.state]}`);
  return `The work notes don’t cover the whole day: ${parts.join(", ")}.`;
}

/** The task that holds a day's errands. */
export const smallTitle = (date: string) => `Small things, ${shortDay(date)}`;

/** Work that has no name yet, so nothing goes missing without a word. */
export function looseSaid(loose: ReviewView["loose"]): string | null {
  const total = loose.reduce((n, l) => n + l.count, 0);
  if (!total) return null;
  const place = (project: string | null) =>
    project ? `in ${project}` : "with no project";
  const bits = `${total} more ${total === 1 ? "bit" : "bits"} of activity`;
  const said =
    loose.length === 1
      ? `${bits} ${place(loose[0].project)} could not be named`
      : `${bits} could not be named: ${loose
          .map((l) => `${l.count} ${place(l.project)}`)
          .join(", ")}`;
  return `${said}. If something is missing, add it below.`;
}
