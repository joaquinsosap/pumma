// What a project's own page is divided by, and what moving a card on it means.
//
// Pure rules, no drawing and no database: the page reads them to place a card,
// and the server reads the same ones to save it, so what is seen is what is kept.

import { isLifeTag } from "@/lib/life-area-sync";

/** What the boxes on the page are: one per tag, per step or per priority. */
export const DIVIDES = ["tag", "step", "prio"] as const;
export type Divide = (typeof DIVIDES)[number];

export const STEPS = ["doing", "todo", "done"] as const;
export const PRIORITIES = ["high", "med", "low"] as const;

/** The box of the tasks no tag puts anywhere. */
export const TO_SORT = "";

type MapTag = {
  id: string;
  name: string;
  projectId?: string | null;
  isProjectPrimary?: boolean;
  joined?: boolean;
  shared?: boolean;
};

/**
 * Whether a tag makes a box on this project's page.
 *
 * Personal and Work are on everything, and so is the project's own tag. The
 * other tags of a project made by hand go on every task that moves in, so they
 * tell nothing apart either. In a Jira project those are its epics, and in
 * somebody else's project they are the only tags a guest can use: there they do.
 */
export function makesBox(
  tag: MapTag,
  project: { id: string; ticketUrl?: string | null },
): boolean {
  if (isLifeTag(tag.name) || tag.joined) return false;
  if (!tag.projectId) return true;
  if (tag.projectId !== project.id || tag.isProjectPrimary) return false;
  return Boolean(project.ticketUrl) || Boolean(tag.shared);
}

/** The ids of the tags that make boxes on this project's page. */
export function boxTagIds(
  tags: MapTag[],
  project: { id: string; ticketUrl?: string | null },
): Set<string> {
  return new Set(tags.filter((t) => makesBox(t, project)).map((t) => t.id));
}

/** A task's labels: its tags that make boxes, in its own order. The first one is the box it stands in. */
export function labelsOf(
  tagIds: string[],
  boxes: ReadonlySet<string>,
): string[] {
  return tagIds.filter((id) => boxes.has(id));
}

/**
 * A task's tags with these labels in place of the ones it had. The tags that
 * make no box (its project's, Personal, Work) are never touched from the page.
 */
export function withLabels(
  tagIds: string[],
  labels: string[],
  boxes: ReadonlySet<string>,
): string[] {
  const next = [...new Set(labels)].filter((id) => boxes.has(id));
  const had = labelsOf(tagIds, boxes);
  if (next.length === had.length && next.every((id, i) => id === had[i])) {
    return tagIds;
  }
  return [...tagIds.filter((id) => !boxes.has(id)), ...next];
}

/** The box a card stands in. */
export function boxOf(
  card: { labels: string[]; status: string; priority: string },
  divide: Divide,
): string {
  if (divide === "step") return card.status;
  if (divide === "prio") return card.priority;
  return card.labels[0] ?? TO_SORT;
}

/**
 * Which tags say more about where a task belongs, by tag id, the lowest first.
 * One that is not here counts as 0.
 */
export type Ranks = Readonly<Record<string, number>>;

/** Tags that say what kind of work it is or how it stands, and not what it is about. */
const KINDS = new Set(
  (
    "idea bug feature improvement fix chore think task todo question " +
    "waiting blocked later shared"
  ).split(" "),
);
/** A release, like "v1" or "2.0". */
const RELEASE = /^v?\d+(\.\d+)*$/;
/** With this many cards or more, a tag on most of them tells nothing apart. */
const ENOUGH = 8;
const MOST = 0.6;

/**
 * The order in which tags claim a card while nobody has picked any: what it is
 * about first ("combat"), then what kind of work it is ("bug", "v1"), and last
 * a tag that is on nearly all of them.
 */
export function tagRanks(
  tags: { id: string; name: string }[],
  cards: { labels: string[]; status: string }[],
): Ranks {
  const open = cards.filter((c) => c.status !== "done");
  const on = new Map<string, number>();
  for (const { labels } of open) {
    for (const id of labels) on.set(id, (on.get(id) ?? 0) + 1);
  }
  const ranks: Record<string, number> = {};
  for (const { id, name } of tags) {
    const common =
      open.length >= ENOUGH && (on.get(id) ?? 0) > open.length * MOST;
    const kind = KINDS.has(name.toLowerCase()) || RELEASE.test(name);
    if (common || kind) ranks[id] = common ? 2 : 1;
  }
  return ranks;
}

/**
 * The main tags of a project: the ones that decide which of its tasks show at
 * all. The ones somebody picked, or else its releases ("v1", "v2") that still
 * have something open, the first release first.
 */
