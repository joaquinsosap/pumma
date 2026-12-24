// What a project's page is divided by, and what a move on it changes.
import { describe, expect, it } from "vitest";
import {
  boxOf,
  boxOrder,
  boxTagIds,
  labelsOf,
  ordersAt,
  relabel,
  takenBack,
  TO_SORT,
  withChanges,
  withLabels,
  type Card,
} from "@/lib/project-map";

const hand = { id: "p1", ticketUrl: null };
const jira = { id: "p1", ticketUrl: "https://jira.example.com/browse/AB-1" };

const tags = [
  { id: "personal", name: "personal" },
  { id: "own", name: "game", projectId: "p1", isProjectPrimary: true },
  { id: "extra", name: "gamedev", projectId: "p1" },
  { id: "bug", name: "bug" },
  { id: "idea", name: "idea" },
  { id: "away", name: "other", projectId: "p2" },
];

describe("which tags make a box", () => {
  it("leaves out what every task of the project carries", () => {
    expect([...boxTagIds(tags, hand)]).toEqual(["bug", "idea"]);
  });

  it("keeps a Jira project's epics, which tell its tasks apart", () => {
    expect([...boxTagIds(tags, jira)]).toEqual(["extra", "bug", "idea"]);
  });

  it("keeps the project's tags for a guest, who has no others there", () => {
    const seen = [
      { id: "mine", name: "game", projectId: "p1", joined: true },
      { id: "extra", name: "bugs", projectId: "p1", shared: true },
    ];
    expect([...boxTagIds(seen, hand)]).toEqual(["extra"]);
  });
});

describe("the box a card stands in", () => {
  const boxes = boxTagIds(tags, hand);
  const card = (tagIds: string[]) => ({
    labels: labelsOf(tagIds, boxes),
    status: "doing",
    priority: "high",
  });

  it("is its first tag that makes one", () => {
    expect(boxOf(card(["personal", "own", "idea", "bug"]), "tag")).toBe("idea");
  });

  it("is To sort when no tag does", () => {
    expect(boxOf(card(["personal", "own"]), "tag")).toBe(TO_SORT);
  });

  it("follows the step or the priority when divided by those", () => {
    expect(boxOf(card(["bug"]), "step")).toBe("doing");
    expect(boxOf(card(["bug"]), "prio")).toBe("high");
  });
});

describe("a card put in another box", () => {
  const boxes = boxTagIds(tags, hand);

  it("trades the tag it stood in and keeps the rest", () => {
    expect(relabel(["bug", "sound"], "idea")).toEqual(["idea", "sound"]);
  });

  it("never carries a tag twice", () => {
    expect(relabel(["bug", "idea"], "idea")).toEqual(["idea"]);
  });

  it("drops them all in To sort", () => {
    expect(relabel(["bug", "idea"], TO_SORT)).toEqual([]);
  });

  it("keeps its project and its side of life, whatever is asked", () => {
    const had = ["personal", "bug", "own"];
    expect(withLabels(had, [], boxes)).toEqual(["personal", "own"]);
    expect(withLabels(had, ["idea", "away", "nothing"], boxes)).toEqual([
      "personal",
      "own",
      "idea",
    ]);
  });

  it("changes nothing when its labels are the same", () => {
    const had = ["bug", "own", "idea"];
    expect(withLabels(had, ["bug", "idea"], boxes)).toBe(had);
    expect(withLabels(had, ["idea", "bug"], boxes)).toEqual([
      "own",
      "idea",
      "bug",
    ]);
  });
});

describe("the order of the boxes", () => {
  it("is the one made by hand, then the fullest first", () => {
    const open = new Map([
      ["bug", 3],
      ["idea", 9],
      ["art", 5],
    ]);
    expect(boxOrder(["bug", "idea", "art"], ["bug", "gone"], open)).toEqual([
      "bug",
      "idea",
      "art",
    ]);
    expect(boxOrder(["bug", "idea", "art"], [], open)).toEqual([
      "idea",
      "art",
      "bug",
    ]);
  });
});

