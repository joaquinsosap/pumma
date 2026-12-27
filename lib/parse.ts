import * as chrono from "chrono-node";
import type { Tag } from "@/lib/schemas";
import type { OmniType } from "@/lib/types";
import {
  RESERVED_PRIORITY,
  RESERVED_TYPE,
  RESERVED_MODE,
} from "@/lib/omni-reserved";
import { iso, defaultNoteTitle, fakeLocalFromTz } from "@/lib/date";
import {
  isDateToken,
  resolveDateToken,
  type DateOrder,
} from "@/lib/date-tokens";
import { inOrder, shiftDays } from "@/lib/task-dates";
import { getDefaultTimezone } from "@/lib/timezone";
import { paint } from "@/lib/themes";
import { linkSpans } from "@/lib/share/link";

/** Preview color for #tags that do not exist yet (created on save). */
export const NEW_TAG_PREVIEW_COLOR = "oklch(0.58 0.06 265)";

/**
 * What a "#" can be followed by.
 *
 * Widened past [\w-] for numeric dates — "#25/12" has to be one token, not a
 * tag called "25" next to some punctuation. Tag names can't contain / . so
 * nothing that was a tag before parses differently now.
 */
export const OMNI_TOKEN_RE = /#([a-z0-9][\w./-]*)/gi;
/** The same thing, anchored to the end, for "what am I typing right now". */
export const OMNI_TOKEN_END_RE = /#([a-z0-9][\w./-]*)$/i;

/** The text with every link blanked out, letter for letter: nothing in an address is a tag, a day or a colon, and every place in it stays the same. */
function withoutLinks(text: string): string {
  let out = text;
  for (const [start, end] of linkSpans(text)) {
    out = out.slice(0, start) + "_".repeat(end - start) + out.slice(end);
  }
  return out;
}

export type ParseResult = {
  title: string;
  tagIds: string[];
  pills: { name: string; color: string; isNew?: boolean }[];
  pendingTag: { name: string; color: string; isNew: boolean } | null;
  newTagNames: string[];
  due: string | null;
  /** The days it is worked on: "from monday to friday", "start monday", "until friday". */
  start: string | null;
  end: string | null;
  dateLabel: string | null;
  priority: "low" | "med" | "high";
  hasPriorityToken: boolean;
  /** Everything after "title: ", the way note capture splits title from body. */
  description: string;
  /** "#note" / "#goal" — the capture bar switches type when this is set. */
  typeToken: OmniType | null;
  /** "#plan" / "#ask" — switches the bar out of capture mode. */
  modeToken: "plan" | "ask" | null;
  /** Raw-text spans the title lost: the # tokens, the !priority and the date chrono heard. */
  lifted: [number, number][];
};

export type NoteParseResult = {
  title: string;
  body: string;
  tagIds: string[];
  newTagNames: string[];
};

type ParseOptions = {
  /** Skip date/priority parsing — for note capture */
  forNote?: boolean;
  /** How "#7/8" is read. From settings; day-first unless told otherwise. */
  dateOrder?: DateOrder;
};

