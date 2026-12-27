// What a project's page is divided by, and what a move on it changes.
import { describe, expect, it } from "vitest";
import {
  apart,
  boxOf,
  boxOrder,
  boxTagIds,
  labelsOf,
  mainTags,
  ordersAt,
  relabel,
  sortLabels,
  tagRanks,
  takenBack,
  TO_SORT,
  withChanges,
  withHidden,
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
    rest: [],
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

describe("which tag claims a task", () => {
  const known = [
    { id: "v1", name: "v1" },
    { id: "bug", name: "Bug" },
    { id: "combat", name: "combat" },
    { id: "all", name: "launch" },
  ];
  const cards = Array.from({ length: 10 }, (_, i) => ({
    status: "todo",
    labels: i < 8 ? ["all", "v1", "combat"] : ["bug"],
  }));

  it("is what it is about, then the kind of work, then a tag that is on nearly all", () => {
    const ranks = tagRanks(known, cards.slice(0, 3));
    expect(sortLabels(["v1", "bug", "combat"], ranks, null).labels[0]).toBe(
      "combat",
    );
    const many = tagRanks(known, cards);
    expect(sortLabels(["all", "bug"], many, null).labels).toEqual([
      "bug",
      "all",
    ]);
  });

  it("does not call a tag common because of tasks that are done", () => {
    const done = cards.map((c, i) => (i < 8 ? { ...c, status: "done" } : c));
    expect(tagRanks(known, done).all).toBeUndefined();
  });

  it("keeps the tags nobody picked apart, so a save can put them back", () => {
    expect(sortLabels(["v1", "bug", "combat"], {}, new Set(["bug"]))).toEqual({
      labels: ["bug"],
      rest: ["v1", "combat"],
    });
  });

  it("leaves a task in the lane it was put in", () => {
    const ranks = { v1: 1, bug: 1 };
    // "combat" would claim it back from "bug", so it goes.
    expect(relabel(["ui", "combat", "v1"], "bug", ranks)).toEqual([
      "bug",
      "v1",
    ]);
    expect(relabel(["ui", "combat", "v1"], "map", ranks)).toEqual([
      "map",
      "combat",
      "v1",
    ]);
  });
});

describe("the main tags, which decide what shows", () => {
  const all = [
    { id: "b", name: "v10" },
    { id: "a", name: "v2" },
    { id: "c", name: "v1" },
    { id: "d", name: "combat" },
  ];
  const cards = [
    { labels: ["a", "d"], status: "todo" },
    { labels: ["b"], status: "doing" },
    { labels: ["c"], status: "done" },
  ];

  it("are the releases with something open, the first one first", () => {
    expect(mainTags(all, cards)).toEqual(["a", "b"]);
  });

  it("are the ones somebody picked, as they picked them", () => {
    expect(mainTags(all, cards, ["d", "a"])).toEqual(["d", "a"]);
  });

  it("goes back to the releases once the picked ones are gone", () => {
    expect(mainTags(all, cards, ["deleted"])).toEqual(["a", "b"]);
  });

  it("never say where a card stands, and are kept for the save", () => {
    expect(sortLabels(["v1", "combat"], {}, null, new Set(["v1"]))).toEqual({
      labels: ["combat"],
      rest: ["v1"],
    });
    expect(sortLabels(["v1"], {}, null, new Set(["v1"]))).toEqual({
      labels: [],
      rest: ["v1"],
    });
  });
});

describe("a link to a card that is not on the page", () => {
  const cards = [
    { id: "x", after: ["here", "away", "deleted"] },
    { id: "here", after: [] },
    { id: "away", after: [] },
  ];
  const shown = new Set(["x", "here"]);

  it("stays when the others change", () => {
    expect(withHidden([{ id: "x", after: [] }], cards, shown)).toEqual([
      { id: "x", after: ["away"] },
    ]);
  });

  it("is not added twice, nor to a change that leaves the links alone", () => {
    const changes = [{ id: "x", after: ["away"] }, { id: "x", start: null }];
    expect(withHidden(changes, cards, shown)).toEqual(changes);
  });
});

describe("colours that can be told apart", () => {
  const blue = "oklch(0.58 0.14 245)";
  const red = "oklch(0.64 0.18 25)";

  it("leaves tags that already differ alone", () => {
    const two = [
      { id: "a", color: blue },
      { id: "b", color: red },
    ];
    expect(apart(two)).toEqual(two);
  });

  it("gives another one to a tag that looks like one before it", () => {
    const [a, b, c] = apart([
      { id: "a", color: blue },
      { id: "b", color: "oklch(0.57 0.14 250)" },
      { id: "c", color: red },
    ]);
    expect([a.color, c.color]).toEqual([blue, red]);
    expect(b.color).not.toBe("oklch(0.57 0.14 250)");
  });

  it("gives twelve tags of one colour twelve colours", () => {
    const many = Array.from({ length: 12 }, (_, i) => ({
      id: String(i),
      color: blue,
    }));
    expect(new Set(apart(many).map((t) => t.color)).size).toBe(12);
  });

  it("never touches a colour it can't read", () => {
    const odd = [
      { id: "a", color: "#123456" },
      { id: "b", color: "tomato" },
    ];
    expect(apart(odd)).toEqual(odd);
  });
});
