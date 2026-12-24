// Where every box and card of a project's page goes.
//
// The page shows all of a project at once, so this looks for the biggest cards
// at which every box fits the window, and then moves as little as it can when
// something changes. Numbers in, rectangles out: nothing here reads the page.

export type CardSize = 0 | 1 | 2;
/** "fit" takes the biggest size that shows everything. */
export type SizeChoice = "fit" | CardSize;

export type Box = {
  key: string;
  /** Its cards, top to bottom. */
  ids: string[];
  folded?: boolean;
  /** Splits its cards into named runs, when it is not divided by tag. */
  runOf?: ((id: string) => string) | null;
};

/** How tall a card is at this width. Counted by the page, which knows its fonts. */
export type Measure = (id: string, width: number, size: CardSize) => number;

export type Rect = { x: number; y: number; w: number; h: number };
export type BoxRect = Rect & {
  /** Columns of cards inside, and the page column it starts at. */
  k: number;
  c: number;
  /** Height and letter size of its name. */
  head: number;
  font: number;
  folded: boolean;
};
export type CardRect = Rect & { box: string; hidden: boolean };
export type RunRect = Rect & { run: string };

/** Which column each box starts at, and how many it takes. It outlives a drag, so nothing jumps under the hand. */
export type Plan = {
  n: number;
  colW: number;
  size: CardSize;
  at: Record<string, { c: number; k: number; y: number }>;
  order: string[];
  h: number;
  fits: boolean;
};

export type Placement = {
  width: number;
  /** As tall as the window, or taller when it scrolls. */
  height: number;
  /** What the boxes really take. */
  used: number;
  size: CardSize;
  boxes: Record<string, BoxRect>;
  cards: Record<string, CardRect>;
  runs: Record<string, RunRect>;
};

/** Between boxes and between columns. */
export const GAP = 10;
/** Inside a box, around its cards. */
export const PAD = 8;
/** Left free under the boxes when it can be. */
const ROOM = 32;
const RUN_H = 19;
const FOLDED = { head: 34, font: 14 };

/** Widths of a column of cards at each size, and the air between two cards. */
const SIZES: Record<
  CardSize,
  { min: number; comfy: number; max: number; gap: number }
> = {
  0: { min: 232, comfy: 292, max: 360, gap: 3 },
  1: { min: 250, comfy: 310, max: 390, gap: 5 },
  2: { min: 290, comfy: 340, max: 430, gap: 7 },
};

const sizesFor = (choice: SizeChoice): CardSize[] =>
  choice === "fit" ? [2, 1, 0] : [choice];

/** The more a box holds, the bigger its name. */
export function headOf(count: number): { head: number; font: number } {
  if (count >= 16) return { head: 46, font: 27 };
  if (count >= 8) return { head: 40, font: 21 };
  if (count >= 3) return { head: 34, font: 16.5 };
  return { head: 28, font: 13.5 };
}

type Column = {
  items: {
    id: string;
    x: number;
    y: number;
    w: number;
    h: number;
    c: number;
  }[];
  runs: { run: string; x: number; y: number; w: number; c: number }[];
  h: number;
};

const columnWidth = (w: number, k: number) => (w - GAP * (k - 1)) / k;

/** Cards into k columns, as even as they go, in their order down each one. */
function columns(
  box: Box,
  width: number,
  k: number,
  size: CardSize,
  measure: Measure,
): Column {
  const gap = SIZES[size].gap;
  const cw = columnWidth(width, k);
  const heights = box.ids.map((id) => measure(id, cw, size));
  const { runOf } = box;

  const fill = (cap: number): Column => {
    const items: Column["items"] = [];
    const runs: Column["runs"] = [];
    let c = 0;
    let y = 0;
    let run: string | undefined;
    let tallest = 0;
    box.ids.forEach((id, i) => {
      const h = heights[i];
      const mine = runOf?.(id);
      const names = (at: number) =>
        runOf && (mine !== run || at === 0) ? RUN_H + (at ? 6 : 0) : 0;
      if (y && y + h + names(y) > cap && c < k - 1) {
        c++;
        y = 0;
        run = undefined;
      }
      if (runOf && (mine !== run || y === 0)) {
        if (y) y += 6;
        runs.push({ run: mine!, x: c * (cw + GAP), y, w: cw, c });
        y += RUN_H;
        run = mine;
      }
      items.push({ id, x: c * (cw + GAP), y, w: cw, h, c });
      y += h + gap;
      tallest = Math.max(tallest, y - gap);
    });
    return { items, runs, h: tallest };
  };

  if (k === 1) return fill(Infinity);
  let low = 0;
  let high = heights.reduce((sum, h) => sum + h + gap + (runOf ? RUN_H : 0), 0);
  for (let i = 0; i < 18; i++) {
    const mid = (low + high) / 2;
    if (fill(mid).h <= mid) high = mid;
    else low = mid;
  }
  return fill(high);
}