describe("the numbers a drop writes", () => {
  const card = (id: string, order: number) => ({ id, order });
  const box = [card("a", 10), card("b", 20), card("c", 30)];

  /** The ids top to bottom once the numbers are written. */
  const after = (
    others: { id: string; order: number }[],
    moved: { id: string; order: number }[],
    changes: Map<string, number>,
  ) =>
    [...others, ...moved]
      .map((c) => ({ ...c, order: changes.get(c.id) ?? c.order }))
      .sort((p, q) => p.order - q.order)
      .map((c) => c.id);

  it("changes only the card that moved", () => {
    const moved = [card("x", 99)];
    for (const at of [0, 1, 2, 3]) {
      const changes = ordersAt(box, moved, at);
      expect([...changes.keys()].filter((id) => id !== "x")).toEqual([]);
      const ids = ["a", "b", "c"];
      ids.splice(at, 0, "x");
      expect(after(box, moved, changes)).toEqual(ids);
    }
  });

  it("writes nothing for a card that already fits there", () => {
    expect(ordersAt(box, [card("x", 25)], 2).size).toBe(0);
    expect(ordersAt([], [card("x", 5)], 0).size).toBe(0);
  });

  it("keeps several in the order they were carried", () => {
    const moved = [card("x", 99), card("y", 1)];
    expect(after(box, moved, ordersAt(box, moved, 1))).toEqual([
      "a",
      "x",
      "y",
      "b",
      "c",
    ]);
    expect(after([], moved, ordersAt([], moved, 0))).toEqual(["x", "y"]);
  });

  it("counts the box again when two neighbours share a number", () => {
    const same = [card("a", 7), card("b", 7), card("c", 7)];
    const moved = [card("x", 0)];
    expect(after(same, moved, ordersAt(same, moved, 1))).toEqual([
      "a",
      "x",
      "b",
      "c",
    ]);
  });

  it("still finds its place after a thousand drops on the same spot", () => {
    // New cards carry the time they were made, a big number with few decimals to spare.
    const now = Date.parse("2026-12-23T12:00:00Z");
    let list = [card("top", -now), card("low", -now + 1)];
    for (let i = 0; i < 1000; i++) {
      const moved = [card(`m${i}`, 0)];
      const changes = ordersAt(list, moved, 1);
      list = [list[0], ...moved, ...list.slice(1)].map((c) => ({
        ...c,
        order: changes.get(c.id) ?? c.order,
      }));
      const inOrder = list.every((c, n) => !n || c.order > list[n - 1].order);
      expect(inOrder).toBe(true);
    }
  });
});

describe("taking a change back", () => {
  const card: Card = {
    id: "a",
    order: 3,
    status: "todo",
    priority: "med",
    due: "2026-12-24T09:30",
    start: null,
    end: null,
    after: ["z"],
    completedAt: null,
    labels: ["bug", "idea"],
  };

  it("puts the days of work back with the step, which can give it a start", () => {
    expect(takenBack(card, { id: "a", status: "doing" })).toEqual({
      id: "a",
      status: "todo",
      start: null,
      end: null,
    });
  });

  it("holds the changed fields as they were, and no others", () => {
    const change = { id: "a", labels: ["idea"], order: 1.5 };
    expect(takenBack(card, change)).toEqual({
      id: "a",
      labels: ["bug", "idea"],
      order: 3,
    });
  });

  it("brings a day back when it was taken off", () => {
    expect(takenBack(card, { id: "a", due: null })).toEqual({
      id: "a",
      due: "2026-12-24T09:30",
    });
  });

  it("finishes a card again on the day it had been finished", () => {
    const done: Card = { ...card, status: "done", completedAt: "2026-12-20" };
    expect(takenBack(done, { id: "a", status: "todo" })).toEqual({
      id: "a",
      status: "done",
      start: null,
      end: null,
      completedAt: "2026-12-20",
    });
    expect(takenBack(card, { id: "a", status: "done" })).toEqual({
      id: "a",
      status: "todo",
      start: null,
      end: null,
    });
  });

  it("made after the change gives the card back whole", () => {
    const change = { id: "a", priority: "high", due: null, order: 9 } as const;
    const [changed] = withChanges([card], [change]);
    expect(changed).toMatchObject({ priority: "high", due: null, order: 9 });
    expect(withChanges([changed], [takenBack(card, change)])).toEqual([card]);
  });

  it("leaves the other cards the same objects", () => {
    const other: Card = { ...card, id: "b" };
    expect(withChanges([card, other], [{ id: "a", order: 1 }])[1]).toBe(other);
  });
});