export function mainTags(
  tags: { id: string; name: string }[],
  cards: { labels: string[]; status: string }[],
  picked: string[] = [],
): string[] {
  const here = new Set(tags.map((t) => t.id));
  const own = picked.filter((id) => here.has(id));
  if (own.length) return own;
  const open = new Set(
    cards.filter((c) => c.status !== "done").flatMap((c) => c.labels),
  );
  return tags
    .filter(({ id, name }) => RELEASE.test(name) && open.has(id))
    .sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }))
    .map(({ id }) => id);
}

/** As many main tags as fit beside the project's name. */
export const MAIN_MAX = 5;

/** Colours far apart from each other, for the tags that would look the same side by side. */
const APART = [
  "oklch(0.62 0.21 25)",
  "oklch(0.58 0.16 250)",
  "oklch(0.62 0.16 150)",
  "oklch(0.74 0.15 80)",
  "oklch(0.55 0.2 300)",
  "oklch(0.65 0.12 195)",
  "oklch(0.64 0.2 350)",
  "oklch(0.68 0.17 50)",
  "oklch(0.7 0.17 125)",
  "oklch(0.48 0.17 274)",
  "oklch(0.5 0.08 60)",
  "oklch(0.58 0.03 250)",
];
/** Two colours closer than this can't be told apart on a thin bar. */
const NEAR = 0.075;
/** This far from all the others a colour is clear, so the first such one is taken. */
const CLEAR = 0.085;

/** Where a colour stands, so that how far two are is how different they look. */
function placeOf(color: string): [number, number, number] | null {
  const m = /^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)/.exec(color);
  if (!m) return null;
  const [l, c, h] = m.slice(1).map(Number);
  const turn = (h * Math.PI) / 180;
  // Hue tells more than lightness once a bar is tinted.
  return [l * 0.4, c * Math.cos(turn), c * Math.sin(turn)];
}

const between = (a: string, b: string): number => {
  const [p, q] = [placeOf(a), placeOf(b)];
  if (!p || !q) return a === b ? 0 : 1;
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
};

/**
 * The tags in colours that can be told apart. A tag keeps its own colour unless
 * one before it already looks like that; then it takes the freest one left.
 */
export function apart<T extends { id: string; color: string }>(tags: T[]): T[] {
  const used: string[] = [];
  const far = (color: string) =>
    Math.min(1, ...used.map((other) => between(color, other)));
  const later: T[] = [];
  const colors = new Map<string, string>();
  for (const tag of tags) {
    if (far(tag.color) < NEAR) {
      later.push(tag);
      continue;
    }
    used.push(tag.color);
    colors.set(tag.id, tag.color);
  }
  for (const tag of later) {
    const next =
      APART.find((color) => far(color) >= CLEAR) ??
      APART.reduce((a, b) => (far(b) > far(a) ? b : a));
    // Nothing left that is any clearer than its own.
    const color = far(next) > far(tag.color) ? next : tag.color;
    used.push(color);
    colors.set(tag.id, color);
  }
  return tags.map((tag) => ({ ...tag, color: colors.get(tag.id)! }));
}

/**
 * A card's labels with the one that says where it stands first. With tags
 * picked only those count, and the others are kept apart in `rest`. So are the
 * main tags: they say which cards show, never where one stands.
 */
export function sortLabels(
  labels: string[],
  ranks: Ranks,
  picked: ReadonlySet<string> | null,
  main: ReadonlySet<string> = new Set(),
): { labels: string[]; rest: string[] } {
  if (picked) {
    return {
      labels: labels.filter((id) => picked.has(id)),
      rest: labels.filter((id) => !picked.has(id)),
    };
  }
  const rank = (id: string) => ranks[id] ?? 0;
  const own = labels.filter((id) => !main.has(id));
  return {
    labels: own.sort((a, b) => rank(a) - rank(b)),
    rest: labels.filter((id) => main.has(id)),
  };
}

/**
 * A card's labels once it is put in another box: the one it stood in comes off,
 * the new one goes first, and the rest stay unless they would claim it back.
 * In "To sort" they all come off, since any one left would be its box.
 */
export function relabel(
  labels: string[],
  to: string,
  ranks: Ranks = {},
): string[] {
  if (to === TO_SORT) return [];
  const claims = (id: string) => (ranks[id] ?? 0) < (ranks[to] ?? 0);
  return [to, ...labels.slice(1).filter((id) => id !== to && !claims(id))];
}

/** What a card takes from the box it is put in. */
export function boxChange(
  card: Pick<Card, "labels">,
  to: string,
  divide: Divide,
  ranks?: Ranks,
): Omit<CardChange, "id"> {
  if (divide === "step") return { status: to as Card["status"] };
  if (divide === "prio") return { priority: to as Card["priority"] };
  return { labels: relabel(card.labels, to, ranks) };
}