export function parseOmni(
  text: string,
  tags: Tag[],
  referenceDate?: Date,
  options?: ParseOptions,
  timeZone?: string,
): ParseResult {
  const tz = timeZone ?? getDefaultTimezone();
  const ref = referenceDate ?? fakeLocalFromTz(new Date(), tz);
  const pad = (n: number) => String(n).padStart(2, "0");
  const dateOrder = options?.dateOrder ?? "dmy";
  let title = text;
  const plain = withoutLinks(text);
  const tagIds: string[] = [];
  const pills: ParseResult["pills"] = [];

  // "#high", "#note", "#ask", "#today" steer the capture bar rather than
  // labelling anything, so they're pulled out before tags are collected and
  // never reach tagIds. They can't exist as tag names either — see
  // isReservedTagName.
  let typeToken: OmniType | null = null;
  let modeToken: "plan" | "ask" | null = null;
  let priorityToken: "low" | "med" | "high" | null = null;
  let dateToken: string | null = null;
  const placed: Placed = { start: null, end: null, due: null };

  const tagMatches = [...plain.matchAll(new RegExp(OMNI_TOKEN_RE.source, "gi"))];
  const labels: string[] = [];
  // Where the days that already have their place stand, so none is read again as the due date.
  const spoken: [number, number][] = [];
  const lifted: [number, number][] = tagMatches.map((m) => [
    m.index ?? 0,
    (m.index ?? 0) + m[0].length,
  ]);
  for (const m of tagMatches) {
    const name = m[1].toLowerCase();

    if (!options?.forNote) {
      if (RESERVED_TYPE[name]) {
        typeToken = RESERVED_TYPE[name];
        continue;
      }
      if (RESERVED_MODE[name]) {
        modeToken = RESERVED_MODE[name];
        continue;
      }
      if (RESERVED_PRIORITY[name]) {
        priorityToken = RESERVED_PRIORITY[name];
        continue;
      }
      // Any "#" that resolves to a date is a date, not a tag — words like
      // "#friday" and shapes like "#25/12" alike.
      const day = resolveDateToken(name, ref, dateOrder);
      if (day) {
        const at = m.index ?? 0;
        const role = roleBefore(plain, at, placed);
        if (role) lifted.push([role.index, at]);
        if (role && role.is !== "due" && !placed[role.is]) {
          const end = at + m[0].length;
          const time = timeAfter(plain, end, ref, dateOrder, day.date);
          if (time) lifted.push([end, time.index + time.text.length]);
          placed[role.is] = {
            value: time ? stamp(time.date, true) : day.date,
            weekday: WEEKDAY.test(name),
          };
          spoken.push([at, time ? time.index + time.text.length : end]);
          labels.push(
            sayRole(role.is, day.label + (time ? ` ${time.text.trim()}` : "")),
          );
        } else dateToken = name;
        continue;
      }
    }

    const existing = tags.find((t) => t.name === name);
    if (existing) {
      if (!tagIds.includes(existing.id)) {
        tagIds.push(existing.id);
        pills.push({ name: existing.name, color: existing.color });
      }
    } else {
      pills.push({ name, color: NEW_TAG_PREVIEW_COLOR, isNew: true });
    }
  }
  let priority: "low" | "med" | "high" = priorityToken ?? "med";
  // TODO: the "!high" form predates "#high" and is kept only so existing
  // muscle memory keeps working. Drop it once "#" is the only prefix.
  if (!options?.forNote) {
    const pm = plain.match(/!(high|med|low|h|m|l)\b/i);
    if (pm) {
      lifted.push([pm.index ?? 0, (pm.index ?? 0) + pm[0].length]);
      const x = pm[1].toLowerCase();
      priority = x[0] === "h" ? "high" : x[0] === "l" ? "low" : "med";
    }
  }

  let due: string | null = null;
  let dateLabel: string | null = null;
  // Days with a word that says what they are, before the first plain one is taken as the due date.
  if (!options?.forNote) {
    for (const day of placedDays(plain, ref, dateOrder, placed, lifted)) {
      spoken.push([day.index, day.index + day.text.length]);
      labels.push(day.label);
    }
    lifted.push(...spoken);
    if (placed.due && !dateToken) {
      due = afterStart(placed.due, placed.start);
      dateLabel = "";
    }
  }
  if (!options?.forNote && dateToken) {
    const hit = resolveDateToken(dateToken, ref, dateOrder);
    if (hit) {
      const day = afterStart(
        { value: hit.date, weekday: WEEKDAY.test(dateToken) },
        placed.start,
      );
      due = day;
      dateLabel = hit.label;
      // "#friday 5pm": the # names the day, and the clock time beside it still counts.
      const time = heardTime(plain, ref, dateOrder, day);
      if (time) {
        lifted.push([time.index, time.index + time.text.length]);
        const clock = `${pad(time.date.getHours())}:${pad(time.date.getMinutes())}`;
        due = `${day}T${clock}`;
        dateLabel = `${hit.label} · ${clock}`;
      }
    }
  }
  if (!options?.forNote && !due) {
    const heard = heardDay(plain, ref, dateOrder, spoken);
    if (heard) {
      lifted.push([heard.index, heard.index + heard.text.length]);
      const dd = heard.date;
      const datePart = `${dd.getFullYear()}-${pad(dd.getMonth() + 1)}-${pad(dd.getDate())}`;
      // A clock time typed here is kept, like one set on the task: "call mom 5pm" is due today at 17:00.
      due = heard.timed
        ? `${datePart}T${pad(dd.getHours())}:${pad(dd.getMinutes())}`
        : datePart;
      const label = heard.text.trim();
      dateLabel = label.charAt(0).toUpperCase() + label.slice(1);
      // "At 9" alone does not say which 9 it took.
      if (heard.guessed) dateLabel += ` · ${pad(dd.getHours())}:${pad(dd.getMinutes())}`;
    }
  }
  const plan = {
    start: placed.start?.value ?? null,
    end: placed.end && afterStart(placed.end, placed.start),
  };
  const { start, end } = inOrder(plan, "start");
  if (labels.length) {
    dateLabel = [...labels, ...(dateLabel ? [`Due ${dateLabel}`] : [])].join(" · ");
  }
  // Cut by position: a string replace took the first copy, so "todays plan ... today" lost the "today" in "todays".
  lifted.push(...strandedAround(text, lifted));
  title = withoutSpans(text, lifted).replace(/\s+/g, " ").trim();

  const newTagNames = pills.filter((p) => p.isNew).map((p) => p.name);

  let pendingTag: ParseResult["pendingTag"] = null;
  const pendingMatch = plain.match(OMNI_TOKEN_END_RE);
  if (pendingMatch) {
    const name = pendingMatch[1].toLowerCase();
    if (!pills.some((p) => p.name === name)) {
      const existing = tags.find((t) => t.name === name);
      pendingTag = existing
        ? { name: existing.name, color: existing.color, isNew: false }
        : { name, color: NEW_TAG_PREVIEW_COLOR, isNew: true };
    }
  }

  const hasPriorityToken =
    priorityToken !== null || /!(high|med|low|h|m|l)\b/i.test(plain);

  // "Pay rent: the landlord wants a transfer": title before the colon, the
  // rest becomes the description, same idea as note capture. Runs last, on the
  // text left over once #tags, !priority and the date have been lifted out, so
  // the tokens can sit on either side of the colon. "9:00" never splits: a
  // colon between two digits is a time.
  // Note capture does its own splitting on the cleaned title, so don't consume
  // the colon out from under it.
  let description = "";
  if (!options?.forNote) {
    const split = splitDescription(title);
    title = split.title;
    description = split.description;
  }

  return {
    // Titles only. Whitespace either side of a title is never meant — it's
    // the space you typed before the tag you then deleted. A description or a
    // note body is prose and keeps whatever shape it was given.
    title: title.trim() || text.trim(),
    tagIds,
    pills,
    pendingTag,
    newTagNames,
    due,
    start,
    end,
    dateLabel,
    priority,
    hasPriorityToken,
    description,
    typeToken,
    modeToken,
    lifted,
  };
}

