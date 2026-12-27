// The circles of a project's Venn: that they are circles which cross, and that a dot stands where its tags say.
import { describe, expect, it } from "vitest";
import {
  circlesFor,
  circlesIn,
  depthOf,
  dotsIn,
  regionAt,
  regionOf,
} from "@/lib/project-venn";

describe("the circles", () => {
  it("cross each other and stay inside the page, at any size", () => {
    for (const [w, h] of [
      [1100, 760],
      [700, 900],
      [360, 420],
    ]) {
      for (const n of [1, 2, 3]) {
        const circles = circlesIn(n, w, h, 40);
        expect(circles).toHaveLength(n);
        for (const { x, y, r } of circles) {
          expect(x - r).toBeGreaterThanOrEqual(-0.01);
          expect(x + r).toBeLessThanOrEqual(w + 0.01);
          expect(y - r).toBeGreaterThanOrEqual(39.9);
          expect(y + r).toBeLessThanOrEqual(h - 39.9);
        }
        const middle = {
          x: circles.reduce((s, c) => s + c.x, 0) / n,
          y: circles.reduce((s, c) => s + c.y, 0) / n,
        };
        expect(regionAt(circles, middle)).toBe(2 ** n - 1);
      }
    }
  });
});

describe("where a task belongs", () => {
  it("is in every circle whose tag it has", () => {
    const circles = ["combat", "map", "idea"];
    expect(regionOf(["idea", "combat", "ui"], circles)).toBe(0b101);
    expect(regionOf(["ui"], circles)).toBe(0);
    expect(depthOf(0b101)).toBe(2);
  });
});

describe("the dots", () => {
  const circles = circlesIn(3, 900, 700, 40);

  it("each stand in the region they were asked for, and none on another", () => {
    const counts = new Map([1, 2, 3, 4, 5, 6, 7].map((r) => [r, r * 3]));
    const { at, pitch } = dotsIn(circles, counts);
    const all = [...at].flatMap(([region, places]) => {
      expect(places).toHaveLength(region * 3);
      for (const p of places) expect(regionAt(circles, p)).toBe(region);
      return places;
    });
    all.forEach((p, i) => {
      for (const q of all.slice(i + 1)) {
        // Regions have their own honeycomb, so across an edge the room to it is what keeps them apart.
        expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThan(pitch * 0.9);
      }
    });
  });

  it("get smaller when there are more of them", () => {
    const few = dotsIn(circles, new Map([[7, 3]])).pitch;
    const many = dotsIn(circles, new Map([[7, 90]])).pitch;
    expect(many).toBeLessThan(few);
  });

  it("are all there when no size is small enough", () => {
    const { at } = dotsIn(circlesIn(3, 200, 200, 10), new Map([[7, 500]]));
    expect(at.get(7)).toHaveLength(500);
  });

  it("leave the ones in no circle out", () => {
    expect(dotsIn(circles, new Map([[0, 5]])).at.size).toBe(0);
  });
});

describe("the circles to begin with", () => {
  const times = (n: number, ...tags: string[]) =>
    Array.from({ length: n }, () => tags);

  it("are the tags that have tasks in common and tasks of their own", () => {
    const cards = [
      ...times(9, "farm"),
      ...times(4, "combat", "idea"),
      ...times(4, "combat"),
      ...times(4, "idea"),
      ...times(2, "map", "idea"),
      ...times(2, "map"),
    ];
    expect(circlesFor(cards, {})).toEqual(["idea", "combat", "map"]);
  });

  it("are never a tag that is on nearly everything", () => {
    const cards = [...times(5, "v1", "map"), ...times(5, "v1", "idea")];
    expect(circlesFor(cards, { v1: 2 })).toEqual(["map", "idea"]);
  });

  it("are the two biggest when nothing crosses, and none without tags", () => {
    expect(circlesFor([["a"], ["a"], ["b"]], {})).toEqual(["a", "b"]);
    expect(circlesFor([[], []], {})).toEqual([]);
  });
});