function boxHeight(
  box: Box,
  w: number,
  k: number,
  size: CardSize,
  measure: Measure,
): number {
  if (box.folded) return FOLDED.head;
  const inside = columns(box, w - 2 * PAD, k, size, measure).h;
  return headOf(box.ids.length).head + inside + PAD;
}

type Tall = (box: Box, colW: number, k: number, size: CardSize) => number;
type Way = Omit<Plan, "fits"> & { bent: number };

const spanWidth = (colW: number, k: number) => colW * k + GAP * (k - 1);

/** Boxes one after another, each into the highest free place wide enough for it. */
function pack(
  boxes: Box[],
  order: number[],
  W: number,
  H: number,
  n: number,
  size: CardSize,
  tall: Tall,
  share: number,
): Way {
  const colW = columnWidth(W, n);
  const at: Plan["at"] = {};
  const tops = Array<number>(n).fill(0);
  let bent = 0;
  order.forEach((index, i) => {
    const box = boxes[index];
    bent += Math.min(3, Math.abs(index - i));
    const widest = Math.min(3, n);
    let k = 1;
    while (k < widest && tall(box, colW, k, size) > H * share) k++;
    const h = tall(box, colW, k, size);
    let c = 0;
    let y = Infinity;
    for (let from = 0; from + k <= n; from++) {
      const top = Math.max(...tops.slice(from, from + k));
      if (top < y - 1) {
        y = top;
        c = from;
      }
    }
    at[box.key] = { c, k, y };
    for (let i2 = c; i2 < c + k; i2++) tops[i2] = y + h + GAP;
  });
  return {
    n,
    colW,
    size,
    at,
    bent: bent / 2,
    order: order.map((i) => boxes[i].key),
    h: Math.max(0, ...tops) - GAP,
  };
}

/** Three steps or three priorities: side by side with these widths, or each across the whole page. */
function beside(
  boxes: Box[],
  widths: number[],
  W: number,
  n: number,
  size: CardSize,
  tall: Tall,
): Way {
  const colW = columnWidth(W, n);
  const at: Plan["at"] = {};
  const tops = Array<number>(n).fill(0);
  const stacked = widths.length > 1 && widths.every((k) => k === n);
  const put = (box: Box, c: number, k: number) => {
    const y = tops[c];
    at[box.key] = { c, k, y };
    const bottom = y + tall(box, colW, k, size) + GAP;
    for (let i = c; i < c + k; i++) tops[i] = bottom;
  };
  const open = boxes.filter((b) => !b.folded);
  const folded = boxes.filter((b) => b.folded);
  let c = 0;
  open.forEach((box, i) => {
    put(box, c, widths[i]);
    if (!stacked) c += widths[i];
  });
  // A folded one lies under the shortest, as wide as it is.
  for (const box of folded) {
    const [low] = Object.values(at).sort((a, b) => tops[a.c] - tops[b.c]);
    put(box, low?.c ?? 0, low?.k ?? n);
  }
  return {
    n,
    colW,
    size,
    at,
    bent: 0,
    order: [...open, ...folded].map((b) => b.key),
    h: Math.max(0, ...tops) - GAP,
  };
}

/** Every way to share n columns among m boxes, at least one each. */
function splits(n: number, m: number): number[][] {
  if (m === 1) return [[n]];
  const out: number[][] = [];
  for (let first = 1; first <= n - m + 1; first++) {
    for (const rest of splits(n - first, m - 1)) out.push([first, ...rest]);
  }
  return out;
}

/** The order given, then the same with one box let in a little later, each at a few widths for the big ones. */
function ways(
  boxes: Box[],
  W: number,
  H: number,
  n: number,
  size: CardSize,
  tall: Tall,
  strict: boolean,
): Way[] {
  const open = boxes.filter((b) => !b.folded);
  if (open.length <= 3) {
    const out: Way[] = [];
    if (open.length && n >= open.length) {
      for (const widths of splits(n, open.length)) {
        out.push(beside(boxes, widths, W, n, size, tall));
      }
    }
    const whole = open.map(() => n);
    return [...out, beside(boxes, whole, W, n, size, tall)];
  }

  const given = boxes.map((_, i) => i);
  const orders = [given];
  if (!strict) {
    for (let i = 2; i < boxes.length; i++) {
      for (const later of [1, 2, 4]) {
        if (i + later >= boxes.length) continue;
        const order = [...given];
        order.splice(i + later, 0, order.splice(i, 1)[0]);
        orders.push(order);
      }
    }
    orders.push(
      [...given].sort(
        (a, b) => boxes[b].ids.length - boxes[a].ids.length || a - b,
      ),
    );
  }
  return [0.36, 0.5, 0.62, 0.8].flatMap((share) =>
    orders.map((order) => pack(boxes, order, W, H, n, size, tall, share)),
  );
}