type HeardDay = {
  index: number;
  text: string;
  date: Date;
  timed: boolean;
  /** An hour with am or pm left open ("at 9"), whose half of the day was picked here. */
  guessed?: boolean;
};

const CHRONO_OPTIONS = { forwardDate: true } as const;

/**
 * How long, not when: "3s", "8m", "2h", "in 2 hours", "3d", "2 weeks", "for a week".
 * A span of a day or more is a day only with a word that places it: "in 3 days", "next week", "3 days from now".
 */
function isDuration(r: chrono.ParsedResult): boolean {
  if (!r.tags().has("result/relativeDate")) return false;
  if (r.tags().has("result/relativeDateAndTime")) return true;
  return !/^(?:(?:in|within|next)\s|\+)|\s(?:later|from now|ago)$/i.test(
    r.text.trim(),
  );
}

/** A day, a weekday, a date, or a clock time ("5pm", "17:00", "noon"), which falls today or, once past, tomorrow. */
function placesDay(r: chrono.ParsedResult): boolean {
  return (
    r.start.isCertain("day") ||
    r.start.isCertain("weekday") ||
    r.start.isCertain("month") ||
    r.start.isCertain("hour")
  );
}

/** "this morning", "this afternoon", "this evening": today. A bare "morning" belongs to the title ("morning run"). */
const thisPartOfDay = (r: chrono.ParsedResult) =>
  /^this\s/i.test(r.text) && r.tags().has("parser/ENCasualTimeParser");

/**
 * The first day the text names, with every word that named it: "call mom tomorrow at 5pm" is due tomorrow at 17:00 and
 * titled "call mom". A clock time comes with it; a part of the day ("this evening", "tonight") gives the day alone.
 */
function heardDay(
  text: string,
  ref: Date,
  order: DateOrder,
  taken: [number, number][] = [],
): HeardDay | null {
  const results = chrono.parse(text, ref, CHRONO_OPTIONS);
  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    if (overlaps(r, taken)) continue;
    // Today even once that part of it is over, where chrono moves "this morning" to tomorrow.
    if (thisPartOfDay(r) && !r.start.isCertain("hour")) {
      return { index: r.index, text: r.text, date: ref, timed: false };
    }
    if (isDuration(r) || !placesDay(r)) continue;
    return heardAt(text, results, i, ref, order);
  }
  return null;
}

type Role = "start" | "end" | "due";
type Placed = Record<Role, { value: string; weekday: boolean } | null>;

const overlaps = (r: chrono.ParsedResult, spans: [number, number][]) =>
  spans.some(([from, to]) => r.index < to && r.index + r.text.length > from);

/** The words that say what the day after them is. "to" ends what a "from" began. */
const ROLE_WORDS: [Role, RegExp][] = [
  ["due", /(?:^|\s)((?:by|(?:due|deadline)(?:\s+(?:on|by|is))?)[\s:]+)$/i],
  [
    "start",
    /(?:^|\s)((?:from|start(?:s|ing)?|begin(?:s|ning)?)(?:\s+(?:on|at|from))?\s+)$/i,
  ],
  [
    "end",
    /(?:^|\s)((?:until|till|(?:and\s+)?end(?:s|ing)?)(?:\s+(?:on|at|by))?\s+)$/i,
  ],
];
const TO = /(?:^|\s)((?:to|-)\s+)$/i;

