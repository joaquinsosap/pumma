// What can be said to an improvement and when, by the person and by the helper
// that builds it. Pure: the screen shows a press by these rules and the server
// holds to them.
import {
  PICTURE_SLOTS,
  type Improvement,
  type PictureSlot,
} from "@/lib/schemas/improvement";

export const LETTERS = ["A", "B", "C", "D"] as const;

/** A run that says nothing for this long after it started has died, and the pick is theirs again. */
const LOST_AFTER_MS = 6 * 3600_000;

/** Being built at this moment, so nothing about it can change. */
export const isBuilding = (
  i: Pick<Improvement, "state" | "startedAt">,
  now: string,
): boolean =>
  i.state === "building" &&
  i.startedAt !== null &&
  Date.parse(now) - Date.parse(i.startedAt) < LOST_AFTER_MS;

/** Everything a person can press. In a chat a pick and a no come with what they said. */
export type Press =
  | { kind: "pick"; option: number; words?: string }
  | { kind: "words"; words: string }
  | { kind: "refuse"; words?: string }
  /** Takes the last answer back. */
  | { kind: "undo" }
  | { kind: "good" }
  | { kind: "fix"; words: string };

/** What somebody had in front of them when they answered. Changed since, their A may be another A. */
export const asSeen = (
  i: Pick<Improvement, "title" | "what" | "options">,
): string =>
  [i.title, i.what, ...i.options.flatMap((o) => [o.name, o.line])].join("\n");

const AT_IT = "This one is being built right now.";
const BUILT = "This one is built already.";
const NOT_BUILT = "This one is not built yet.";
const NO_ANSWER = {
  pick: null,
  words: "",
  saidIn: null,
  pickedAt: null,
  startedAt: null,
  refusedAt: null,
  note: "",
} as const;

/** The improvement after a press, or why it can't be. */
export function pressed(
  i: Improvement,
  press: Press,
  now: string,
  saidIn: "page" | "chat" = "page",
): Improvement | string {
  if (isBuilding(i, now)) return AT_IT;
  const answered = { ...i, ...NO_ANSWER, saidIn, pickedAt: now };
  switch (press.kind) {
    case "pick": {
      if (i.state === "built" || i.again) return BUILT;
      const { option } = press;
      // One without options has a single way to go: yes.
      const ways = Math.max(1, i.options.length);
      if (!Number.isInteger(option) || option < 0 || option >= ways) {
        return "There is no such option.";
      }
      const { words = "" } = press;
      return { ...answered, state: "picked", pick: option, words };
    }
    case "words":
      if (i.state === "built" || i.again) return BUILT;
      return { ...answered, state: "picked", words: press.words };
    case "refuse":
      if (i.state === "built" || i.again) return BUILT;
      return {
        ...i,
        ...NO_ANSWER,
        state: "refused",
        words: press.words ?? "",
        saidIn,
        refusedAt: now,
      };
    case "good":
      if (i.state !== "built") return NOT_BUILT;
      return { ...i, seenAt: now };
    case "fix":
      if (i.state !== "built" && !i.again) return NOT_BUILT;
      return {
        ...answered,
        // Which way it was built stays with it.
        pick: i.pick,
        state: "picked",
        again: true,
        seenAt: null,
        words: press.words,
      };
    case "undo":
      if (i.state === "built") return { ...i, seenAt: null };
      if (i.again) {
        return {
          ...i,
          ...NO_ANSWER,
          pick: i.pick,
          state: "built",
          again: false,
        };
      }
      return { ...i, ...NO_ANSWER, state: "waiting" };
  }
}

/** The press that puts an answer back to what it was here. */
export function backTo(
  i: Pick<Improvement, "state" | "pick" | "words" | "again">,
): Press {
  if (i.state === "refused") return { kind: "refuse" };
  if (i.state !== "picked") return { kind: "undo" };
  if (i.again) return { kind: "fix", words: i.words };
  return i.pick === null
    ? { kind: "words", words: i.words }
    : { kind: "pick", option: i.pick };
}

/** How a helper says it is going with one they picked. */
export type Report =
  | { kind: "building" }
  | { kind: "built"; result: string; pushedAt: string | null }
  /** It waits another night. */
  | { kind: "held"; note: string }
  /** It can't go on without an answer. */
  | { kind: "question"; question: string };

/** Why a report was not taken. */
export type NotTaken = "not_picked" | "changed";

