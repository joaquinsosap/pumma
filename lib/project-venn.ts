// Where the circles and the tags of a project's Venn stand.
//
// A circle is a category and a cell is a tag. The picture is true when every
// cell stands whole inside the circles it is in and outside all the others,
// and no two cells are on each other. No formula gives that for any number of
// circles, so everything gives way a little, many times over, until it holds.
//
// Pure: no page in here. The engine moves things the same way, a few steps on
// every frame, while something is in the hand.

export type Circle = {
  key: string;
  x: number;
  y: number;
  r: number;
  /** Where it wants to be, as parts of the page. */
  home: { x: number; y: number };
  /** In the hand: the others make room, it does not. */
  pin?: boolean;
};

/** A tag, with a dot in it for every task. */
export type Cell = CellSize & {
  key: string;
  x: number;
  y: number;
  /** The circles it is in. */
  keys: string[];
  /** In the hand: nothing pushes it and it pushes nothing. */
  free?: boolean;
};

export type CellSize = {
  /** Half its width and half its height, which is what everything here counts with. */
  hw: number;
  hh: number;
  /** A few dots stand after the name; more of them stand under it. */
  line: boolean;
  cols: number;
  /** How wide its name is, and what a dot takes with the room around it. */
  name: number;
  dot: number;
};

export type Picture = {
  W: number;
  H: number;
  circles: Map<string, Circle>;
  cells: Map<string, Cell>;
  /** The cells two circles share, by the pair of them. */
  shared: Map<string, Cell[]>;
  /** Two circles that open up a place to share, because a tag is held between them. */
  lean: string | null;
  /** How much air a circle has around what stands in it. */
  air: number;
};

/** How round a cell's corners are, and how far it stays from the line of a circle. */
const CORNER = 12;
const CLEAR = 5;
/** Around a circle, for its name. */
const RIM = 27;
const AIRS = [1.9, 2.3, 2.8, 3.4];

/** One name for two circles or two tags, whichever way round. */
export const pairOf = (a: string, b: string) =>
  a < b ? `${a} ${b}` : `${b} ${a}`;

export const emptyPicture = (W: number, H: number): Picture => ({
  ...{ W, H, circles: new Map(), cells: new Map(), shared: new Map() },
  ...{ lean: null, air: AIRS[1] },
});

// ── A tag's cell and the dots in it ─────────────────────────────────────────

const HEAD = 28;

/** As big as its name and its dots need. */
export function cellSize(n: number, name: number, dot: number): CellSize {
  const base = { name, dot };
  if (n <= 3) {
    const w = 24 + name + (n ? 4 + n * dot : 0);
    return { ...base, line: true, cols: Math.max(1, n), hw: w / 2, hh: 14 };
  }
  // Wider than tall, and never narrower than its name.
  const cols = Math.max(
    Math.ceil(Math.sqrt(n * 1.9)),
    Math.min(n, Math.floor((name + 30) / dot)),
  );
  const w = Math.max(name + 50, cols * dot + 18);
  const h = HEAD + 1 + Math.ceil(n / cols) * dot + 6;
  return { ...base, line: false, cols, hw: w / 2, hh: h / 2 };
}

/** The top left corner of a cell's first dot. */
function firstDot(cell: Cell): { x: number; y: number } {
  const { x, y, hw, hh, line, cols, name, dot } = cell;
  if (line) return { x: x - hw + 20 + name, y: y - (dot - 5) / 2 };
  return { x: x - (cols * dot) / 2 + 2.5, y: y - hh + HEAD + 1 };
}

/** Where a cell's dot stands, and how big it is. */
export function dotIn(cell: Cell, i: number) {
  const first = firstDot(cell);
  return {
    x: first.x + (cell.line ? i : i % cell.cols) * cell.dot,
    y: first.y + (cell.line ? 0 : Math.floor(i / cell.cols) * cell.dot),
    size: cell.dot - 5,
  };
}

/** Which dot's place is under this point, or the nearest one. */
export function dotUnder(cell: Cell, x: number, y: number): number {
  const first = firstDot(cell);
  const across = Math.max(0, Math.floor((x - first.x) / cell.dot));
  if (cell.line) return across;
  const down = Math.max(0, Math.floor((y - first.y) / cell.dot));
  return down * cell.cols + Math.min(across, cell.cols - 1);
}