function roleBefore(
  text: string,
  at: number,
  placed: Placed,
): { is: Role; index: number } | null {
  const before = text.slice(0, at);
  for (const [is, words] of ROLE_WORDS) {
    const m = words.exec(before);
    if (m) return { is, index: at - m[1].length };
  }
  const to = placed.start && !placed.end ? TO.exec(before) : null;
  return to ? { is: "end", index: at - to[1].length } : null;
}

const WEEKDAY = /^(?:mon|tue|wed|thu|fri|sat|sun)/i;

/** A clock time right after a # date that already has its place: "start #monday 9am". */
function timeAfter(
  text: string,
  at: number,
  ref: Date,
  order: DateOrder,
  day: string,
): HeardDay | null {
  const results = chrono.parse(text, ref, CHRONO_OPTIONS);
  const i = results.findIndex(
    (r) =>
      r.index >= at &&
      r.start.isCertain("hour") &&
      !isDuration(r) &&
      /^\s+(?:at\s+)?$/i.test(text.slice(at, r.index)),
  );
  return i < 0 ? null : heardAt(text, results, i, ref, order, day);
}

const sayRole = (role: Role, day: string) => {
  const word = { start: "Starts", end: "Ends", due: "Due" }[role];
  return `${word} ${day.trim().toLowerCase()}`;
};

const stamp = (d: Date, timed: boolean) =>
  timed
    ? `${ymd(d)}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`
    : ymd(d);

/** A weekday is the first one after the start: typed on a Thursday, "start monday due friday" is the Friday of that week. */
function afterStart(
  { value, weekday }: NonNullable<Placed[Role]>,
  start: Placed["start"],
): string {
  let day = value.slice(0, 10);
  if (weekday && start) {
    while (day < start.value.slice(0, 10)) day = shiftDays(day, 7);
  }
  return day + value.slice(10);
}

/** Every day of the text that says what it is, put in its place: "start monday", "until friday", "monday to friday", "2pm to 4pm". */
function placedDays(
  text: string,
  ref: Date,
  order: DateOrder,
  placed: Placed,
  taken: [number, number][],
): { index: number; text: string; label: string }[] {
  const found: { index: number; text: string; label: string }[] = [];
  const results = chrono.parse(text, ref, CHRONO_OPTIONS);
  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    if (overlaps(r, taken) || isDuration(r) || !placesDay(r)) continue;
    const role = roleBefore(text, r.index, placed);
    const range = r.end && (!role || role.is === "start");
    if ((!role && !range) || placed[role?.is ?? "start"]) continue;
    const day = heardAt(text, results, i, ref, order);
    const weekday =
      r.start.isCertain("weekday") && !r.start.isCertain("day");
    const value = stamp(day.date, day.timed);
    placed[range ? "start" : role!.is] = { value, weekday };
    const index = role?.index ?? day.index;
    const said = text.slice(day.index, day.index + day.text.length).trim();
    let label = sayRole(role?.is ?? "start", said);
    if (range) {
      placed.end = {
        value: rangeEnd(r, day, order),
        weekday: r.end!.isCertain("weekday") && !r.end!.isCertain("day"),
      };
      label = said.charAt(0).toUpperCase() + said.slice(1);
    }
    found.push({
      index,
      text: text.slice(index, day.index + day.text.length),
      label,
    });
  }
  return found;
}

/** The end of "monday to friday" or "2pm to 4pm". An hour left open ("2 to 4") is the first one after the start. */
function rangeEnd(
  r: chrono.ParsedResult,
  start: HeardDay,
  order: DateOrder,
): string {
  const ended = Object.assign(Object.create(r), { start: r.end });
  const timed = r.end!.isCertain("hour");
  const ownDay = ["day", "weekday", "month"] as const;
  const end = ownDay.some((part) => r.end!.isCertain(part))
    ? heardDate(ended, start.date, order)
    : onDay(r.end!.date(), ymd(start.date));
  if (timed && end <= start.date && end.getHours() < 12) {
    end.setHours(end.getHours() + 12);
  }
  return stamp(end, timed);
}

/** A clock time beside a # date: "call mom #friday 5pm" is Friday at 17:00. */
function heardTime(
  text: string,
  ref: Date,
  order: DateOrder,
  day: string,
): HeardDay | null {
  const results = chrono.parse(text, ref, CHRONO_OPTIONS);
  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    if (!r.start.isCertain("hour") || isDuration(r)) continue;
    // "#friday prep for monday 10am": the 10am is Monday's, so Friday gets no hour.
    const ownDay =
      r.start.isCertain("day") ||
      r.start.isCertain("weekday") ||
      r.start.isCertain("month");
    if (ownDay && ymd(heardDate(r, ref, order)) !== day) continue;
    return heardAt(text, results, i, ref, order, day);
  }
  return null;
}

