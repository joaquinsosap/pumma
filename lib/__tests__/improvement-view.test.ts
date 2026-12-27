// What The Daily shows of the improvements, in which order and for how long.
import { describe, expect, it } from "vitest";
import {
  cardsByProject,
  isOnPage,
  pictureAt,
  releaseOf,
  shotsOf,
  sections,
  wasMissed,
  type ForProject,
} from "@/lib/improvements/view";
import type { Improvement } from "@/lib/schemas/improvement";
import { ago, improvement, NOW } from "./improvement-fixture";

const DAY = 24;
const one = (id: string, over: Partial<Improvement>) =>
  improvement({ id, ...over });
const ids = (list: { id: string }[]) => list.map((i) => i.id);

describe("the sections", () => {
  it("puts the one that waited longest first", () => {
    const { waiting } = sections(
      [
        one("new", { createdAt: ago(1) }),
        one("old", { createdAt: ago(50) }),
      ],
      NOW,
    );
    expect(ids(waiting)).toEqual(["old", "new"]);
  });

  it("builds what is being built, then what was sent back, then in the order picked", () => {
    const { tonight } = sections(
      [
        one("second", { state: "picked", pickedAt: ago(2) }),
        one("first", { state: "picked", pickedAt: ago(9) }),
        one("back", { state: "picked", again: true, pickedAt: ago(1) }),
        one("now", { state: "building", pickedAt: ago(3), startedAt: ago(0) }),
      ],
      NOW,
    );
    expect(ids(tonight)).toEqual(["now", "back", "first", "second"]);
  });

  it("shows the latest built and turned down first", () => {
    const { built, refused } = sections(
      [
        one("b1", { state: "built", builtAt: ago(30) }),
        one("b2", { state: "built", builtAt: ago(3) }),
        one("r1", { state: "refused", refusedAt: ago(5) }),
        one("r2", { state: "refused", refusedAt: ago(1) }),
      ],
      NOW,
    );
    expect(ids(built)).toEqual(["b2", "b1"]);
    expect(ids(refused)).toEqual(["r2", "r1"]);
  });
});

describe("the project each is for", () => {
  const place = (id: string, ...tasks: string[]): ForProject => ({
    id,
    title: id,
    color: "#3170c8",
    tasks,
  });
  const garden = place("garden", "t1", "t2");
  const kitchen = place("kitchen", "t3");
  const by = (items: Improvement[], projects: ForProject[]) =>
    cardsByProject(items, projects, NOW).map((g) => [
      g.project?.id ?? null,
      ids(g.items),
    ]);

  it("keeps the ones for a project together, the oldest first, and what has none last", () => {
    const items = [
      one("loose", { createdAt: ago(90) }),
      one("sink", { taskId: "t3", createdAt: ago(80) }),
      one("roses", { taskId: "t2", createdAt: ago(10) }),
      one("fence", { taskId: "t1", createdAt: ago(20) }),
      one("gone", { taskId: "t9", createdAt: ago(5) }),
    ];
    expect(by(items, [garden, kitchen])).toEqual([
      ["garden", ["fence", "roses"]],
      ["kitchen", ["sink"]],
      [null, ["loose", "gone"]],
    ]);
  });

  it("names none when there is nothing to tell apart", () => {
    const items = [
      one("new", { taskId: "t1", createdAt: ago(1) }),
      one("loose", { createdAt: ago(50) }),
    ];
    expect(by(items, [garden])).toEqual([[null, ["loose", "new"]]]);
    // The other project has nothing left to answer.
    const built = one("sink", { taskId: "t3", state: "built", builtAt: ago(1) });
    expect(by([...items, built], [garden, kitchen])).toEqual([
      [null, ["loose", "new"]],
    ]);
    expect(by([], [])).toEqual([[null, []]]);
  });

  it("leaves an answered one where it was read, until it is being built", () => {
    const sink = { taskId: "t3", createdAt: ago(80), pickedAt: ago(1) };
    const items = (over: Partial<Improvement>) => [
      one("fence", { taskId: "t1", createdAt: ago(20) }),
      one("roses", { taskId: "t2", createdAt: ago(10), state: "refused", refusedAt: ago(1) }),
      one("sink", { ...sink, ...over }),
    ];
    expect(by(items({ state: "picked" }), [garden, kitchen])).toEqual([
      ["garden", ["fence", "roses"]],
      ["kitchen", ["sink"]],
    ]);
    const now = items({ state: "building", startedAt: ago(0) });
    expect(by(now, [garden, kitchen])).toEqual([[null, ["fence", "roses"]]]);
  });
});