/**
 * Which columns every box takes: the biggest cards at which all of it fits the
 * window. Among the ways to stand it keeps the order given (`strict` allows no
 * other) and moves the least from how things stand now (`now`).
 */
export function planBoxes(
  boxes: Box[],
  W: number,
  H: number,
  choice: SizeChoice,
  measure: Measure,
  now: Pick<Plan, "n" | "size" | "at"> | null = null,
  strict = false,
): Plan {
  const known = new Map<string, number>();
  const tall: Tall = (box, colW, k, size) => {
    const id = `${box.key}|${Math.round(colW)}|${k}|${size}`;
    let h = known.get(id);
    if (h === undefined) {
      h = boxHeight(box, spanWidth(colW, k), k, size, measure);
      known.set(id, h);
    }
    return h;
  };
  const columnsAt = (px: number) =>
    Math.max(1, Math.floor((W + GAP) / (px + GAP)));
  const cost = (way: Way): number => {
    let sum = Math.max(0, way.h - (H - ROOM)) * 3 + way.bent * 9;
    if (!now || now.size !== way.size || now.n !== way.n) return sum;
    sum -= 160;
    for (const [key, to] of Object.entries(way.at)) {
      const from = now.at[key];
      if (!from) continue;
      sum += Math.abs(from.c - to.c) * 22 + Math.abs(from.k - to.k) * 26;
      sum += Math.abs(from.y - to.y) * 0.05;
    }
    return sum;
  };
  const sizes = sizesFor(choice);

  let lowest: Way | null = null;
  for (const size of sizes) {
    const few = columnsAt(SIZES[size].max);
    let best: { way: Way; cost: number } | null = null;
    let low: { way: Way; cost: number } | null = null;
    for (let n = few; n <= columnsAt(SIZES[size].min); n++) {
      for (const way of ways(boxes, W, H, n, size, tall, strict)) {
        const c = cost(way) + (n - few) * 8;
        if (way.h <= H && (!best || c < best.cost)) best = { way, cost: c };
        const height = way.h + c * 0.2;
        if (!low || height < low.way.h + low.cost * 0.2) low = { way, cost: c };
      }
    }
    if (best) return { ...best.way, fits: true };
    lowest = low?.way ?? lowest;
  }

  // Nothing fits. A little scrolling beats cards nobody can read, and a lot of it earns wide ones.
  if (lowest && lowest.h <= H * 1.3) return { ...lowest, fits: false };
  const size = sizes[sizes.length - 1];
  const n = columnsAt(SIZES[size].comfy);
  const height = (way: Way) => way.h + cost(way) * 0.2;
  const way = ways(boxes, W, H, n, size, tall, strict).reduce((a, b) =>
    height(b) < height(a) ? b : a,
  );
  return { ...way, fits: false };
}

const empty = (width: number, size: CardSize): Placement => ({
  width,
  height: 0,
  used: 0,
  size,
  boxes: {},
  cards: {},
  runs: {},
});

/** A box's own cards, inside the rectangle it was given. */
function fillBox(out: Placement, box: Box, measure: Measure): void {
  const r = out.boxes[box.key];
  if (box.folded) {
    for (const id of box.ids) {
      out.cards[id] = {
        x: r.x + PAD,
        y: r.y + 4,
        w: r.w - 2 * PAD,
        h: 26,
        box: box.key,
        hidden: true,
      };
    }
    return;
  }
  const inside = columns(box, r.w - 2 * PAD, r.k, out.size, measure);
  const x = r.x + PAD;
  const y = r.y + r.head;
  for (const i of inside.items) {
    out.cards[i.id] = {
      x: x + i.x,
      y: y + i.y,
      w: i.w,
      h: i.h,
      box: box.key,
      hidden: false,
    };
  }
  for (const i of inside.runs) {
    out.runs[`${box.key}|${i.run}|${i.c}`] = {
      x: x + 2 + i.x,
      y: y + i.y,
      w: i.w,
      h: 15,
      run: i.run,
    };
  }
}

