import { describe, expect, it } from "vitest";
import { asking, isKnown, smallIn, togetherOf } from "@/lib/daily-review/known";
import { aRow, aTask, id } from "./daily-review-fixture";

const task = aTask({ id: id(1) });
const there = new Map([[task.id, task]]);
const none = new Map<string, unknown>();
const known = aRow({ id: "w:00000001", asks: false, cards: [id(1)] });
const small = aRow({ id: "w:00000002", small: true, projectId: id(100) });

describe("work that needs no answer", () => {
  it("is known while one of its tasks is still there", () => {
    expect(isKnown(known, there)).toBe(true);
    expect(isKnown({ ...known, cards: [id(9), id(1)] }, there)).toBe(true);
  });

  it("is asked about once all its tasks are deleted, so it is never lost", () => {
    expect(isKnown(known, none)).toBe(false);
    expect(asking([known], none)).toEqual([known]);
  });

  it("stays quiet with no task at all when it was left out before", () => {
    expect(isKnown({ ...known, cards: [] }, none)).toBe(true);
  });

  it("is a question again as soon as somebody answers or rewrites it", () => {
    expect(isKnown({ ...known, pick: "add_done" }, there)).toBe(false);
    expect(isKnown({ ...known, edited: true }, there)).toBe(false);
  });
});

describe("small things", () => {
  it("wait apart and are not asked one by one", () => {
    const plain = aRow({ id: "w:00000003" });
    expect(smallIn([small, plain])).toEqual([small]);
    expect(asking([small, plain], none)).toEqual([plain]);
  });

  it("leave the group when one is answered by itself", () => {
    const own = { ...small, pick: "add_done" as const };
    expect(smallIn([own])).toEqual([]);
    expect(asking([own], none)).toEqual([own]);
  });

  it("are on the page once: under the line that saves them, and back when it goes", () => {
    const line = aRow({ id: `m:${id(5)}`, gathers: [small.id] });
    expect(smallIn([small, line])).toEqual([]);
    expect(asking([small, line], none)).toEqual([line]);
    expect(smallIn([small])).toEqual([small]);
  });

  it("go together under their project only when they share it", () => {
    const other = { ...small, id: "w:00000004" };
    expect(togetherOf([small, other])).toEqual({
      gathers: [small.id, other.id],
      projectId: id(100),
    });
    expect(
      togetherOf([small, { ...other, projectId: id(101) }]).projectId,
    ).toBeNull();
  });
});