describe("how long each stays", () => {
  const built = (over: Partial<Improvement>) =>
    isOnPage(improvement({ state: "built", ...over }), NOW);
  const refused = (hours: number) =>
    isOnPage(improvement({ state: "refused", refusedAt: ago(hours) }), NOW);

  it("a built one for a week, or until they say it is good", () => {
    expect(built({ builtAt: ago(7 * DAY - 1) })).toBe(true);
    expect(built({ builtAt: ago(7 * DAY + 1) })).toBe(false);
    expect(built({ builtAt: ago(1), seenAt: ago(0) })).toBe(false);
  });

  it("a turned down one for a day, for a change of mind", () => {
    expect(refused(23)).toBe(true);
    expect(refused(25)).toBe(false);
  });

  it("one that waits or was picked, as long as it takes", () => {
    for (const state of ["waiting", "picked", "building"] as const) {
      const old = improvement({ state, createdAt: ago(400 * DAY) });
      expect(isOnPage(old, NOW), state).toBe(true);
    }
  });
});

describe("whether it is out", () => {
  it("tells a copy that has it from one that waits for a release", () => {
    expect(releaseOf({ pushedAt: ago(5) }, ago(1))).toBe("live");
    expect(releaseOf({ pushedAt: ago(1) }, ago(5))).toBe("next");
  });

  it("claims nothing it can't know", () => {
    // Not a change to PUMMA.
    expect(releaseOf({ pushedAt: null }, ago(1))).toBeNull();
    // A copy that does not know when it was made.
    expect(releaseOf({ pushedAt: ago(5) }, null)).toBe("next");
  });
});

describe("a night nobody came", () => {
  const picked = (hours: number, over: Partial<Improvement> = {}) => [
    improvement({ state: "picked", pickedAt: ago(hours), ...over }),
  ];

  it("is said once a whole night went by since the pick", () => {
    expect(wasMissed({ items: picked(31), lastRead: ago(40) }, NOW)).toBe(true);
    expect(wasMissed({ items: picked(31), lastRead: null }, NOW)).toBe(true);
    expect(wasMissed({ items: picked(20), lastRead: null }, NOW)).toBe(false);
  });

  it("is not said when they came, or left a reason", () => {
    expect(wasMissed({ items: picked(31), lastRead: ago(10) }, NOW)).toBe(false);
    const held = picked(31, { note: "The tests failed." });
    expect(wasMissed({ items: held, lastRead: null }, NOW)).toBe(false);
    expect(wasMissed({ items: [improvement()], lastRead: null }, NOW)).toBe(
      false,
    );
  });
});

describe("the picture for a place", () => {
  const at = (id: string, still: boolean) => ({
    id,
    slot: "a" as const,
    still,
    w: 800,
    h: 450,
    bytes: 9,
  });

  it("comes with its still when it moves", () => {
    const pictures = [at("moving", false), at("quiet", true)];
    expect(pictureAt({ pictures }, "a")).toEqual({
      src: "/api/improvements/pictures/moving",
      still: "/api/improvements/pictures/quiet",
      w: 800,
      h: 450,
    });
  });

  it("is the still alone while the other is on its way, and nothing without either", () => {
    const pictures = [at("quiet", true)];
    expect(pictureAt({ pictures }, "a")).toMatchObject({
      src: "/api/improvements/pictures/quiet",
      still: null,
    });
    expect(pictureAt({ pictures }, "b")).toBeNull();
  });
});

describe("the pictures to flip through", () => {
  const pictures = (["now", "a", "b", "after"] as const).map((slot) => ({
    id: slot,
    slot,
    still: false,
    w: 800,
    h: 450,
    bytes: 9,
  }));
  const labels = (over: Partial<Improvement>) =>
    shotsOf(improvement({ pictures, ...over })).map((s) => s.label);

  it("start with how it is, then each way to do it", () => {
    expect(labels({})).toEqual(["Now", "A", "B"]);
    expect(labels({ options: [] })).toEqual(["Now", "New"]);
    expect(shotsOf(improvement({ pictures }))[1].line).toBe(
      "Every morning. At seven, all of them.",
    );
  });

  it("leave out a place with no picture", () => {
    expect(labels({ pictures: [pictures[2]] })).toEqual(["B"]);
    expect(labels({ pictures: [] })).toEqual([]);
  });

  it("are before and after once it is built", () => {
    expect(labels({ state: "built", pick: 1 })).toEqual(["Before", "After"]);
  });

  it("never call the plan the result", () => {
    const plans = pictures.slice(0, 3);
    const shots = shotsOf(
      improvement({ pictures: plans, state: "built", pick: 1 }),
    );
    expect(shots.map((s) => [s.label, s.slot])).toEqual([
      ["Before", "now"],
      ["Plan", "b"],
    ]);
    // Their own words were built, so no plan shows it.
    expect(labels({ pictures: plans, state: "built", words: "Pink" })).toEqual([
      "Before",
    ]);
  });
});
