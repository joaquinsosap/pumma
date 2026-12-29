// Where a line of the review comes from, in few words: the day, the hour and
// the chat. The helper says it as sentences, and some of them only repeat what
// the card shows already. Pure.
import { dayCalled } from "@/lib/daily-review/said";
import { sinceDay } from "@/lib/share/words";

const WORKED =
  /^Worked on (?:at (\d\d:\d\d)|\d+ times between (\d\d:\d\d) and (\d\d:\d\d))(?:, in "([^"]*)")?\.\s*/;

/** Said by the card itself: the checklist is on it, and so are the tasks. */
const SHOWN = [
  "Something was still left to do.",
  "Nothing says whether it was finished.",
  "Part of its checklist looks finished.",
];
const COUNTED = /\bIt (?:closed|changed|tried|made) \d+[^.]*\.\s*/;

export type Told = {
  /** "20:58", or "09:10 to 11:40". */
  time: string | null;
  chat: string | null;
  /** What is left to say, like "Its checks passed." */
  proof: string;
};

export function toldBy(why: string): Told {
  const [head = "", at, from, till, chat = null] = WORKED.exec(why) ?? [];
  const proof = SHOWN.reduce(
    (text, line) => text.replace(line, ""),
    why.slice(head.length).replace(COUNTED, ""),
  );
  return {
    time: at ?? (from ? (from === till ? from : `${from} to ${till}`) : null),
    chat,
    proof: proof.replace(/\s+/g, " ").trim(),
  };
}

/** "Today", "Yesterday", then "Mon, Dec 21". */
export function dayNamed(date: string, today: string): string {
  const since = sinceDay(date, today);
  if (since === "today") return "Today";
  return since === "yesterday" ? "Yesterday" : dayCalled(date, today);
}

/** "Due yesterday, 14:00", "Due Mon, Dec 21" */
export function dueSaid(word: string, due: string, today: string): string {
  const day = dayNamed(due.slice(0, 10), today);
  const said = /^(?:Today|Yesterday)$/.test(day) ? day.toLowerCase() : day;
  const hour = due.includes("T") ? `, ${due.slice(11, 16)}` : "";
  return `${word} ${said}${hour}`;
}