/** What a card carries on the page and in a save. */
export type Card = {
  id: string;
  order: number;
  status: (typeof STEPS)[number];
  priority: (typeof PRIORITIES)[number];
  /** The day it has to be ready, with the hour when it has one. */
  due: string | null;
  /** The days it is worked on. See lib/task-dates.ts. */
  start: string | null;
  end: string | null;
  /** The cards it comes after. */
  after: string[];
  /** The day it was finished. */
  completedAt: string | null;
  labels: string[];
  /** Its other tags, when only some were picked to divide the page by. */
  rest: string[];
};

/** Some of a card's fields, changed. */
export type CardChange = { id: string } & Partial<Omit<Card, "id">>;

/** The change that takes this one back: the same fields, as they are now. */
export function takenBack(card: Card, change: CardChange): CardChange {
  const back: CardChange = { id: card.id };
  if (change.order !== undefined) back.order = card.order;
  if (change.priority !== undefined) back.priority = card.priority;
  if (change.due !== undefined) back.due = card.due;
  if (change.after !== undefined) back.after = card.after;
  if (change.labels !== undefined) back.labels = card.labels;
  if (change.rest !== undefined) back.rest = card.rest;
  if (change.status !== undefined) {
    back.status = card.status;
    // Ticked again by an undo, it was still finished on the day it was finished.
    if (card.status === "done") back.completedAt = card.completedAt;
  }
  // Starting a task gives it a start, so its dates go back with its status.
  if ([change.start, change.end, change.status].some((v) => v !== undefined)) {
    back.start = card.start;
    back.end = card.end;
  }
  return back;
}

/** The cards with these changes made. The same objects where nothing changes. */
export function withChanges<T extends Card>(
  cards: T[],
  changes: CardChange[],
): T[] {
  const byId = new Map(changes.map((c) => [c.id, c]));
  return cards.map((card) => {
    const change = byId.get(card.id);
    return change ? { ...card, ...change } : card;
  });
}

/**
 * The same changes, with the links to cards that are not on the page kept: the
 * page only knows the ones it shows, and a save replaces the whole list.
 */
export function withHidden(
  changes: CardChange[],
  cards: Pick<Card, "id" | "after">[],
  shown: ReadonlySet<string>,
): CardChange[] {
  const all = new Map(cards.map((c) => [c.id, c]));
  return changes.map((change) => {
    if (!change.after) return change;
    const away = (all.get(change.id)?.after ?? []).filter(
      (id) => all.has(id) && !shown.has(id) && !change.after!.includes(id),
    );
    return away.length ? { ...change, after: [...change.after, ...away] } : change;
  });
}

/** The boxes in the order they were arranged; new ones go by how many open cards they hold, the most first. */
export function boxOrder(
  keys: Iterable<string>,
  arranged: string[],
  open: ReadonlyMap<string, number>,
): string[] {
  const all = [...new Set(keys)];
  const known = arranged.filter((key) => all.includes(key));
  const fresh = all.filter((key) => !known.includes(key));
  fresh.sort((a, b) => (open.get(b) ?? 0) - (open.get(a) ?? 0));
  return [...known, ...fresh];
}

type Placed = { id: string; order: number };

/**
 * The `order` numbers that put these cards at a place among the others.
 *
 * The same number orders the board's columns, so as few as possible change: the
 * moved cards take numbers between their new neighbours, and nothing else is
 * written. Only when there is no number left between two neighbours does the
 * whole box get counted again, from where it started.
 *
 * `others` is the box without the moved cards, as it is shown. Only cards whose
 * number changes are in the answer.
 */
export function ordersAt(
  others: Placed[],
  moved: Placed[],
  at: number,
): Map<string, number> {
  const out = new Map<string, number>();
  if (!moved.length) return out;
  const before = others[at - 1]?.order;
  const after = others[at]?.order;

  const fits = moved.every((card, i) => {
    const prev = i ? moved[i - 1].order : before;
    const next = i === moved.length - 1 ? after : undefined;
    return (
      (prev === undefined || card.order > prev) &&
      (next === undefined || card.order < next)
    );
  });
  if (fits) return out;

  const n = moved.length;
  const numbers = moved.map((card, i) => {
    if (before !== undefined && after !== undefined) {
      return before + ((after - before) * (i + 1)) / (n + 1);
    }
    if (before !== undefined) return before + i + 1;
    if (after !== undefined) return after - n + i;
    return moved[0].order + i;
  });
  const apart = numbers.every(
    (v, i) =>
      (i ? v > numbers[i - 1] : before === undefined || v > before) &&
      (i < n - 1 || after === undefined || v < after),
  );
  if (apart) {
    moved.forEach((card, i) => {
      if (card.order !== numbers[i]) out.set(card.id, numbers[i]);
    });
    return out;
  }

  const all = [...others.slice(0, at), ...moved, ...others.slice(at)];
  const first = Math.min(...all.map((c) => c.order));
  all.forEach((card, i) => {
    if (card.order !== first + i) out.set(card.id, first + i);
  });
  return out;
}
