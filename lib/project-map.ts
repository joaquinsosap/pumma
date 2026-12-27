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
 * A card's labels with the one that says where it stands first. With tags
 * picked only those count, and the others are kept apart in `rest`.
 */
export function sortLabels(
  labels: string[],
  ranks: Ranks,
  picked: ReadonlySet<string> | null,
): { labels: string[]; rest: string[] } {
  if (picked) {
    return {
      labels: labels.filter((id) => picked.has(id)),
      rest: labels.filter((id) => !picked.has(id)),
    };
  }
  const rank = (id: string) => ranks[id] ?? 0;
  return { labels: [...labels].sort((a, b) => rank(a) - rank(b)), rest: [] };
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