/** Result i's words, with an "at" before noon and an "in the evening" after the hour, and the moment they name. */
function heardAt(
  text: string,
  results: chrono.ParsedResult[],
  i: number,
  ref: Date,
  order: DateOrder,
  day?: string,
): HeardDay {
  const r = results[i];
  // chrono reads "noon" out of "lunch at noon", which would leave the title "lunch at".
  const at = r.tags().has("parser/ENCasualTimeParser")
    ? /(?:^|\s)(at\s+)$/i.exec(text.slice(0, r.index))
    : null;
  const from = at ? r.index - at[1].length : r.index;
  let to = r.index + r.text.length;
  if (!r.start.isCertain("hour")) {
    return {
      index: from,
      text: text.slice(from, to),
      date: heardDate(r, ref, order),
      timed: false,
    };
  }
  // chrono hears "at 9 in the evening" as two things; the second says which 9.
  const next = results[i + 1];
  const half =
    next &&
    /^\s+(?:in\s+the\s+)?$/i.test(text.slice(to, next.index)) &&
    /^(?:this\s+)?(morning|afternoon|evening|night)$/i.exec(next.text);
  if (half) to = next.index + next.text.length;
  const { date, guessed } = clockTime(
    r,
    ref,
    order,
    day,
    half ? half[1].toLowerCase() !== "morning" : undefined,
  );
  return { index: from, text: text.slice(from, to), date, timed: true, guessed };
}

/**
 * The date chrono heard, with two corrections. A slashed date goes through the reader "#5/12" uses, so "5/12" and
 * "#5/12" agree and follow the date order setting (chrono's own day-first mode reads "dec 25" as December 2025).
 * And chrono compares a bare date at noon, so today's date typed after noon would land a year out.
 */
function heardDate(r: chrono.ParsedResult, ref: Date, order: DateOrder): Date {
  const date = r.start.date();
  if (r.tags().has("parser/SlashDateFormatParser")) {
    // The word chrono read as the date, never a time beside it: "call 10.30 5/12" and "at 2-3 on 5/12" are the 5th.
    const month = date.getMonth() + 1;
    const dayOf = date.getDate();
    const word = [...r.text.matchAll(/\d{1,2}([/.-])\d{1,2}(?:\1\d{2,4})?/g)]
      .map((m) => m[0])
      .find((w) => {
        const [a, b] = w.split(/[/.-]/).map(Number);
        return (a === month && b === dayOf) || (a === dayOf && b === month);
      });
    const hit = word ? resolveDateToken(word, ref, order) : null;
    if (hit) return onDay(date, hit.date);
  }
  if (
    !r.start.isCertain("year") &&
    date.getFullYear() === ref.getFullYear() + 1 &&
    date.getMonth() === ref.getMonth() &&
    date.getDate() === ref.getDate()
  ) {
    date.setFullYear(ref.getFullYear());
  }
  return date;
}

/**
 * The clock time chrono heard, except where am or pm is left open ("at 5", "3:30"), which chrono reads as morning.
 * There the hour is the next one to come, today or tomorrow (17:00 once 5am has passed); on another day named,
 * 7 to 11 is morning and 1 to 6 afternoon. "7:30" with its minutes stays morning, and "07:30" is a 24-hour clock.
 */
function clockTime(
  r: chrono.ParsedResult,
  ref: Date,
  order: DateOrder,
  day?: string,
  pm?: boolean,
): { date: Date; guessed: boolean } {
  const heard = heardDate(r, ref, order);
  const date = day ? onDay(heard, day) : heard;
  const open = openHour(r);
  if (!open) return { date, guessed: false };
  const hour = open.hour;
  const minute = date.getMinutes();
  const named =
    Boolean(day) ||
    r.start.isCertain("day") ||
    r.start.isCertain("weekday") ||
    r.start.isCertain("month");
  // From the named day, or with none from now (chrono has already moved a gone morning hour to tomorrow).
  const base = named ? date : ref;
  const at = (h: number, days: number) =>
    new Date(base.getFullYear(), base.getMonth(), base.getDate() + days, h, minute);
  if (pm !== undefined) {
    const h = pm ? hour + 12 : hour;
    return {
      date: named ? at(h, 0) : [at(h, 0), at(h, 1)].find((d) => d > ref)!,
      guessed: false,
    };
  }
  if (open.minutes && hour > 6) return { date, guessed: false };
  if (named && !sameDay(date, ref)) {
    date.setHours(hour <= 6 ? hour + 12 : hour);
    return { date, guessed: true };
  }
  // No day, or today: whichever comes next, and an hour already gone twice today is the evening one.
  const options = named
    ? [at(hour, 0), at(hour + 12, 0)]
    : [at(hour, 0), at(hour + 12, 0), at(hour, 1)];
  return {
    date: options.find((d) => d > ref) ?? at(hour + 12, 0),
    guessed: true,
  };
}

