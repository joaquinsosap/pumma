// What the page shows of the improvements: what waits for a pick, what gets
// built tonight and in which order, and what came out. Pure.
import type { Improvement, PictureSlot } from "@/lib/schemas/improvement";

/** An improvement without what the page has no use for. */
export type Shown = Omit<Improvement, "userId" | "key" | "rev" | "updatedAt">;

export type ImprovementsData = {
  items: Shown[];
  /** When a helper last asked what was picked. */
  lastRead: string | null;
  /** When the PUMMA that is running was made. Null when it does not know. */
  running: string | null;
};

const HOUR = 3600_000;
const DAY = 24 * HOUR;
/** Long enough for a night to have gone by whatever the hour it was picked. */
const A_NIGHT = 30 * HOUR;
const WEEK = 7 * DAY;

const since = (at: string | null, now: string) =>
  at === null ? Infinity : Date.parse(now) - Date.parse(at);

/** Something built leaves by itself after a week, and something turned down stays a day, for a change of mind. */
export function isOnPage(
  i: Pick<Shown, "state" | "seenAt" | "builtAt" | "refusedAt">,
  now: string,
): boolean {
  if (i.state === "built") {
    return i.seenAt === null && since(i.builtAt, now) < WEEK;
  }
  if (i.state === "refused") return since(i.refusedAt, now) < DAY;
  return true;
}

const before = (a: string | null, b: string | null) =>
  (a ?? "").localeCompare(b ?? "");

/** The order things get built in: what is being built, then what was sent back, then as they were picked. */
export function inBuildOrder<
  T extends Pick<Shown, "state" | "again" | "pickedAt" | "createdAt">,
>(items: T[]): T[] {
  const turn = (i: T) => (i.state === "building" ? 0 : i.again ? 1 : 2);
  return items
    .filter((i) => i.state === "picked" || i.state === "building")
    .sort(
      (a, b) =>
        turn(a) - turn(b) ||
        before(a.pickedAt, b.pickedAt) ||
        before(a.createdAt, b.createdAt),
    );
}

export type Sections<T = Shown> = {
  /** Asks for a pick, the one that waited longest first. */
  waiting: T[];
  tonight: T[];
  refused: T[];
  /** The latest first. */
  built: T[];
};

export function sections<T extends Shown>(
  items: T[],
  now: string,
): Sections<T> {
  const here = items.filter((i) => isOnPage(i, now));
  const those = (state: Shown["state"]) =>
    here.filter((i) => i.state === state);
  return {
    waiting: those("waiting").sort((a, b) => before(a.createdAt, b.createdAt)),
    tonight: inBuildOrder(here),
    refused: those("refused").sort((a, b) => before(b.refusedAt, a.refusedAt)),
    built: those("built").sort((a, b) => before(b.builtAt, a.builtAt)),
  };
}

/** Whether a change to PUMMA is in the copy that runs here. Null for a change to something else. */
export function releaseOf(
  i: Pick<Shown, "pushedAt">,
  running: string | null,
): "live" | "next" | null {
  if (i.pushedAt === null) return null;
  return running !== null && running > i.pushedAt ? "live" : "next";
}

/** A night went by and nobody came for a pick, nor said why. */
export const wasMissed = (
  { items, lastRead }: Pick<ImprovementsData, "items" | "lastRead">,
  now: string,
): boolean =>
  items.some(
    (i) =>
      i.state === "picked" &&
      !i.note &&
      since(i.pickedAt, now) > A_NIGHT &&
      before(lastRead, i.pickedAt) < 0,
  );

export type Picture = {
  src: string;
  still: string | null;
  w: number;
  h: number;
};

/** The picture for a place, with its still beside it when it moves. */
export function pictureAt(
  i: Pick<Shown, "pictures">,
  slot: PictureSlot,
): Picture | null {
  const at = (still: boolean) =>
    i.pictures.find((p) => p.slot === slot && p.still === still);
  const src = (id: string) => `/api/improvements/pictures/${id}`;
  const main = at(false) ?? at(true);
  if (!main) return null;
  const still = at(true);
  return {
    src: src(main.id),
    still: still && still !== main ? src(still.id) : null,
    w: main.w,
    h: main.h,
  };
}