// ── What is true ────────────────────────────────────────────────────────────

/** How far, and which way. */
type Push = { by: number; ux: number; uy: number };

/** How far a cell sticks out of a circle it is in. */
function sticksOut(cell: Cell, circle: Circle): Push {
  const dx = cell.x - circle.x;
  const dy = cell.y - circle.y;
  const fx = Math.abs(dx) + cell.hw - CORNER;
  const fy = Math.abs(dy) + cell.hh - CORNER;
  const far = Math.hypot(fx, fy) || 0.01;
  return {
    by: far + CORNER + CLEAR - circle.r,
    ux: (fx / far) * Math.sign(dx || 1),
    uy: (fy / far) * Math.sign(dy || 1),
  };
}

/** How far a cell reaches into a circle it is not in. */
function reachesIn(cell: Cell, circle: Circle): Push {
  const dx = cell.x - circle.x;
  const dy = cell.y - circle.y;
  const nx = Math.max(Math.abs(dx) - cell.hw + 3, 0);
  const ny = Math.max(Math.abs(dy) - cell.hh + 3, 0);
  const far = Math.hypot(dx, dy) || 0.01;
  return {
    by: circle.r + CLEAR - Math.hypot(nx, ny),
    ux: dx / far,
    uy: dy / far,
  };
}

/** What is not true in the picture, in words. */
export function wrong(p: Picture, slack = 5): string[] {
  const bad: string[] = [];
  const cells = [...p.cells.values()].filter((c) => !c.free);
  for (const cell of cells) {
    for (const circle of p.circles.values()) {
      const isIn = cell.keys.includes(circle.key);
      const { by } = isIn ? sticksOut(cell, circle) : reachesIn(cell, circle);
      if (by <= slack) continue;
      bad.push(`${cell.key} ${isIn ? "out of" : "over"} ${circle.key}`);
    }
  }
  cells.forEach((a, i) => {
    for (const b of cells.slice(i + 1)) {
      const across = a.hw + b.hw - Math.abs(a.x - b.x);
      const down = a.hh + b.hh - Math.abs(a.y - b.y);
      if (across > slack && down > slack) bad.push(`${a.key} on ${b.key}`);
    }
  });
  return bad;
}

/** The circles over a point. */
export const circlesAt = (p: Picture, x: number, y: number): string[] =>
  [...p.circles.values()]
    .filter((c) => Math.hypot(x - c.x, y - c.y) < c.r)
    .map((c) => c.key);

// ── Giving way ──────────────────────────────────────────────────────────────

const within = (v: number, low: number, high: number) =>
  Math.min(high, Math.max(low, v));

type Way = {
  /** How much of a full push. */
  by?: number;
  /** Only what must be true counts, and a circle may grow or shrink for it. */
  strict?: boolean;
  /** How much the circles hold on to where they want to be. */
  home?: number;
};

/** One small push of everything. */
export function step(
  p: Picture,
  { by = 1, strict = false, home = 1 }: Way = {},
): void {
  const circles = [...p.circles.values()];
  const cells = [...p.cells.values()].filter((c) => !c.free);
  const { W, H } = p;
  if (!strict) {
    for (const c of circles) {
      if (c.pin) continue;
      c.x += (c.home.x * W - c.x) * 0.014 * home * by;
      c.y += (c.home.y * H - c.y) * 0.014 * home * by;
    }
  }
  circles.forEach((a, i) =>
    circles.slice(i + 1).forEach((b) => spaceCircles(p, a, b, by, strict)),
  );
  cells.forEach((a, i) =>
    cells.slice(i + 1).forEach((b) => spaceCells(a, b, by)),
  );
  for (const cell of cells) {
    if (!strict) towardsItsCircles(p, cell, by);
    for (const circle of circles) settleIn(cell, circle, by, strict);
    cell.x = within(cell.x, cell.hw + 4, W - cell.hw - 4);
    cell.y = within(cell.y, cell.hh + 4, H - cell.hh - 4);
  }
  for (const c of circles) {
    if (c.pin) continue;
    const top = Math.min(c.r + RIM, H / 2);
    const side = Math.min(c.r + RIM, W / 2);
    c.x = within(c.x, side, W - side);
    c.y = Math.min(H - c.r - 6 < top ? H / 2 : H - c.r - 8, Math.max(top, c.y));
  }
}

