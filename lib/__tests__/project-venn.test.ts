// The circles of a project's Venn: every tag stands inside its categories and outside the others, whatever is done to them.
import { describe, expect, it } from "vitest";
import {
  cellSize,
  circlesAt,
  dotIn,
  dotUnder,
  emptyPicture,
  fitted,
  freeSpot,
  leanFor,
  mend,
  pairOf,
  settle,
  size,
  step,
  wrong,
  type Cell,
  type Circle,
  type Picture,
} from "@/lib/project-venn";

const circle = (key: string, x: number, y: number): Circle => ({
  key,
  home: { x, y },
  x: 0,
  y: 0,
  r: 0,
});
const cell = (key: string, keys: string[], tasks = 4, dot = 19): Cell => ({
  key,
  keys,
  x: 0,
  y: 0,
  ...cellSize(tasks, key.length * 7, dot),
});

function pictureOf(
  circles: Circle[],
  cells: Cell[],
  W = 1484,
  H = 745,
): Picture {
  const p = emptyPicture(W, H);
  for (const c of circles) p.circles.set(c.key, { ...c });
  for (const c of cells) p.cells.set(c.key, { ...c });
  return p;
}

/** A game's tags: five categories, four tags shared by two of them, two tags in none. */
const CIRCLES = [
  circle("fighting", 0.2, 0.34),
  circle("world", 0.42, 0.32),
  circle("building", 0.31, 0.72),
  circle("players", 0.63, 0.66),
  circle("ideas", 0.84, 0.36),
];
const tagsOf = (dot: number) => [
  cell("combat", ["fighting"], 12, dot),
  cell("weapons", ["fighting", "building"], 7, dot),
  cell("maps", ["world"], 9, dot),
  cell("weather", ["world"], 3, dot),
  cell("animals", ["fighting", "world"], 5, dot),
  cell("tools", ["building"], 6, dot),
  cell("models", ["world", "building"], 8, dot),
  cell("launch", ["players"], 5, dot),
  cell("shop", ["players", "building"], 2, dot),
  cell("story", ["ideas"], 11, dot),
  cell("bugs", [], 14, dot),
  cell("chores", [], 1, dot),
];

const where = (p: Picture, key: string) => {
  const { x, y } = p.cells.get(key)!;
  return circlesAt(p, x, y).sort();
};

describe("a picture from nothing", () => {
  it.each([
    [1804, 875],
    [1484, 745],
    [1240, 563],
    [900, 560],
  ])("is true on a page of %i by %i", (W, room) => {
    const build = (dot: number, H: number) =>
      pictureOf(CIRCLES, tagsOf(dot), W, H);
    const { picture, bad } = fitted(build, room, () => false);
    expect(wrong(picture)).toEqual([]);
    expect(bad).toBe(0);
    expect(where(picture, "models")).toEqual(["building", "world"]);
    expect(where(picture, "combat")).toEqual(["fighting"]);
    expect(where(picture, "bugs")).toEqual([]);
  });

  it("stays on the page", () => {
    const p = pictureOf(CIRCLES, tagsOf(19));
    settle(p);
    for (const c of p.circles.values()) {
      expect(c.x - c.r).toBeGreaterThanOrEqual(0);
      expect(c.x + c.r).toBeLessThanOrEqual(p.W);
      expect(c.y - c.r).toBeGreaterThanOrEqual(0);
      expect(c.y + c.r).toBeLessThanOrEqual(p.H);
    }
  });

  it("lays the tags out in the middle when there is no category yet", () => {
    const loose = tagsOf(19).map((c) => ({ ...c, keys: [] }));
    const p = pictureOf([], loose);
    expect(settle(p)).toBe(0);
    const xs = [...p.cells.values()].map((c) => c.x);
    const middle = xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(Math.abs(middle - p.W / 2)).toBeLessThan(80);
  });

  it("holds a category that has nothing in it", () => {
    const p = pictureOf([circle("new", 0.5, 0.5)], []);
    expect(settle(p)).toBe(0);
    expect(p.circles.get("new")!.r).toBeGreaterThan(50);
  });

  it("takes the smaller dots before it gives up, and answers when time is up", () => {
    const tried: number[] = [];
    // Two tags of the same three circles that stand at the far ends of a small page.
    const build = (dot: number, H: number) => {
      tried.push(dot);
      const many = Array.from({ length: 30 }, (_, i) =>
        cell(`tag-number-${i}`, i % 2 ? ["a", "b"] : ["b", "c"], 20, dot),
      );
      const circles = [circle("a", 0, 0), circle("b", 1, 1), circle("c", 0, 1)];
      return pictureOf(circles, many, 400, H);
    };
    const { picture } = fitted(build, 300, () => tried.length >= 3);
    expect(tried).toEqual([22, 19, 16]);
    expect(picture.cells.size).toBe(30);
  });
});

