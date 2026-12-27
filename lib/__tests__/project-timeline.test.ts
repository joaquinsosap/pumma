// What an arrow means, what moves along with a task, and that no two bars of a lane are drawn over each other.
import { describe, expect, it } from "vitest";
import {
  busyDays,
  chainOf,
  closesCircle,
  daysGuessed,
  daysIn,
  daysToFit,
  flipped,
  groupsByArrow,
  inARow,
  laneFlow,
  lineOrder,
  linksOf,
  pushed,
  rowsOf,
  type Link,
  type Span,
} from "@/lib/project-timeline";

const spans = (all: Record<string, [number, number]>) =>
  new Map<string, Span>(
    Object.entries(all).map(([id, [a, b]]) => [id, { a, b }]),
  );
const plain = (moved: Map<string, Span>) =>
  Object.fromEntries([...moved].map(([id, { a, b }]) => [id, [a, b]]));

describe("the days of a task", () => {
  it("count the first one and the last one", () => {
    expect(daysIn({ a: 4, b: 4 })).toBe(1);
    expect(daysIn({ a: 2, b: 4 })).toBe(3);
  });

  it("guesses more days for a long checklist, never more than five", () => {
    expect([0, 3, 4, 9, 40].map(daysGuessed)).toEqual([1, 1, 2, 3, 5]);
  });
});

describe("what moves along", () => {
  const line: Link[] = [
    ["a", "b"],
    ["b", "c"],
  ];

  it("pushes what follows just past the end, and what follows that", () => {
    const all = spans({ a: [0, 4], b: [3, 5], c: [6, 6] });
    expect(plain(pushed(all, line, ["a"]))).toEqual({ b: [5, 7], c: [8, 8] });
  });

  it("leaves alone what already starts later, however far away", () => {
    const all = spans({ a: [0, 4], b: [5, 6], c: [30, 31] });
    expect(pushed(all, line, ["a"]).size).toBe(0);
  });

  it("never pulls anything back", () => {
    const all = spans({ a: [-9, -8], b: [5, 6], c: [7, 7] });
    expect(pushed(all, line, ["a"]).size).toBe(0);
  });

  it("goes by the latest of two that one waits for", () => {
    const all = spans({ a: [0, 2], b: [0, 7], c: [1, 2] });
    const both: Link[] = [
      ["a", "c"],
      ["b", "c"],
    ];
    expect(plain(pushed(all, both, ["a", "b"]))).toEqual({ c: [8, 9] });
  });

  it("does not move what is in the hand itself", () => {
    const all = spans({ a: [0, 4], b: [2, 3], c: [3, 3] });
    expect(plain(pushed(all, line, ["a", "b"]))).toEqual({ c: [4, 4] });
  });

  it("passes over a task with no days", () => {
    expect(pushed(spans({ a: [0, 4], c: [1, 1] }), line, ["a"]).size).toBe(0);
  });
});

describe("arrows", () => {
  const links: Link[] = [
    ["a", "b"],
    ["b", "c"],
    ["x", "c"],
  ];

  it("refuses one that would make a task wait for itself", () => {
    expect(closesCircle(links, "c", "a")).toBe(true);
    expect(closesCircle(links, "a", "a")).toBe(true);
    expect(closesCircle(links, "a", "c")).toBe(false);
  });

  it("lights up what is before and after, not what only shares an end", () => {
    expect([...chainOf("b", links)].sort()).toEqual(["a", "b", "c"]);
    expect([...chainOf("a", links)].sort()).toEqual(["a", "b", "c"]);
    expect([...chainOf("c", links)].sort()).toEqual(["a", "b", "c", "x"]);
  });

  it("ignores one to a task that is not in the project any more", () => {
    const tasks = [
      { id: "a", after: ["gone", "b", "b"] },
      { id: "b", after: [] },
    ];
    expect(linksOf(tasks)).toEqual([["b", "a"]]);
  });

  it("leaves out the one that closes a circle two people made together", () => {
    const tasks = [
      { id: "a", after: ["c"] },
      { id: "b", after: ["a"] },
      { id: "c", after: ["b"] },
    ];
    expect(linksOf(tasks)).toEqual([
      ["c", "a"],
      ["a", "b"],
    ]);
  });

  it("groups what is connected under the task it ends in, the earliest first", () => {
    const all = spans({
      late: [9, 9],
      later: [10, 12],
      a: [0, 1],
      b: [2, 3],
      c: [4, 8],
      x: [1, 1],
      alone: [-5, -5],
    });
    const groups = groupsByArrow(all, [["late", "later"], ...links]);
    expect([...groups.keys()]).toEqual(["c", "later", ""]);
    expect(groups.get("c")!.sort()).toEqual(["a", "b", "c", "x"]);
    expect(groups.get("")).toEqual(["alone"]);
  });
});