/** Two circles cross as much as what they share needs, and stand apart when they share nothing. */
function spaceCircles(
  p: Picture,
  a: Circle,
  b: Circle,
  by: number,
  strict: boolean,
): void {
  const pair = pairOf(a.key, b.key);
  const both = p.shared.get(pair);
  const leans = p.lean === pair;
  let dx = b.x - a.x;
  let dy = b.y - a.y;
  let far = Math.hypot(dx, dy);
  if (far < 0.5) {
    // One on the other: any way apart will do.
    dx = 1;
    dy = 0.3;
    far = Math.hypot(dx, dy);
  }
  const ux = dx / far;
  const uy = dy / far;
  let want = a.r + b.r + RIM;
  let pull = 0.3;
  if (both || leans) {
    let need = leans ? 96 : 0;
    let area = 0;
    for (const { hw, hh } of both ?? []) {
      need = Math.max(need, Math.abs(ux) * 2 * hw + Math.abs(uy) * 2 * hh + 40);
      area += 4 * (hw + 4) * (hh + 4);
    }
    need = Math.max(need, Math.sqrt(area) * 1.25 + 20);
    need = Math.min(need, Math.min(a.r, b.r) * 1.75);
    want = Math.max(Math.abs(a.r - b.r) + 26, a.r + b.r - need);
    pull = 0.34;
    if (strict && far <= want) return;
  } else if (far >= want) return;
  const move = (far - want) * pull * by;
  // The bigger one moves less, and the one in the hand not at all.
  const share = a.pin ? 0 : b.pin ? 1 : (b.r * b.r) / (a.r * a.r + b.r * b.r);
  const rest = b.pin ? 0 : 1 - share;
  a.x += ux * move * share;
  a.y += uy * move * share;
  b.x -= ux * move * rest;
  b.y -= uy * move * rest;
}

/** Two cells on each other part the short way. */
function spaceCells(a: Cell, b: Cell, by: number): void {
  const dx = b.x - a.x || 0.1;
  const dy = b.y - a.y || 0.1;
  const across = a.hw + b.hw + 6 - Math.abs(dx);
  const down = a.hh + b.hh + 6 - Math.abs(dy);
  if (across <= 0 || down <= 0) return;
  if (across < down) {
    const move = Math.sign(dx) * across * 0.42 * by;
    a.x -= move;
    b.x += move;
  } else {
    const move = Math.sign(dy) * down * 0.42 * by;
    a.y -= move;
    b.y += move;
  }
}

function towardsItsCircles(p: Picture, cell: Cell, by: number): void {
  const mine = cell.keys.flatMap((key) => p.circles.get(key) ?? []);
  if (!mine.length) return;
  const x = mine.reduce((sum, c) => sum + c.x, 0) / mine.length;
  const y = mine.reduce((sum, c) => sum + c.y, 0) / mine.length;
  cell.x += (x - cell.x) * 0.012 * by;
  cell.y += (y - cell.y) * 0.012 * by;
}

/** In a circle or out of it: the circle gives way a little, and the cell for the rest. */
function settleIn(
  cell: Cell,
  circle: Circle,
  by: number,
  strict: boolean,
): void {
  const isIn = cell.keys.includes(circle.key);
  const push = isIn ? sticksOut(cell, circle) : reachesIn(cell, circle);
  if (push.by <= 0) return;
  const way = isIn ? 1 : -1;
  const far = push.by * way;
  cell.x -= push.ux * far * 0.62;
  cell.y -= push.uy * far * 0.62;
  if (!circle.pin) {
    circle.x += push.ux * far * 0.12 * by;
    circle.y += push.uy * far * 0.12 * by;
  }
  if (strict) {
    const grow = Math.min(push.by, 20) * 0.05 * way;
    circle.r = Math.max(50, circle.r + grow);
  }
}

// ── A whole picture ─────────────────────────────────────────────────────────

