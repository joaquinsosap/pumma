import { describe, expect, it } from "vitest";
import {
  keyOf,
  land,
  markOf,
  rowIdOf,
  type Suggestion,
} from "@/lib/daily-review/intake";
import type { ReviewRow } from "@/lib/schemas/daily-review";
import { id } from "./daily-review-fixture";

const S1 = "1".repeat(24);
const S2 = "2".repeat(24);
const base: Suggestion = {
  key: "0f0f0f0f",
  taskId: null,
  title: "Write the watering guide",
  why: "Two sessions on it",
  projectId: id(100),
  tagIds: [],
  likely: "done",
  likelyTicks: [],
};
const s = (over: Partial<Suggestion> = {}): Suggestion => ({ ...base, ...over });
const first = (over: Partial<ReviewRow> = {}): ReviewRow[] => {
  const [row] = land([], s(), S1).rows;
  return [{ ...row, ...over }];
};

describe("a suggestion that is new", () => {
  it("comes in unanswered, with how it looks kept as a hint", () => {
    const { rows, landed } = land([], s({ taskId: id(1) }), S1);
    expect(landed).toBe("added");
    expect(rows[0]).toMatchObject({
      id: rowIdOf(base.key),
      kind: "match",
      likely: "done",
      pick: null,
      state: "open",
      changed: false,
    });
    expect(keyOf(rows[0])).toBe(base.key);
  });

  it("is put aside when another line already asks about that task", () => {
    const { rows } = land([], s({ taskId: id(1) }), S1);
    const again = land(rows, s({ key: "0a0a0a0a", taskId: id(1) }), S2);
    expect(again).toEqual({ rows, landed: "kept" });
  });
});

describe("the same draft sent again", () => {
  it("changes nothing, so a retry is safe", () => {
    const rows = first({ pick: "add_done" });
    const again = land(rows, s(), S2);
    expect(again.landed).toBe("unchanged");
    expect(again.rows).toBe(rows);
  });

  it("takes a better explanation without asking again", () => {
    const { rows, landed } = land(
      first({ pick: "add_done" }),
      s({ why: "Three sessions on it" }),
      S2,
    );
    expect(landed).toBe("unchanged");
    expect(rows[0]).toMatchObject({
      why: "Three sessions on it",
      pick: "add_done",
      stamp: S1,
    });
  });
});

describe("what is said around a suggestion", () => {
  const more = {
    said: "Wrote the guide. It is on the site.",
    cards: [id(1)],
    asks: false,
    maybeTaskId: id(2),
    small: true,
  };

  it("is kept with the line, and an older helper can leave it out", () => {
    expect(land([], s(more), S1).rows[0]).toMatchObject(more);
    expect(first()[0]).toMatchObject({ said: "", cards: [], asks: true });
  });

  it("changes without taking an answer back", () => {
    const { rows, landed } = land(first({ pick: "add_done" }), s(more), S2);
    expect(landed).toBe("unchanged");
    expect(rows[0]).toMatchObject({ ...more, pick: "add_done", stamp: S1 });
  });
});

describe("a suggestion that comes back different", () => {
  const other = s({ title: "Write the pruning guide", likely: "open" });

  it("replaces a line nobody touched, quietly", () => {
    const { rows, landed } = land(first(), other, S2);
    expect(landed).toBe("updated");
    expect(rows[0]).toMatchObject({
      title: "Write the pruning guide",
      likely: "open",
      stamp: S2,
      changed: false,
    });
  });

  it("asks an answered line again", () => {
    const { rows } = land(first({ pick: "add_done" }), other, S2);
    expect(rows[0]).toMatchObject({ pick: null, changed: true, stamp: S2 });
  });

  it("keeps the person's own words, and asks again", () => {
    const { rows } = land(
      first({ title: "Watering, part one", edited: true, pick: "add_done" }),
      other,
      S2,
    );
    expect(rows[0]).toMatchObject({
      title: "Watering, part one",
      edited: true,
      pick: null,
      changed: true,
    });
  });

  it.each(["skip", "wrong"] as const)("never brings back a %s", (pick) => {
    const { rows, landed } = land(first({ pick }), other, S2);
    expect(landed).toBe("kept");
    expect(rows[0]).toMatchObject({ pick, title: base.title, changed: false });
  });

  it.each(["saved", "saving"] as const)("leaves a %s line alone", (state) => {
    const rows = first({ state, pick: "add_done" });
    expect(land(rows, other, S2)).toEqual({ rows, landed: "kept" });
  });

  it("opens a failed line again, and keeps the id its task would get", () => {
    const { rows } = land(
      first({ state: "failed", pick: "add_done", problem: "No", opId: id(9) }),
      other,
      S2,
    );
    expect(rows[0]).toMatchObject({ state: "open", problem: "", opId: id(9) });
  });
});

describe("the fingerprint", () => {
  it("does not depend on the order of tags or checklist items", () => {
    expect(markOf(s({ tagIds: ["a", "b"], likelyTicks: ["1", "2"] }))).toBe(
      markOf(s({ tagIds: ["b", "a"], likelyTicks: ["2", "1"] })),
    );
  });

  it.each([
    ["the task", { taskId: id(1) }],
    ["the title", { title: "x" }],
    ["the project", { projectId: null }],
    ["the tags", { tagIds: ["a"] }],
    ["how it looks", { likely: "open" as const }],
    ["the checklist", { likelyTicks: ["1"] }],
  ])("changes with %s", (_what, over) => {
    expect(markOf(s(over))).not.toBe(markOf(s()));
  });
});
