// What the page shows of the improvements: what waits for a pick, what gets
// built tonight and in which order, and what came out. Pure.
import { LETTERS, isBuilding } from "@/lib/improvements/rules";
import {
  PICTURE_SLOTS,
  type Improvement,
  type PictureSlot,
} from "@/lib/schemas/improvement";

/** A project with something here, and the tasks of it they come from. */
export type ForProject = {
  id: string;
  title: string;
  color: string;
  tasks: string[];
};

export type ImprovementsData = {
  items: Improvement[];
  /** The projects they are for. */
  projects: ForProject[];
  /** When a helper last asked what was picked. */
  lastRead: string | null;
  /** When the PUMMA that is running was made. Null when it does not know. */
  running: string | null;
  /** When this was read. The page goes by it, so both sides draw the same. */
  now: string;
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
  i: Pick<Improvement, "state" | "seenAt" | "builtAt" | "refusedAt">,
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
  T extends Pick<Improvement, "state" | "again" | "pickedAt" | "createdAt">,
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

export type Sections<T> = {
  /** Asks for a pick, the one that waited longest first. */
  waiting: T[];
  tonight: T[];
  refused: T[];
  /** The latest first. */
  built: T[];
};

export function sections<T extends Improvement>(
  items: T[],
  now: string,
): Sections<T> {
  const here = items.filter((i) => isOnPage(i, now));
  const those = (state: Improvement["state"]) =>
    here.filter((i) => i.state === state);
  return {
    waiting: those("waiting").sort((a, b) => before(a.createdAt, b.createdAt)),
    tonight: inBuildOrder(here),
    refused: those("refused").sort((a, b) => before(b.refusedAt, a.refusedAt)),
    built: those("built").sort((a, b) => before(b.builtAt, a.builtAt)),
  };
}

export type Group<T> = { project: ForProject | null; items: T[] };

/** The project one is for: the one its task is in. */
export const projectOf = (
  i: Pick<Improvement, "taskId">,
  projects: ForProject[],
): ForProject | null =>
  projects.find((p) => i.taskId !== null && p.tasks.includes(i.taskId)) ?? null;

/**
 * Everything that has a card, by project, in the order it is read. Every card
 * keeps its place whatever is answered, so one folds where it was read. With
 * fewer than two projects it is one group without a name.
 */
export function cardsByProject<T extends Improvement>(
  items: T[],
  projects: ForProject[],
  now: string,
): Group<T>[] {
  const { waiting, tonight, refused } = sections(items, now);
  const cards = [...waiting, ...tonight, ...refused]
    .filter((i) => !isBuilding(i, now))
    .sort((a, b) => before(a.createdAt, b.createdAt));
  const groups = [...projects, null]
    .map((project) => ({
      project,
      items: cards.filter((i) => projectOf(i, projects) === project),
    }))
    .filter((g) => g.items.length);
  return groups.filter((g) => g.project).length > 1
    ? groups
    : [{ project: null, items: cards }];
}

/** Whether a change to PUMMA is in the copy that runs here. Null for a change to something else. */
export function releaseOf(
  i: Pick<Improvement, "pushedAt">,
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
  i: Pick<Improvement, "pictures">,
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

/** A picture to flip to: the button's word, and the line under it. */
export type Shot = {
  slot: PictureSlot;
  label: string;
  line: string;
  picture: Picture;
};

const slotOf = (way: number) => PICTURE_SLOTS[1 + way];

/** The pictures of one, in the order to look at them. Before and after once it is built, and the plan's own picture where there is none of the result. */
export function shotsOf(
  i: Pick<
    Improvement,
    "pictures" | "options" | "state" | "pick" | "result" | "asked"
  >,
): Shot[] {
  const at = (slot: PictureSlot, label: string, line: string): Shot[] => {
    const picture = pictureAt(i, slot);
    return picture ? [{ slot, label, line, picture }] : [];
  };
  if (i.state === "built") {
    const after = at("after", "After", i.result);
    const plan =
      i.pick === null
        ? []
        : at(slotOf(i.pick), "Plan", "The picture you picked from.");
    return [
      ...at("now", "Before", "How it was."),
      ...(after.length ? after : plan),
    ];
  }
  const ways = i.options.length
    ? i.options.flatMap((o, n) =>
        at(slotOf(n), LETTERS[n], [o.name, o.line].filter(Boolean).join(". ")),
      )
    : at(slotOf(0), "New", "How it would be.");
  return [...at("now", "Now", "How it is today."), ...ways];
}