/** Circles as big as what stands in them needs. What two share counts for less: the other one holds it too. */
export function size(p: Picture, air = p.air): void {
  p.air = air;
  p.shared = new Map();
  for (const circle of p.circles.values()) {
    let area = 0;
    let r = 58;
    for (const { keys, hw, hh } of p.cells.values()) {
      if (!keys.includes(circle.key)) continue;
      area += 4 * (hw + 4) * (hh + 4) * (keys.length > 1 ? 0.75 : 1);
      r = Math.max(r, Math.hypot(hw, hh) + 14);
    }
    r = Math.max(r, Math.sqrt((area * air) / Math.PI));
    circle.r = Math.min(p.H / 2 - 18, p.W / 2 - 10, r);
  }
  for (const cell of p.cells.values()) {
    cell.keys.forEach((a, i) => {
      for (const b of cell.keys.slice(i + 1)) {
        const pair = pairOf(a, b);
        p.shared.set(pair, [...(p.shared.get(pair) ?? []), cell]);
      }
    });
  }
}

type Standing = { circles: number[][]; cells: number[][] };

export const standing = (p: Picture): Standing => ({
  circles: [...p.circles.values()].map((c) => [c.x, c.y, c.r]),
  cells: [...p.cells.values()].map((c) => [c.x, c.y]),
});

export function putBack(p: Picture, was: Standing): void {
  [...p.circles.values()].forEach((c, i) => {
    [c.x, c.y, c.r] = was.circles[i];
  });
  [...p.cells.values()].forEach((c, i) => {
    [c.x, c.y] = was.cells[i];
  });
}

/** Everything where it would like to be, before anything gives way. */
function seat(p: Picture): void {
  const { W, H } = p;
  for (const c of p.circles.values()) {
    c.x = c.home.x * W;
    c.y = c.home.y * H;
  }
  // Tags in no category wait in the corner, or in the middle when there is no circle at all.
  const alone = p.circles.size
    ? { x: W * 0.9, y: H * 0.85 }
    : { x: W / 2, y: H / 2 };
  let i = 0;
  for (const cell of p.cells.values()) {
    const mine = cell.keys.flatMap((key) => p.circles.get(key) ?? []);
    const n = mine.length;
    const turn = i++ * 2.4;
    const at = n
      ? {
          x: mine.reduce((sum, c) => sum + c.x, 0) / n,
          y: mine.reduce((sum, c) => sum + c.y, 0) / n,
        }
      : alone;
    cell.x = at.x + Math.cos(turn) * (n ? 30 : 20);
    cell.y = at.y + Math.sin(turn) * (n ? 24 : 40);
  }
}

function run(p: Picture, home = 1): void {
  for (let i = 0; i < 380; i++) step(p, { by: i < 280 ? 1 : 0.6, home });
  const bad = wrong(p).length;
  if (!bad) return;
  const was = standing(p);
  for (let i = 0; i < 200; i++) {
    if (i % 20 === 0 && i && !wrong(p, 2).length) break;
    step(p, { by: 0.7, strict: true, home });
  }
  if (wrong(p).length > bad) putBack(p, was);
}

/** Keeps the truest of several tries, and says how many things are still wrong in it. */
function truest(p: Picture, tries: Iterable<{ air: number; run: () => void }>) {
  let best: { bad: number; air: number; at: Standing } | null = null;
  for (const attempt of tries) {
    attempt.run();
    const bad = wrong(p).length;
    if (!best || bad < best.bad) {
      best = { bad, air: attempt.air, at: standing(p) };
    }
    if (!bad) break;
  }
  if (!best) return 0;
  if (best.bad) {
    size(p, best.air);
    putBack(p, best.at);
  }
  return best.bad;
}

/** From nothing, with as little air as it takes. How many things are wrong in what came out. */
export function settle(p: Picture, airs: number[] = AIRS): number {
  return truest(
    p,
    airs.map((air) => ({
      air,
      run: () => {
        seat(p);
        size(p, air);
        run(p);
      },
    })),
  );
}