/**
 * The hour as written when am or pm is left open: "at 5", "3:30", "friday at 9". Null for "05", "17:00", "5pm",
 * "noon" or "in the morning". Matched against chrono's own hour, so "at 3 on march 15" is the 3.
 */
function openHour(
  r: chrono.ParsedResult,
): { hour: number; minutes: boolean } | null {
  if (
    r.start.isCertain("meridiem") ||
    /morning|afternoon|evening|night|noon|midnight/i.test(r.text)
  ) {
    return null;
  }
  const hour = r.start.get("hour") ?? -1;
  const minute = r.start.get("minute") ?? 0;
  const written = [
    ...r.text.matchAll(
      /(?:^|\s)(\d{1,2})(?:[:.](\d{2}))?(?:\s*o'?\s*clock)?(?=\s|$|-\d)/gi,
    ),
  ]
    .reverse()
    .find(
      (m) =>
        Number(m[1]) === hour &&
        (m[2] === undefined ? minute === 0 : Number(m[2]) === minute),
    );
  if (!written || written[1].startsWith("0")) return null;
  const h = Number(written[1]);
  return between(h, 1, 11) ? { hour: h, minutes: written[2] !== undefined } : null;
}

const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** The same time of day on another date ("YYYY-MM-DD"). */
function onDay(date: Date, day: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d, date.getHours(), date.getMinutes());
}

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

const between = (n: number | null, low: number, high: number) =>
  n !== null && n >= low && n <= high;

const BRACKET_PAIRS: Record<string, string> = { "(": ")", "[": "]", "{": "}" };

/** Punctuation a lifted token leaves stranded, as more spans to lift, so the title stays the raw text minus spans. */
function strandedAround(
  text: string,
  lifted: [number, number][],
): [number, number][] {
  const gone = (i: number) =>
    /\s/.test(text[i]) || lifted.some(([start, end]) => i >= start && i < end);
  const stranded: [number, number][] = [];
  for (const [start, end] of lifted) {
    let before = start - 1;
    while (before >= 0 && gone(before)) before--;
    let after = end;
    while (after < text.length && gone(after)) after++;
    const prev = text[before] ?? "";
    const next = text[after] ?? "";
    if (BRACKET_PAIRS[prev] && BRACKET_PAIRS[prev] === next) {
      // "slides (#work) for" would keep "()".
      stranded.push([before, before + 1], [after, after + 1]);
    } else if (/[,;:.]/.test(next) && (!prev || /[,;:]/.test(prev))) {
      // "#bug: the login page" and "milk, tomorrow, and eggs": a separator after nothing, or after another one.
      stranded.push([after, after + 1]);
    } else if (/[,;:]/.test(prev) && !next) {
      // "send it: #work": a separator that would end the title.
      stranded.push([before, before + 1]);
    } else if (/[,.;:!?)\]}]/.test(next)) {
      // "mom tomorrow, then" would read "mom , then".
      stranded.push([before + 1, after]);
    }
  }
  return stranded;
}

/** The text with the given spans cut out; overlapping spans are fine. */
function withoutSpans(text: string, spans: [number, number][]): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    if (!spans.some(([start, end]) => i >= start && i < end)) out += text[i];
  }
  return out;
}

/**
 * Split "title: description" at the first colon that means it.
 *
 * Spacing is not the signal — "a:b", "a :b", "a: b" and "a : b" all split the
 * same way, because they're all the same thought typed at different speeds.
 */
export function splitDescription(text: string): {
  title: string;
  description: string;
} {
  const at = descriptionColonIndex(text);
  if (at === null) return { title: text, description: "" };
  return {
    title: text.slice(0, at).trim(),
    description: text.slice(at + 1).trim(),
  };
}

/**
 * The opening words of a note, for when the capture never named a title.
 *
 * A note called "New note 12/08 - 14:32" tells you nothing in a list of forty
 * of them; the first few words almost always do, because people start a note
 * with what it is about. Same trick a phone's notes app plays, and for the
 * same reason.
 *
 * Only the first line, because a title that runs across a paragraph break is
 * not a title. Trailing punctuation goes when the text was cut short, so it
 * reads as an opening rather than a sentence with its end lopped off.
 *
 * Returns "" for an empty body — the caller decides what to fall back to.
 */
