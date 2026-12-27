// The rules of a project's timeline: how long a task runs, what comes after what,
// and what moves along when one of them moves.
//
// Pure, no drawing. Days are whole numbers here and 0 is today. Which days a
// task has is said by barOf in lib/task-dates.ts.

/** The first and the last day, both of them in it. */
export type Span = { a: number; b: number };

/** An arrow: the second comes after the first. */
export type Link = readonly [before: string, then: string];

/** The most days a task could take when they were kept as a number. */
export const DAYS_MAX = 366;
/** The most tasks one can wait for. */
export const AFTER_MAX = 50;

export const daysIn = ({ a, b }: Span): number => b - a + 1;

/** How many days a task gets when it is given its first one: more with a long checklist. */
export const daysGuessed = (subs: number): number =>
  Math.min(5, Math.max(1, Math.ceil(subs / 3)));

/** Everything that can be reached from one end of the arrows to the other. */
function reach(id: string, links: readonly Link[], from: 0 | 1): Set<string> {
  const to = from ? 0 : 1;
  const seen = new Set<string>();
  const queue = [id];
  while (queue.length) {
    const here = queue.pop()!;
    for (const link of links) {
      if (link[from] !== here || seen.has(link[to])) continue;
      seen.add(link[to]);
      queue.push(link[to]);
    }
  }
  return seen;
}

/** Whether this arrow would make a task wait for itself. */
export const closesCircle = (
  links: readonly Link[],
  before: string,
  then: string,
): boolean => before === then || reach(then, links, 0).has(before);

/** This task, everything it waits for and everything that waits for it, however far. */
export const chainOf = (id: string, links: readonly Link[]): Set<string> =>
  new Set([id, ...reach(id, links, 0), ...reach(id, links, 1)]);

/**
 * The arrows between these tasks. One to a task that is not here is left out,
 * and so is one that closes a circle, which two people can make together by
 * drawing an arrow each at the same time.
 */
export function linksOf(tasks: { id: string; after: string[] }[]): Link[] {
  const here = new Set(tasks.map((t) => t.id));
  const links: Link[] = [];
  for (const { id, after } of tasks) {
    for (const before of new Set(after)) {
      if (!here.has(before) || closesCircle(links, before, id)) continue;
      links.push([before, id]);
    }
  }
  return links;
}

/**
 * What has to move because these did. Whoever waits for something starts after
 * it ends, so what moved pushes what follows, and that pushes what follows it.
 * Nothing is ever pulled back, and what is in the hand stays in the hand.
 */
export function pushed(
  spans: ReadonlyMap<string, Span>,
  links: readonly Link[],
  moved: readonly string[],
): Map<string, Span> {
  const out = new Map<string, Span>();
  const at = (id: string) => out.get(id) ?? spans.get(id);
  const queue = [...moved];
  // Every arrow can be gone through once per task before it at most.
  for (let left = 5000; queue.length && left; left--) {
    const from = queue.shift()!;
    const first = at(from);
    if (!first) continue;
    for (const [before, then] of links) {
      if (before !== from || moved.includes(then)) continue;
      const next = at(then);
      if (!next || next.a > first.b) continue;
      const by = first.b + 1 - next.a;
      out.set(then, { a: next.a + by, b: next.b + by });
      queue.push(then);
    }
  }
  return out;
}

/**
 * The tasks in groups held together by arrows, the ones that begin first at the
 * top. A group goes by the task it ends in; the ones on their own go last, by "".
 */
export function groupsByArrow(
  spans: ReadonlyMap<string, Span>,
  links: readonly Link[],
): Map<string, string[]> {
  const between = links.filter(([a, b]) => spans.has(a) && spans.has(b));
  const groups: { end: string; from: number; ids: string[] }[] = [];
  const alone: string[] = [];
  const done = new Set<string>();
  for (const id of spans.keys()) {
    if (done.has(id)) continue;
    // Not only what is before and after: two that wait for the same one are together too.
    const ids = [id];
    const seen = new Set(ids);
    for (const here of ids) {
      for (const link of between) {
        if (!link.includes(here)) continue;
        for (const other of link) {
          if (!seen.has(other)) ids.push(other);
          seen.add(other);
        }
      }
    }
    ids.forEach((one) => done.add(one));
    if (ids.length === 1) {
      alone.push(id);
      continue;
    }
    const last = ids
      .filter((one) => !between.some(([before]) => before === one))
      .sort((p, q) => spans.get(q)!.b - spans.get(p)!.b);
    const from = Math.min(...ids.map((one) => spans.get(one)!.a));
    groups.push({ end: last[0], from, ids });
  }
  groups.sort((p, q) => p.from - q.from);
  const out = new Map(groups.map((g) => [g.end, g.ids]));
  if (alone.length) out.set("", alone);
  return out;
}