/** From how it stands to how it should, so that what did not change hardly moves. */
export function mend(p: Picture): number {
  const was = standing(p);
  const air = within(p.air, 1.9, 4.5);
  const from = (k: number, home: number) => ({
    air: air * k,
    run: () => {
      putBack(p, was);
      size(p, air * k);
      run(p, home);
    },
  });
  const afresh = (a: number) => ({ air: a, run: () => void settle(p, [a]) });
  return truest(p, [
    ...[1, 1.1, 0.88, 1.24].map((k) => from(k, 1)),
    ...[1, 1.15, 0.85].map((k) => from(k, 0.1)),
    ...[2.3, 2.8, 1.9, 3.4, 1.6].map(afresh),
  ]);
}

const DOTS = [22, 19, 16, 14];
const HEIGHTS = [1, 1.35, 1.8, 2.4];

/**
 * A whole new picture, with the largest dots at which it is true. A window too
 * small for that gets a taller page. `build` makes the circles and the cells
 * for a size of dot; `late` says when it has taken long enough.
 */
export function fitted(
  build: (dot: number, H: number) => Picture,
  room: number,
  late: () => boolean,
): { picture: Picture; bad: number } {
  let best: { picture: Picture; bad: number } | null = null;
  for (const tall of HEIGHTS) {
    for (const dot of DOTS) {
      if (best && late()) return best;
      const picture = build(dot, room * tall);
      const bad = settle(picture);
      if (!bad) {
        breathe(picture);
        return { picture, bad };
      }
      if (!best || bad < best.bad) best = { picture, bad };
    }
  }
  return best!;
}

/** With room left, the circles take some of it. */
function breathe(p: Picture): void {
  const area = () =>
    [...p.circles.values()].reduce((sum, c) => sum + Math.PI * c.r * c.r, 0);
  while (p.circles.size && p.air < 6) {
    const was = standing(p);
    const { air } = p;
    const full = area() > p.W * p.H * 0.42;
    if (!full && !settle(p, [air * 1.18])) continue;
    size(p, air);
    putBack(p, was);
    return;
  }
}

/** The emptiest place for a new circle, as parts of the page. */
export function freeSpot(p: Picture): { x: number; y: number } {
  let best = { x: 0.5, y: 0.5 };
  let most = -Infinity;
  for (let i = 1; i < 14; i++) {
    for (let j = 1; j < 9; j++) {
      const at = { x: i / 14, y: j / 9 };
      const x = at.x * p.W;
      const y = at.y * p.H;
      const circles = [...p.circles.values()].map(
        (c) => Math.hypot(x - c.x, y - c.y) - c.r,
      );
      // Of two with as much room, the one nearer the middle.
      const room =
        Math.min(...circles, x, p.W - x, y, p.H - y) -
        Math.hypot(at.x - 0.5, at.y - 0.5);
      if (room > most) {
        most = room;
        best = at;
      }
    }
  }
  return best;
}

/**
 * The two circles a held tag is between, when they share nothing yet: they lean
 * towards each other and open up a place for it.
 */
export function leanFor(
  p: Picture,
  x: number,
  y: number,
  held: string,
): string | null {
  const from = (c: Circle) => Math.hypot(x - c.x, y - c.y);
  /** How much farther it is through this point than straight from one to the other. */
  const aside = (a: Circle, b: Circle) =>
    from(a) + from(b) - Math.hypot(a.x - b.x, a.y - b.y);
  const near = [...p.circles.values()]
    .map((circle) => ({ circle, out: from(circle) - circle.r }))
    .sort((a, b) => a.out - b.out);
  if (p.lean) {
    // Easier to stay than to begin, or they would shiver at the edge of it.
    const [a, b] = p.lean.split(" ").map((key) => p.circles.get(key));
    const close = near
      .slice(0, 3)
      .some(({ circle, out }) => (circle === a || circle === b) && out < 60);
    if (a && b && close && aside(a, b) <= 70) return p.lean;
  }
  const [first, second] = near;
  if (!second || first.out <= -46 || second.out >= 190 || second.out < 0) {
    return null;
  }
  if (aside(first.circle, second.circle) >= 34) return null;
  const pair = pairOf(first.circle.key, second.circle.key);
  const others = p.shared.get(pair)?.some((cell) => cell.key !== held);
  return others ? null : pair;
}
