// What a shared thing is called and what it answers, as pure rules.

import { parseOmni, noteTitleFromBody } from "@/lib/parse";
import type { Tag } from "@/lib/schemas";
import { kindOf, type FoundLink } from "@/lib/share/link";
import { dayOfStamp, formatTimeHMInTz } from "@/lib/timezone";
import { tagName } from "@/lib/validation";

/** The tag everything shared wears, and the one that makes it an idea. */
export const SHARED_TAG = "shared";
export const IDEA_TAG = "idea";
/** The notes folder an idea lands in. */
export const IDEA_FOLDER = "Ideas";

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

/** "Dec 26", from any day or stamp that starts with its date. */
export function monthDay(day: string): string {
  const [, month, date] = /^\d{4}-(\d{2})-(\d{2})/.exec(day) ?? [];
  return month ? `${MONTHS[Number(month) - 1]} ${Number(date)}` : day;
}

const WEEKDAYS =
  "Sunday Monday Tuesday Wednesday Thursday Friday Saturday".split(" ");

/** "today", "yesterday", "Tuesday", then "Dec 12": how somebody says which day it was. */
export function sinceDay(day: string, today: string): string {
  const at = Date.parse(day.slice(0, 10));
  const days = Math.round((Date.parse(today) - at) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  return days < 7 ? WEEKDAYS[new Date(at).getUTCDay()] : monthDay(day);
}

/** "Dec 26, 23:10, from iPhone", on the person's own clock. */
export function sharedWhen(
  at: string,
  from: string | null | undefined,
  timeZone: string,
): string {
  const day = monthDay(dayOfStamp(at, timeZone) ?? at);
  const hour = at.includes("T") ? `, ${formatTimeHMInTz(new Date(at), timeZone)}` : "";
  return `${day}${hour}${from ? `, from ${from}` : ""}`;
}

const nameOf = (url: string | null) => (url ? kindOf(url) : "Something shared");

/** The day and the hour something was shared, on the person's own clock. */
export type SharedAt = { day: string; time: string };

/**
 * What it is called when neither the app nor the person said: "Instagram reel,
 * Dec 26, 23:10". Several shared in one minute get a number, or a row of them
 * reads as one thing.
 */
export function autoTitle(
  url: string | null,
  { day, time }: SharedAt,
  taken: ReadonlySet<string> = new Set(),
): string {
  const title = `${nameOf(url)}, ${monthDay(day)}, ${time}`;
  let next = title;
  for (let n = 2; taken.has(next); n++) next = `${title} (${n})`;
  return next;
}

/** What PUMMA called some of them at first. A better name still replaces it. */
const OLD_NAMES: Record<string, string> = { "From Instagram": "Instagram page" };

/** Whether it still has that name, so a better one replaces nobody's words. */
export function isAutoTitle(title: string, url: string | null): boolean {
  const name = nameOf(url);
  return [name, OLD_NAMES[name]].some(
    (start) =>
      start !== undefined &&
      title.startsWith(`${start}, `) &&
      /^[A-Z][a-z]{2} \d{1,2}(?:, \d\d:\d\d(?: \(\d+\))?)?$/.test(
        title.slice(start.length + 2),
      ),
  );
}

/** A name made of a text's first words, and the text again when they are not all of it. */
export function namedAfter(text: string): { title: string; rest: string } {
  const title = noteTitleFromBody(text, 12);
  return { title, rest: title === text ? "" : text };
}

/** How a share is stored: the app's own words name it, and the link is a field of its own. */
export function sharedContent(
  found: FoundLink,
  at: SharedAt,
  taken?: ReadonlySet<string>,
): { title: string; description: string } {
  if (!found.text) return { title: autoTitle(found.url, at, taken), description: "" };
  const { title, rest } = namedAfter(found.text);
  return { title, description: rest };
}

export type OwnWords = {
  /** The words without their tags. */
  text: string;
  tagIds: string[];
  newTagNames: string[];
  /** #idea was typed. */
  idea: boolean;
};

/**
 * What somebody typed about a thing they shared. Its #tags count and nothing
 * else does: a day or a priority in it is part of the sentence.
 */
export function ownWords(raw: string, tags: Tag[]): OwnWords {
  const typed = raw.replace(/\s+/g, " ").trim();
  if (!typed) return { text: "", tagIds: [], newTagNames: [], idea: false };
  const heard = parseOmni(typed, tags, undefined, { forNote: true });
  const names = heard.newTagNames.filter(
    (name) => tagName.safeParse(name).success,
  );
  const ideaId = tags.find((t) => t.name.toLowerCase() === IDEA_TAG)?.id;
  // A line of tags alone comes back whole, because a title is never empty.
  const text = heard.title === typed && /^(?:#\S+ ?)+$/.test(typed) ? "" : heard.title;
  return {
    text,
    tagIds: heard.tagIds.filter((id) => id !== ideaId),
    newTagNames: names.filter((name) => name !== IDEA_TAG),
    idea: names.includes(IDEA_TAG) || heard.tagIds.includes(ideaId ?? ""),
  };
}

/** Their words on top of what is there. The same words twice are written once. */
export function withWords(description: string, words: string): string {
  if (!words || description.includes(words)) return description;
  return description ? `${words}\n\n${description}` : words;
}

/** A line short enough for a phone's banner. */
export const shortly = (text: string, max = 80): string =>
  text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;

export type Verdict = "taken" | "not taken" | "noted";

const VERDICTS: Record<Verdict, string> = {
  taken: "Taken",
  "not taken": "Not taken",
  noted: "Kept",
};

/** What a night run writes under somebody's words: the day, what it is, and what became of it. */
export function findingText(
  { what, verdict, reason }: { what: string; verdict: Verdict; reason: string },
  day: string,
): string {
  return `Checked ${monthDay(day)}. ${what.trim()}\n${VERDICTS[verdict]}: ${reason.trim()}`;
}

/** The finding under what is there. The same one twice, as after a lost answer, is written once. */
export function withFinding(description: string, finding: string): string {
  if (description.includes(finding)) return description;
  return description ? `${description}\n\n${finding}` : finding;
}

/** What became of it the last time it was checked, read off its text. Null when nobody checked it, or that line is gone. */
export function lastFinding(description: string): string | null {
  const said = [...description.matchAll(/^(Taken|Not taken|Kept): (.+)$/gm)].at(-1);
  if (!said) return null;
  const [, verdict, reason] = said;
  return shortly(`${verdict}: ${reason}`, 160);
}