export function noteTitleFromBody(body: string, maxWords = 8): string {
  const { title, cut } = openingWords(body, maxWords);
  return cut ? `${title.replace(/[.,;:!?—-]+$/, "")}…` : title;
}

/** The first line's opening words, and whether that cut anything off. */
function openingWords(
  body: string,
  maxWords = 8,
): { title: string; cut: boolean } {
  const firstLine = body.trim().split(/\r?\n/)[0]?.trim() ?? "";
  if (!firstLine) return { title: "", cut: false };

  const words = firstLine.split(/\s+/);
  let title = words.slice(0, maxWords).join(" ");
  // A wall of characters with no spaces in it would otherwise sail past the
  // word count and take the whole line with it.
  const clipped = title.length > 72;
  if (clipped) title = title.slice(0, 72).trimEnd();

  return { title, cut: words.length > maxWords || clipped };
}

/** A long task with no colon gets the note rule: its opening words as the title, the whole text as the description. */
export function autoTaskTitle(
  title: string,
  description: string,
): { title: string; description: string } {
  if (description || !openingWords(title).cut) return { title, description };
  return { title: noteTitleFromBody(title), description: title };
}

/** Where a task capture's description starts in the raw text, or null when it keeps none, so the bar dims from there. */
export function taskTitleEnd(
  text: string,
  parsed: Pick<ParseResult, "title" | "description" | "lifted">,
): number | null {
  const stored = autoTaskTitle(parsed.title, parsed.description);
  if (!stored.description) return null;
  // Only a cut adds the ellipsis; one typed into a title stays part of it.
  const cut = stored.title !== parsed.title;
  const want = (cut ? stored.title.slice(0, -1) : stored.title).replace(
    /\s+/g,
    "",
  );
  // The title is the raw text minus the lifted spans, so its characters line up with the ones kept.
  let matched = 0;
  for (let at = 0; at < text.length; at++) {
    if (/\s/.test(text[at])) continue;
    if (parsed.lifted.some(([start, end]) => at >= start && at < end)) continue;
    // The first kept character past the title starts the description: the colon, or the next word.
    if (matched === want.length) return at;
    if (text[at] !== want[matched]) return null;
    matched++;
  }
  return null;
}

/**
 * Note capture: `Title: body` sets both; otherwise the first words become the
 * title, falling back to a timestamp when there are no words to take.
 */
export function parseNoteCapture(
  text: string,
  tags: Tag[],
  referenceDate?: Date,
  timeZone?: string,
): NoteParseResult {
  const p = parseOmni(text, tags, referenceDate, { forNote: true }, timeZone);
  const cleaned = p.title.trim();
  const colonIdx = descriptionColonIndex(cleaned) ?? -1;

  if (colonIdx > 0) {
    const noteTitle = cleaned.slice(0, colonIdx).trim();
    const body = cleaned.slice(colonIdx + 1).trim();
    if (noteTitle) {
      return {
        title: noteTitle,
        body,
        tagIds: p.tagIds,
        newTagNames: p.newTagNames,
      };
    }
  }

  return {
    title:
      noteTitleFromBody(cleaned) ||
      defaultNoteTitle(
        referenceDate ??
          fakeLocalFromTz(new Date(), timeZone ?? getDefaultTimezone()),
        timeZone,
      ),
    body: cleaned,
    tagIds: p.tagIds,
    newTagNames: p.newTagNames,
  };
}

export function defaultDue(
  parsedDue: string | null,
  defaultDueToday: boolean,
  today: string = iso(),
): string | null {
  if (parsedDue) return parsedDue;
  if (defaultDueToday) return today;
  return null;
}

export function tagBg(color: string): string {
  if (color.startsWith("#")) return "var(--chip)";
  return paint(color, 0.12);
}

export function toggleTagInText(text: string, tagName: string): string {
  const pattern = new RegExp(`#${tagName}\\b`, "gi");
  if (pattern.test(text)) {
    return text.replace(pattern, "").replace(/\s+/g, " ").trim();
  }
  const trimmed = text.trim();
  return trimmed ? `${trimmed} #${tagName}` : `#${tagName}`;
}

export type OmniInputToken =
  | { kind: "text"; text: string; dim?: boolean }
  | {
      kind: "tag";
      text: string;
      name: string;
      color: string;
      isNew: boolean;
    }
  | { kind: "priority"; text: string; level: "low" | "med" | "high" }
  | { kind: "date"; text: string };

