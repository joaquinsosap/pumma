// Where the boxes and cards of a project's page go: all of them on it, none on another, and as still as they can be.
import { describe, expect, it } from "vitest";
import {
  insideShape,
  placeBoxes,
  placeFocus,
  placeInBox,
  planBoxes,
  type Box,
  type Measure,
  type Placement,
  type Rect,
} from "@/lib/project-map-layout";

const WINDOWS = [
  [1500, 760],
  [1840, 890],
  [1280, 600],
  [1100, 640],
  [740, 900],
  [410, 700],
];

/** Cards of three heights, as titles of one, two and four lines make them. */
const measure: Measure = (id, _w, size) =>
  size === 0 ? 28 : [31, 48, 82][Number(id.slice(1)) % 3];

const boxesOf = (...counts: number[]): Box[] => {
  let id = 0;
  return counts.map((n, i) => ({
    key: `box${i}`,
    ids: Array.from({ length: n }, () => `c${id++}`),
  }));
};

const lay = (boxes: Box[], [W, H]: number[]) => {
  const plan = planBoxes(boxes, W, H, "fit", measure);
  return { plan, at: placeBoxes(plan, boxes, W, H, measure) };
};

const crosses = (a: Rect, b: Rect) =>
  a.x < b.x + b.w - 0.5 &&
  b.x < a.x + a.w - 0.5 &&
  a.y < b.y + b.h - 0.5 &&
  b.y < a.y + a.h - 0.5;

const anyCross = (rects: Rect[]) =>
  rects.some((a, i) => rects.slice(i + 1).some((b) => crosses(a, b)));

/** What is wrong with a page, in words, so a failure says which card. */
function wrongWith(boxes: Box[], at: Placement): string[] {
  const out: string[] = [];
  if (anyCross(Object.values(at.boxes))) out.push("two boxes on each other");
  for (const box of boxes) {
    const r = at.boxes[box.key];
    if (r.x < -0.5 || r.x + r.w > at.width + 0.5) out.push(`${box.key} is out`);
    const cards = box.ids.map((id) => ({ id, ...at.cards[id] }));
    for (const c of cards) {
      if (c.box !== box.key) out.push(`${c.id} is in no box`);
      const inside =
        c.x >= r.x && c.x + c.w <= r.x + r.w && c.y + c.h <= r.y + r.h + 0.5;
      if (!inside) out.push(`${c.id} is out of ${box.key}`);
    }
    if (anyCross(cards)) out.push(`cards on each other in ${box.key}`);
  }
  return out;
}

describe("a page with every box on it", () => {
  const boxes = boxesOf(24, 17, 12, 9, 8, 8, 6, 5, 5, 4, 4, 3, 2, 1, 1);

  it("loses no card and lays nothing over anything, at any window", () => {
    for (const window of WINDOWS) {
      expect(wrongWith(boxes, lay(boxes, window).at), `${window}`).toEqual([]);
    }
  });

  it("shows a hundred cards on a wide screen without scrolling", () => {
    const { plan, at } = lay(boxes, WINDOWS[1]);
    expect(plan.fits).toBe(true);
    expect(at.used).toBeLessThanOrEqual(WINDOWS[1][1]);
  });

  it("takes bigger cards when there are few", () => {
    expect(lay(boxesOf(3, 2, 2, 1), WINDOWS[0]).plan.size).toBe(2);
  });

  it("holds for three boxes, one folded, and none", () => {
    const three = boxesOf(20, 9, 4);
    three[2].folded = true;
    for (const window of WINDOWS) {
      const { at } = lay(three, window);
      expect(anyCross(Object.values(at.boxes)), `${window}`).toBe(false);
      expect(at.cards[three[2].ids[0]].hidden).toBe(true);
    }
    expect(lay([], WINDOWS[0]).at.used).toBe(0);
  });
});

describe("when a card moves", () => {
  it("keeps every box in its columns while it is carried", () => {
    const boxes = boxesOf(14, 9, 7, 6, 5, 3);
    const { plan, at } = lay(boxes, WINDOWS[0]);
    const card = boxes[0].ids[0];
    const moved = boxes.map((b, i) => ({
      ...b,
      ids: i === 0 ? b.ids.slice(1) : i === 3 ? [card, ...b.ids] : b.ids,
    }));
    const next = placeBoxes(
      plan,
      moved,
      ...(WINDOWS[0] as [number, number]),
      measure,
    );
    for (const { key } of boxes) {
      expect(next.boxes[key].c).toBe(at.boxes[key].c);
      expect(next.boxes[key].k).toBe(at.boxes[key].k);
    }
    expect(wrongWith(moved, next)).toEqual([]);
  });

  it("plans the next page close to the one there is", () => {
    const boxes = boxesOf(14, 9, 7, 6, 5, 3);
    const [W, H] = WINDOWS[0];
    const { at } = lay(boxes, WINDOWS[0]);
    const now = { n: 0, size: at.size, at: at.boxes };
    now.n = lay(boxes, WINDOWS[0]).plan.n;
    const fewer = boxes.map((b, i) => (i ? b : { ...b, ids: b.ids.slice(1) }));
    const next = planBoxes(fewer, W, H, "fit", measure, now);
    const stayed = boxes.filter((b) => next.at[b.key].c === at.boxes[b.key].c);
    expect(stayed.length).toBe(boxes.length);
  });
});

describe("only one box", () => {
  it("fills the page and folds the rest beside it", () => {
    const boxes = boxesOf(12, 5, 4);
    for (const [W, H] of WINDOWS) {
      const at = placeFocus("box0", boxes, W, H, "fit", measure);
      expect(anyCross(Object.values(at.boxes))).toBe(false);
      expect(at.boxes.box0.folded).toBe(false);
      expect(at.boxes.box1.folded).toBe(true);
      expect(at.cards[boxes[0].ids[11]].hidden).toBe(false);
    }
  });
});

describe("where the hand is in a box", () => {
  it("is above the first card whose middle is lower", () => {
    const [box] = boxesOf(6);
    const { at } = lay([box], [400, 700]);
    const r = at.boxes.box0;
    const place = (y: number) =>
      placeInBox(r, box, at.size, measure, r.x + 30, y);
    box.ids.forEach((id, i) => {
      const c = at.cards[id];
      expect(place(c.y + 2)).toBe(i);
      expect(place(c.y + c.h - 2)).toBe(i + 1);
    });
    expect(place(r.y)).toBe(0);
    expect(place(r.y + r.h + 100)).toBe(6);
  });
});

it("tells a point inside a shape drawn by hand from one outside", () => {
  const shape = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 50, y: 20 },
    { x: 0, y: 100 },
  ];
  expect(insideShape(shape, 10, 40)).toBe(true);
  expect(insideShape(shape, 50, 60)).toBe(false);
  expect(insideShape(shape, 140, 10)).toBe(false);
});