describe("bars in rows", () => {
  const bar = (id: string, x0: number, x1: number, row?: number) => ({
    id,
    x0,
    x1,
    row,
  });

  it("never draws two over each other, and leaves no row empty", () => {
    // The same hundred bars on every run.
    let seed = 7;
    const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const bars = Array.from({ length: 100 }, (_, i) => {
      const x0 = next(900);
      return bar(String(i), x0, x0 + 10 + next(160), next(12));
    });
    const { at, n } = rowsOf(bars);
    expect(at.size).toBe(100);
    expect(new Set(at.values()).size).toBe(n);
    for (const p of bars) {
      for (const q of bars) {
        if (p === q || at.get(p.id) !== at.get(q.id)) continue;
        expect(p.x1 + 6 <= q.x0 || q.x1 + 6 <= p.x0).toBe(true);
      }
    }
  });

  it("keeps a bar in the row it had when nothing is in its way", () => {
    const { at } = rowsOf([
      bar("a", 0, 50, 0),
      bar("b", 10, 60, 1),
      bar("c", 80, 90, 1),
    ]);
    expect(Object.fromEntries(at)).toEqual({ a: 0, b: 1, c: 1 });
  });
});

it("counts how many run on each day, by tag", () => {
  const days = busyDays([
    { a: 0, b: 2, key: "ui" },
    { a: 2, b: 2, key: "ui" },
    { a: 2, b: 3, key: "art" },
  ]);
  expect(Object.fromEntries(days.get(2)!)).toEqual({ ui: 2, art: 1 });
  expect(days.get(1)!.get("ui")).toBe(1);
  expect(days.has(4)).toBe(false);
});

describe("the lines of a lane", () => {
  it("go by when they begin, then when they end, then as on the board", () => {
    const bar = (id: string, a: number, b: number, order: number) => ({
      ...{ id, a, b, order },
    });
    const all = [
      bar("last", 4, 4, 0),
      bar("long", 1, 5, 0),
      bar("second", 1, 2, 9),
      bar("first", 1, 2, 3),
    ];
    expect(lineOrder(all).map((x) => x.id)).toEqual([
      ...["first", "second", "long", "last"],
    ]);
  });
});

describe("flipping two that are linked", () => {
  it("swaps who goes first, and both keep their length", () => {
    expect(flipped({ a: 1, b: 3 }, { a: 4, b: 5 })).toEqual([
      { a: 3, b: 5 },
      { a: 1, b: 2 },
    ]);
  });

  it("never has the second begin before the first has ended", () => {
    const [then, first] = flipped({ a: 0, b: 1 }, { a: 1, b: 6 });
    expect(first).toEqual({ a: 0, b: 5 });
    expect(then.a).toBeGreaterThan(first.b);
  });
});

describe("tasks in a row", () => {
  it("moves only the ones that begin too early, and gives days to those with none", () => {
    const row = inARow(
      [
        { id: "a", span: { a: 2, b: 3 }, days: 1 },
        { id: "b", span: { a: 2, b: 2 }, days: 1 },
        { id: "c", span: null, days: 2 },
        { id: "d", span: { a: 20, b: 21 }, days: 1 },
      ],
      0,
    );
    expect(plain(row)).toEqual({
      a: [2, 3],
      b: [4, 4],
      c: [5, 6],
      d: [20, 21],
    });
  });

  it("begins on the given day when the first one has none", () => {
    expect(plain(inARow([{ id: "a", span: null, days: 3 }], 7))).toEqual({
      a: [7, 9],
    });
  });
});

describe("the days that show at first", () => {
  it("reach the last thing planned, but not months of nothing", () => {
    expect(daysToFit([{ a: 1, b: 20 }], 30)).toEqual({ a: -2, b: 32 });
    expect(daysToFit([], null)).toEqual({ a: -2, b: 14 });
    expect(daysToFit([{ a: 1, b: 400 }], null).b).toBe(58);
  });
});

describe("the lanes from top to bottom", () => {
  const lanes = (all: Record<string, [string, number, number][]>) =>
    new Map(
      Object.entries(all).map(([key, list]) => [
        key,
        list.map(([id, a, b]) => ({ id, span: { a, b } })),
      ]),
    );

  it("go by when their work ends", () => {
    const all = lanes({ release: [["r", 1, 19]], story: [["s", 1, 1]] });
    expect(laneFlow(all, [])).toEqual(["story", "release"]);
  });

  it("put a lane under the ones it waits for, so no link goes up", () => {
    const all = lanes({
      economy: [["xp", 4, 6]],
      npcs: [
        ["balance", 1, 3],
        ["heroes", 7, 9],
      ],
    });
    expect(laneFlow(all, [["balance", "xp"]])).toEqual(["npcs", "economy"]);
  });

  it("still puts all of them somewhere when two wait for each other", () => {
    const all = lanes({
      a: [
        ["a1", 1, 1],
        ["a2", 5, 5],
      ],
      b: [["b1", 3, 3]],
      c: [["c1", 9, 9]],
    });
    const links: Link[] = [
      ["a1", "b1"],
      ["b1", "a2"],
      ["a2", "c1"],
    ];
    expect(laneFlow(all, links)).toEqual(["b", "a", "c"]);
  });

  it("puts a lane with nothing on it first, and never loses it", () => {
    expect(laneFlow(lanes({ a: [["x", 1, 2]], b: [] }), [])).toEqual(["b", "a"]);
  });
});