/** The lines of a lane, top to bottom: what begins first, then what ends first, then as on the board. */
export function lineOrder<T extends Span & { order: number }>(bars: T[]): T[] {
  return [...bars].sort(
    (p, q) => p.a - q.a || p.b - q.b || p.order - q.order,
  );
}

/**
 * The lanes from top to bottom so that the work runs down the page: what ends
 * first is higher, and a lane stands under the ones it waits for. Two that wait
 * for each other go by their days.
 */
export function laneFlow(
  lanes: ReadonlyMap<string, { id: string; span: Span }[]>,
  links: readonly Link[],
): string[] {
  const laneOf = new Map(
    [...lanes].flatMap(([key, list]) => list.map(({ id }) => [id, key])),
  );
  const waits = new Map([...lanes.keys()].map((key) => [key, new Set<string>()]));
  for (const [before, then] of links) {
    const [a, b] = [laneOf.get(before), laneOf.get(then)];
    if (a !== undefined && b !== undefined && a !== b) waits.get(b)!.add(a);
  }
  const ends = (key: string) =>
    Math.max(-Infinity, ...lanes.get(key)!.map(({ span }) => span.b));
  const starts = (key: string) =>
    Math.min(Infinity, ...lanes.get(key)!.map(({ span }) => span.a));
  const left = [...lanes.keys()].sort(
    (p, q) => ends(p) - ends(q) || starts(p) - starts(q) || 0,
  );
  const out: string[] = [];
  while (left.length) {
    const free = left.findIndex((key) =>
      left.every((other) => other === key || !waits.get(key)!.has(other)),
    );
    out.push(...left.splice(Math.max(0, free), 1));
  }
  return out;
}

/**
 * Two that were linked the wrong way round, trading places: the second begins
 * where the first one did, and the first follows it. Both keep their length.
 */
export function flipped(first: Span, second: Span): [Span, Span] {
  const from = Math.min(first.a, second.a);
  const then = { a: from, b: from + daysIn(second) - 1 };
  const a = Math.max(then.b + 1, second.b + 1 - daysIn(first));
  return [{ a, b: a + daysIn(first) - 1 }, then];
}

/**
 * Tasks one after the other, in this order. One that already begins late enough
 * stays, and one with no days yet gets as many as it is thought to take.
 */
export function inARow(
  tasks: { id: string; span: Span | null; days: number }[],
  from: number,
): Map<string, Span> {
  const out = new Map<string, Span>();
  let next = -Infinity;
  for (const { id, span, days } of tasks) {
    const long = span ? daysIn(span) : days;
    const own = span?.a ?? (Number.isFinite(next) ? next : from);
    const a = Math.max(own, next);
    out.set(id, { a, b: a + long - 1 });
    next = a + long;
  }
  return out;
}

/** The days that show at first: from just before today to the last thing planned, never so few or so many that nothing can be read. */
export function daysToFit(spans: Span[], last: number | null): Span {
  const ends = spans.map((s) => s.b).filter((b) => b >= 0);
  const b = Math.max(12, last ?? 0, ...ends);
  return { a: -2, b: Math.min(b + 2, 58) };
}

type Bar = {
  id: string;
  /** From where to where it takes room, its words with it. */
  x0: number;
  x1: number;
  /** The row it had, which it keeps when it can. */
  row?: number;
};

/** Bars into rows where none touches another. As few of them as possible change rows, and no row stays empty. */
export function rowsOf(
  bars: Bar[],
  gap = 6,
): { at: Map<string, number>; n: number } {
  const ends: number[] = [];
  const at = new Map<string, number>();
  const sorted = [...bars].sort((p, q) => p.x0 - q.x0 || q.x1 - p.x1);
  for (const { id, x0, x1, row } of sorted) {
    const free = (r: number) => (ends[r] ?? -Infinity) + gap <= x0;
    let r =
      row !== undefined && row <= ends.length && free(row)
        ? row
        : ends.findIndex((_, i) => free(i));
    if (r < 0) r = ends.length;
    ends[r] = x1;
    at.set(id, r);
  }
  const used = [...new Set(at.values())].sort((a, b) => a - b);
  for (const [id, r] of at) at.set(id, used.indexOf(r));
  return { at, n: used.length };
}

/** How many run on each day, by what they are counted under. */
export function busyDays(
  bars: (Span & { key: string })[],
): Map<number, Map<string, number>> {
  const days = new Map<number, Map<string, number>>();
  for (const { a, b, key } of bars) {
    for (let day = a; day <= b; day++) {
      const here = days.get(day) ?? new Map<string, number>();
      here.set(key, (here.get(key) ?? 0) + 1);
      days.set(day, here);
    }
  }
  return days;
}
