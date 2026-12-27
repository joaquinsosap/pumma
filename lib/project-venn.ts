// The Venn of a project: two or three circles, each one a tag, and a dot for every task.
//
// Pure, no drawing. A region is said by a number with one bit per circle: with
// three circles, 5 is inside the first and the third and outside the second.

import type { Ranks } from "@/lib/project-map";

/** With four, circles can't show every way they cross. */
export const CIRCLES_MAX = 3;

export type Circle = { x: number; y: number; r: number };
type Point = { x: number; y: number };

/** The distance between two middles, in radii: far enough for each to have a part of its own, near enough to cross well. */
const APART = 1.1;
const HALF_UP = Math.sqrt(3) / 2;

/** As many circles as asked for, as large as they fit between these margins. Two on top, the third under them. */
export function circlesIn(
  n: number,
  w: number,
  h: number,
  margin: number,
): Circle[] {
  if (n < 1) return [];
  const across = n === 1 ? 2 : 2 + APART;
  const down = n < 3 ? 2 : 2 + APART * HALF_UP;
  const r = Math.max(40, Math.min(w / across, (h - margin * 2) / down));
  const x = w / 2;
  const top = (h - down * r) / 2 + r;
  if (n === 1) return [{ x, y: top, r }];
  const half = (APART * r) / 2;
  const two = [
    { x: x - half, y: top, r },
    { x: x + half, y: top, r },
  ];
  return n === 2 ? two : [...two, { x, y: top + APART * HALF_UP * r, r }];
}

/** The region a point is in. 0 is outside all of them. */
export const regionAt = (circles: Circle[], { x, y }: Point): number =>
  circles.reduce(
    (bits, c, i) =>
      Math.hypot(x - c.x, y - c.y) <= c.r ? bits | (1 << i) : bits,
    0,
  );

/** The region a task belongs in, by its tags. */
export const regionOf = (tags: string[], circles: string[]): number =>
  circles.reduce(
    (bits, tag, i) => (tags.includes(tag) ? bits | (1 << i) : bits),
    0,
  );

/** How many circles a region is inside of. */
export const depthOf = (region: number): number =>
  [0, 1, 2].filter((i) => region & (1 << i)).length;

/** How far a point is from the nearest edge of its region. Negative outside of it. */
function room(circles: Circle[], region: number, { x, y }: Point): number {
  let least = Infinity;
  circles.forEach((c, i) => {
    const inside = c.r - Math.hypot(x - c.x, y - c.y);
    least = Math.min(least, region & (1 << i) ? inside : -inside);
  });
  return least;
}

/** Places for dots in a region, side by side like honeycomb, the middle of it first. */
function placesIn(circles: Circle[], region: number, pitch: number): Point[] {
  const left = Math.min(...circles.map((c) => c.x - c.r));
  const right = Math.max(...circles.map((c) => c.x + c.r));
  const top = Math.min(...circles.map((c) => c.y - c.r));
  const bottom = Math.max(...circles.map((c) => c.y + c.r));
  const found: (Point & { room: number })[] = [];
  const line = pitch * HALF_UP;
  for (let row = 0; top + row * line <= bottom; row++) {
    const y = top + row * line;
    for (let x = left + (row % 2 ? pitch / 2 : 0); x <= right; x += pitch) {
      const free = room(circles, region, { x, y });
      if (free >= pitch * 0.62) found.push({ x, y, room: free });
    }
  }
  if (!found.length) return [];
  const middle = found.reduce((a, b) => (b.room > a.room ? b : a));
  const far = (p: Point) => Math.hypot(p.x - middle.x, p.y - middle.y);
  return found.sort((a, b) => far(a) - far(b)).map(({ x, y }) => ({ x, y }));
}

const PITCH_MAX = 40;
const PITCH_MIN = 9;

/**
 * Where every dot goes: `counts` says how many each region holds. All dots have
 * one size, the largest at which the fullest region still holds its own.
 */
export function dotsIn(
  circles: Circle[],
  counts: ReadonlyMap<number, number>,
): { pitch: number; at: Map<number, Point[]> } {
  const asked = [...counts].filter(([region, n]) => region && n);
  for (let pitch = PITCH_MAX; ; pitch--) {
    const at = new Map<number, Point[]>();
    let fits = true;
    for (const [region, n] of asked) {
      const places = placesIn(circles, region, pitch);
      if (places.length < n) fits = false;
      if (!fits && pitch > PITCH_MIN) break;
      // More than fit at the smallest size stand on top of each other rather than get lost.
      const here = places.length ? places : [middleOf(circles, region)];
      at.set(
        region,
        Array.from({ length: n }, (_, i) => here[i % here.length]),
      );
    }
    if (fits || pitch <= PITCH_MIN) return { pitch, at };
  }
}

const middleOf = (circles: Circle[], region: number): Point => {
  const inside = circles.filter((_, i) => region & (1 << i));
  const mean = (of: "x" | "y") =>
    inside.reduce((sum, c) => sum + c[of], 0) / inside.length;
  return { x: mean("x"), y: mean("y") };
};

/**
 * The circles to begin with: the tags that say the most together. Two that have
 * tasks in common and tasks of their own, then the one that crosses them best.
 */
export function circlesFor(cards: string[][], ranks: Ranks): string[] {
  const on = new Map<string, number>();
  const both = new Map<string, number>();
  const key = (a: string, b: string) => (a < b ? `${a} ${b}` : `${b} ${a}`);
  for (const tags of cards) {
    const mine = [...new Set(tags)].filter((id) => (ranks[id] ?? 0) < 2);
    mine.forEach((a, i) => {
      on.set(a, (on.get(a) ?? 0) + 1);
      for (const b of mine.slice(i + 1)) {
        both.set(key(a, b), (both.get(key(a, b)) ?? 0) + 1);
      }
    });
  }
  const tags = [...on.keys()].sort((a, b) => on.get(b)! - on.get(a)!);
  /** The smallest of the three parts two circles make. */
  const crossing = (a: string, b: string) => {
    const shared = both.get(key(a, b)) ?? 0;
    return Math.min(shared, on.get(a)! - shared, on.get(b)! - shared);
  };
  let best: string[] = tags.slice(0, 2);
  let most = 0;
  tags.forEach((a, i) => {
    for (const b of tags.slice(i + 1)) {
      if (crossing(a, b) > most) {
        most = crossing(a, b);
        best = [a, b];
      }
    }
  });
  if (!most) return best;
  const [a, b] = best;
  let third: string | null = null;
  let score = 0;
  for (const c of tags) {
    if (c === a || c === b) continue;
    const s = crossing(a, c) + crossing(b, c);
    if (s > score) [third, score] = [c, s];
  }
  return third ? [...best, third] : best;
}