/** The rectangles, from a plan that stays put while cards move: only heights change. */
export function placeBoxes(
  plan: Plan,
  boxes: Box[],
  W: number,
  H: number,
  measure: Measure,
): Placement {
  const out = empty(W, plan.size);
  const at = { ...plan.at };
  const tops = Array<number>(plan.n).fill(0);
  const taken = Array<number>(plan.n).fill(0);
  const rank = (box: Box) => {
    const i = plan.order.indexOf(box.key);
    return i < 0 ? plan.order.length : i;
  };
  const sorted = [...boxes].sort((a, b) => rank(a) - rank(b));
  for (const box of sorted) {
    const p = at[box.key];
    if (p) for (let c = p.c; c < p.c + p.k; c++) taken[c]++;
  }
  for (const box of sorted) {
    // One the plan has not seen goes in the emptiest column.
    const p = (at[box.key] ??= {
      c: taken.indexOf(Math.min(...taken)),
      k: 1,
      y: 0,
    });
    const w = spanWidth(plan.colW, p.k);
    const y = Math.max(...tops.slice(p.c, p.c + p.k));
    const h = boxHeight(box, w, p.k, plan.size, measure);
    out.boxes[box.key] = {
      x: p.c * (plan.colW + GAP),
      y,
      w,
      h,
      k: p.k,
      c: p.c,
      folded: Boolean(box.folded),
      ...(box.folded ? FOLDED : headOf(box.ids.length)),
    };
    for (let c = p.c; c < p.c + p.k; c++) tops[c] = y + h + GAP;
  }
  out.used = Math.max(0, Math.max(0, ...tops) - GAP);
  out.height = Math.max(out.used, H);

  // No holes: a box grows down to what is under it, and to the foot of the page when that is nearly full.
  const floor = Math.max(out.used, Math.min(H, out.used * 1.35));
  const all = Object.values(out.boxes);
  for (const box of all) {
    if (box.folded) continue;
    const under = all
      .filter(
        (o) =>
          o !== box && o.y > box.y && o.c < box.c + box.k && box.c < o.c + o.k,
      )
      .map((o) => o.y - GAP);
    box.h = Math.max(box.h, Math.min(floor, ...under) - box.y);
  }
  for (const box of sorted) fillBox(out, box, measure);
  return out;
}

/** One box over the page, the others folded beside it and still taking cards. */
export function placeFocus(
  key: string,
  boxes: Box[],
  W: number,
  H: number,
  choice: SizeChoice,
  measure: Measure,
): Placement {
  const box = boxes.find((b) => b.key === key)!;
  const rest = boxes.filter((b) => b !== box);
  const step = FOLDED.head + 6;
  const side = W > 760 ? 214 : 0;
  const w = W - (side ? side + GAP : 0);
  const top = side ? 0 : rest.length * step;
  const open = { ...box, folded: false };

  let size: CardSize = 2;
  let k = 1;
  search: for (const s of sizesFor(choice)) {
    const most = Math.max(1, Math.floor(w / SIZES[s].min));
    for (let n = Math.max(1, Math.floor(w / 460)); n <= most; n++) {
      size = s;
      k = n;
      if (boxHeight(open, w, n, s, measure) <= H) break search;
    }
  }

  const out = empty(W, size);
  const h = Math.max(H - top, boxHeight(open, w, k, size, measure));
  out.boxes[key] = {
    x: 0,
    y: top,
    w,
    h,
    k,
    c: 0,
    folded: false,
    ...headOf(99),
  };
  rest.forEach((other, i) => {
    out.boxes[other.key] = {
      x: side ? w + GAP : 0,
      y: i * step,
      w: side || W,
      h: FOLDED.head,
      k: 1,
      c: k,
      folded: true,
      ...FOLDED,
    };
  });
  out.used = Math.max(top + h, rest.length * step);
  out.height = Math.max(out.used, H);
  fillBox(out, open, measure);
  for (const other of rest) fillBox(out, { ...other, folded: true }, measure);
  return out;
}

/**
 * At which place in a box the hand is. `box` holds the cards that are really
 * there, without the ones being carried: measured against the gap they leave,
 * the answer would move the gap and flicker.
 */
export function placeInBox(
  rect: BoxRect,
  box: Box,
  size: CardSize,
  measure: Measure,
  x: number,
  y: number,
): number {
  if (rect.folded || !box.ids.length) return 0;
  const w = rect.w - 2 * PAD;
  const cw = columnWidth(w, rect.k);
  const inside = columns(box, w, rect.k, size, measure);
  const c = Math.min(
    rect.k - 1,
    Math.max(0, Math.floor((x - rect.x - PAD) / (cw + GAP))),
  );
  const here = inside.items
    .map((item, index) => ({ ...item, index }))
    .filter((item) => item.c === c);
  if (!here.length) return box.ids.length;
  const inBox = y - rect.y - rect.head;
  return (
    here[0].index + here.filter((item) => item.y + item.h / 2 < inBox).length
  );
}

/** Whether a point is inside a shape drawn by hand. */
export function insideShape(
  path: { x: number; y: number }[],
  x: number,
  y: number,
): boolean {
  let inside = false;
  path.forEach((a, i) => {
    const b = path[(i || path.length) - 1];
    if (a.y > y === b.y > y) return;
    if (x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  });
  return inside;
}