/** The improvement after a report. `pickedAt` is the answer the helper read: another one since is read first. */
export function reported(
  i: Improvement,
  report: Report,
  pickedAt: string,
  now: string,
): Improvement | NotTaken {
  const same = i.pickedAt === pickedAt;
  // The same news twice: its first reply was lost.
  if (report.kind === "built" && i.state === "built" && same) return i;
  if (
    report.kind === "question" &&
    i.state === "waiting" &&
    i.question === report.question
  ) {
    return i;
  }
  if (i.state !== "picked" && i.state !== "building") return "not_picked";
  if (!same) return "changed";
  switch (report.kind) {
    case "building":
      return { ...i, state: "building", startedAt: now, note: "" };
    case "built":
      return {
        ...i,
        state: "built",
        result: report.result,
        pushedAt: report.pushedAt,
        builtAt: now,
        seenAt: null,
        startedAt: null,
        again: false,
        note: "",
        question: "",
      };
    case "held":
      return { ...i, state: "picked", startedAt: null, note: report.note };
    case "question":
      // What they sent back stays on the list with the question, where they can say it in other words.
      if (i.again) {
        return {
          ...i,
          state: "picked",
          startedAt: null,
          note: report.question,
        };
      }
      return {
        ...i,
        ...NO_ANSWER,
        state: "waiting",
        question: report.question,
      };
  }
}

/** What a helper says about one it offers. */
export type Offer = Pick<
  Improvement,
  | "key"
  | "title"
  | "what"
  | "where"
  | "size"
  | "link"
  | "options"
  | "suggested"
  | "why"
  | "taskId"
> & {
  /** Fixed already, with nothing to ask. */
  built: { result: string; pushedAt: string | null } | null;
};

/** - added: it is new. updated: it still waited, and says something else now.
 *  - unchanged: it said this already. kept: they answered it, so it stands as it was. */
export type Landed = "added" | "updated" | "unchanged" | "kept";

const wordsOf = (o: Offer | Improvement) => ({
  title: o.title,
  what: o.what,
  where: o.where,
  size: o.size,
  link: o.link,
  options: o.options.map(({ name, line }) => ({ name, line })),
  suggested: o.suggested,
  why: o.why,
  taskId: o.taskId,
});

/** The places a picture can go: how it is, one for each option, and how it came out. One without options shows its only way as the first. */
export const slotsOf = (i: Pick<Improvement, "options">): PictureSlot[] => [
  "now",
  ...PICTURE_SLOTS.slice(1, 1 + Math.max(1, i.options.length)),
  "after",
];

/** Whether a picture can go there now. What they picked from stays as they saw it. */
export function takesPicture(
  i: Pick<Improvement, "options" | "state" | "pictures">,
  slot: PictureSlot,
  still: boolean,
): boolean {
  if (!slotsOf(i).includes(slot) || i.state === "refused") return false;
  if (slot === "after") return i.state === "built";
  const has = i.pictures.some((p) => p.slot === slot && p.still === still);
  return i.state === "waiting" || !has;
}

/** An offer onto what is there under its key. */
export function offered(
  i: Improvement | null,
  offer: Offer,
  now: string,
): { next: Improvement; landed: Landed } {
  const words = wordsOf(offer);
  const { built } = offer;
  if (!i) {
    const next: Improvement = {
      id: "",
      userId: "",
      key: offer.key,
      rev: 0,
      ...words,
      pictures: [],
      asked: built === null,
      state: built ? "built" : "waiting",
      question: "",
      pick: null,
      words: "",
      saidIn: null,
      pickedAt: null,
      again: false,
      note: "",
      startedAt: null,
      result: built?.result ?? "",
      builtAt: built ? now : null,
      pushedAt: built?.pushedAt ?? null,
      seenAt: null,
      refusedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    return { next, landed: "added" };
  }
  const open = built
    ? i.state === "built" && !i.asked && i.seenAt === null
    : i.state === "waiting";
  if (!open) return { next: i, landed: "kept" };
  const came = (o: { result: string; pushedAt: string | null }) => ({
    result: o.result,
    pushedAt: o.pushedAt,
  });
  const news = built ? { ...words, ...came(built) } : words;
  const had = built ? { ...wordsOf(i), ...came(i) } : wordsOf(i);
  if (JSON.stringify(news) === JSON.stringify(had)) {
    return { next: i, landed: "unchanged" };
  }
  const next = { ...i, ...news };
  const slots = slotsOf(next);
  // An option that is gone takes its picture with it.
  const pictures = i.pictures.filter((p) => slots.includes(p.slot));
  return { next: { ...next, pictures }, landed: "updated" };
}