describe("a change in a picture that stands", () => {
  it("puts a tag that got a second category where the two cross", () => {
    const p = pictureOf(CIRCLES, tagsOf(19));
    settle(p);
    p.cells.get("story")!.keys = ["ideas", "players"];
    expect(mend(p)).toBe(0);
    expect(where(p, "story")).toEqual(["ideas", "players"]);
  });

  it("moves the rest only a little", () => {
    const p = pictureOf(CIRCLES, tagsOf(19));
    settle(p);
    const before = new Map([...p.circles.values()].map((c) => [c.key, c.x]));
    p.cells.get("chores")!.keys = ["ideas"];
    expect(mend(p)).toBe(0);
    for (const c of p.circles.values()) {
      expect(Math.abs(c.x - before.get(c.key)!)).toBeLessThan(120);
    }
  });

  it("makes room around a circle in the hand, which stays where the hand is", () => {
    const p = pictureOf(CIRCLES, tagsOf(19));
    settle(p);
    const held = p.circles.get("ideas")!;
    const other = p.circles.get("players")!;
    held.pin = true;
    held.x = other.x + 10;
    held.y = other.y;
    const hand = [held.x, held.y];
    for (let i = 0; i < 400; i++) step(p, { by: 0.8 });
    const far = Math.hypot(held.x - other.x, held.y - other.y);
    expect(far).toBeGreaterThan(held.r + other.r - 5);
    expect([held.x, held.y]).toEqual(hand);
  });

  it("never pushes the tag that is in the hand", () => {
    const p = pictureOf(CIRCLES, tagsOf(19));
    settle(p);
    const held = p.cells.get("combat")!;
    Object.assign(held, { free: true, x: 700, y: 300 });
    for (let i = 0; i < 50; i++) step(p);
    expect([held.x, held.y]).toEqual([700, 300]);
    expect(wrong(p).filter((w) => w.includes("combat"))).toEqual([]);
  });
});

describe("a tag held between two circles", () => {
  const two = (cells: Cell[] = []) => {
    const p = pictureOf([circle("a", 0.3, 0.5), circle("b", 0.7, 0.5)], cells);
    size(p);
    const [a, b] = [...p.circles.values()];
    Object.assign(a, { x: 300, y: 300, r: 100 });
    Object.assign(b, { x: 560, y: 300, r: 100 });
    return p;
  };

  it("has them lean towards each other", () => {
    expect(leanFor(two(), 430, 300, "tag")).toBe(pairOf("a", "b"));
  });

  it("does not when it is deep in one of them, off to the side, or far from the other", () => {
    expect(leanFor(two(), 300, 300, "tag")).toBeNull();
    expect(leanFor(two(), 430, 420, "tag")).toBeNull();
    expect(leanFor(two(), 150, 300, "tag")).toBeNull();
  });

  it("does not when another tag already has them crossing", () => {
    const p = two([cell("other", ["a", "b"])]);
    expect(leanFor(p, 430, 300, "tag")).toBeNull();
    expect(leanFor(p, 430, 300, "other")).toBe(pairOf("a", "b"));
  });

  it("keeps on a little longer once it has begun", () => {
    const p = two();
    expect(leanFor(p, 430, 350, "tag")).toBe(pairOf("a", "b"));
    expect(leanFor(p, 430, 370, "tag")).toBeNull();
    p.lean = pairOf("a", "b");
    expect(leanFor(p, 430, 370, "tag")).toBe(pairOf("a", "b"));
    expect(leanFor(p, 430, 480, "tag")).toBeNull();
  });

  it("brings two apart to cross, so there is a place for it", () => {
    const p = two();
    p.lean = pairOf("a", "b");
    for (let i = 0; i < 200; i++) step(p, { by: 0.8 });
    const [a, b] = [...p.circles.values()];
    expect(circlesAt(p, (a.x + b.x) / 2, (a.y + b.y) / 2)).toEqual(["a", "b"]);
  });
});

describe("the dots in a tag", () => {
  it.each([1, 3, 4, 13, 40])("keeps %i of them inside it", (n) => {
    const c = { ...cell("tag", [], n), x: 200, y: 100 };
    for (let i = 0; i < n; i++) {
      const { x, y, size: s } = dotIn(c, i);
      expect(x).toBeGreaterThanOrEqual(200 - c.hw);
      expect(x + s).toBeLessThanOrEqual(200 + c.hw);
      expect(y).toBeGreaterThanOrEqual(100 - c.hh);
      expect(y + s).toBeLessThanOrEqual(100 + c.hh);
      expect(dotUnder(c, x + s / 2, y + s / 2)).toBe(i);
    }
  });

  it("answers the first place for a point over them", () => {
    const c = { ...cell("tag", [], 13), x: 200, y: 100 };
    expect(dotUnder(c, 200 - c.hw, 100 - c.hh)).toBe(0);
  });
});

it("finds a place for a new circle away from the ones there are", () => {
  const p = pictureOf(CIRCLES, tagsOf(19));
  settle(p);
  const { x, y } = freeSpot(p);
  expect(circlesAt(p, x * p.W, y * p.H)).toEqual([]);
  expect(freeSpot(emptyPicture(1400, 700)).x).toBeCloseTo(0.5, 1);
});