/** Split omnibar text into plain text + inline #tag / !prio tokens for overlay rendering. */
export function tokenizeOmniInput(
  text: string,
  tags: Tag[],
  options?: {
    showTags?: boolean;
    showPriority?: boolean;
    /** Where the description starts (taskTitleEnd), in place of the raw colon rule; null dims nothing. */
    dimFrom?: number | null;
  },
): OmniInputToken[] {
  const showTags = options?.showTags !== false;
  const showPriority = options?.showPriority !== false;
  const plain = withoutLinks(text);

  type Match = { start: number; end: number; token: OmniInputToken };
  const matches: Match[] = [];

  if (showTags) {
    for (const m of plain.matchAll(new RegExp(OMNI_TOKEN_RE.source, "gi"))) {
      if (m.index === undefined) continue;
      const name = m[1].toLowerCase();
      // A date is not a tag it hasn't heard of — it gets its own colour, or
      // "#friday" reads as a tag you are about to create.
      if (isDateToken(name)) {
        matches.push({
          start: m.index,
          end: m.index + m[0].length,
          token: { kind: "date", text: m[0] },
        });
        continue;
      }
      const existing = tags.find((t) => t.name === name);
      matches.push({
        start: m.index,
        end: m.index + m[0].length,
        token: {
          kind: "tag",
          text: m[0],
          name,
          color: existing?.color ?? NEW_TAG_PREVIEW_COLOR,
          isNew: !existing,
        },
      });
    }
  }

  if (showPriority) {
    for (const m of plain.matchAll(/!(high|med|low|h|m|l)\b/gi)) {
      if (m.index === undefined) continue;
      const x = m[1].toLowerCase();
      const level: "low" | "med" | "high" =
        x[0] === "h" ? "high" : x[0] === "l" ? "low" : "med";
      matches.push({
        start: m.index,
        end: m.index + m[0].length,
        token: { kind: "priority", text: m[0], level },
      });
    }
  }

  matches.sort((a, b) => a.start - b.start);

  const segments: OmniInputToken[] = [];
  let cursor = 0;
  let lastEnd = 0;
  for (const m of matches) {
    if (m.start < lastEnd) continue;
    if (m.start > cursor) {
      segments.push({ kind: "text", text: text.slice(cursor, m.start) });
    }
    segments.push(m.token);
    cursor = m.end;
    lastEnd = m.end;
  }
  if (cursor < text.length) {
    segments.push({ kind: "text", text: text.slice(cursor) });
  }

  const built: OmniInputToken[] = segments.length
    ? segments
    : text
      ? [{ kind: "text", text }]
      : [];
  return dimDescription(
    built,
    options?.dimFrom !== undefined
      ? options.dimFrom
      : descriptionColonIndex(text),
  );
}

/**
 * Where "title: description" splits, in raw-text coordinates — the one place
 * the rule lives, so what looks like the title while you type is exactly what
 * gets stored as one.
 *
 * Any colon splits, spaced or not. The two that reliably mean something else
 * are skipped rather than banned: the one in a URL scheme, and the one in a
 * clock time. Skipping rather than giving up means "standup 14:30: bring the
 * numbers" still splits — at the second colon, where it should.
 *
 * A colon with nothing on one side of it isn't a split either, so a title
 * ending in one goes on being a title while you type the rest.
 */
export function descriptionColonIndex(raw: string): number | null {
  const text = withoutLinks(raw);
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== ":") continue;
    if (text.startsWith("//", i + 1)) continue;
    const before = text[i - 1];
    const after = text[i + 1];
    if (before && after && /\d/.test(before) && /\d/.test(after)) continue;
    if (!text.slice(0, i).trim() || !text.slice(i + 1).trim()) continue;
    return i;
  }
  return null;
}

/**
 * Set the description half of a capture back from the title: after the colon
 * of "title: description", or past where a long task's auto title stops.
 *
 * By colour, never by weight. This styling is painted on a layer sitting over
 * a transparent <input>, and the browser draws the caret and handles the
 * selection from the input's own text — so the two layers have to agree on
 * where every character is, to the pixel. Bold glyphs are wider than medium
 * ones, so bolding the title pushed the overlay right of the input beneath
 * it: the caret landed between the wrong letters and the text looked like it
 * was printing over itself. Colour costs nothing in advance width.
 *
 * Only plain text is dimmed; a tag or priority after the colon keeps its own
 * styling, which is fine — those aren't prose.
 */
function dimDescription(
  segments: OmniInputToken[],
  from: number | null,
): OmniInputToken[] {
  if (from === null) return segments;

  const out: OmniInputToken[] = [];
  let offset = 0;
  for (const token of segments) {
    const start = offset;
    const end = offset + token.text.length;
    offset = end;

    if (token.kind !== "text" || end <= from) {
      out.push(token);
      continue;
    }
    if (start >= from) {
      out.push({ ...token, dim: true });
      continue;
    }
    // The cut lands inside this run, so split it and dim only the tail.
    const cut = from - start;
    out.push({ kind: "text", text: token.text.slice(0, cut) });
    out.push({ kind: "text", text: token.text.slice(cut), dim: true });
  }
  return out;
}
