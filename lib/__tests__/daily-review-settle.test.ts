import { describe, expect, it } from "vitest";
import { SAVE_MS, settled } from "@/lib/daily-review/settle";
import type { Task } from "@/lib/schemas";
import type { ReviewRow } from "@/lib/schemas/daily-review";
import { DAY, NOW, TODAY, aRow, aTask, id } from "./daily-review-fixture";

const LATER = new Date(Date.parse(NOW) + SAVE_MS).toISOString();
const saving = (over: Partial<ReviewRow>) =>
  aRow({
    kind: "due",
    taskId: id(1),
    state: "saving",
    opId: id(9),
    triedAt: NOW,
    seen: { status: "todo", due: DAY, updatedAt: null },
    ...over,
  });
const end = (row: ReviewRow, tasks: Task[], now = LATER) =>
  settled(row, new Map(tasks.map((t) => [t.id, t])), now);

describe("a save that never said how it ended", () => {
  it("is left alone while it may still be running", () => {
    const row = saving({ pick: "done" });
    const soon = new Date(Date.parse(NOW) + SAVE_MS - 1).toISOString();
    expect(end(row, [aTask({ status: "done" })], soon)).toBe(row);
  });

  it("is saved when the tasks show it", () => {
    expect(
      end(saving({ pick: "done" }), [aTask({ status: "done" })]),
    ).toMatchObject({ state: "saved", result: "done", dueBefore: DAY });
    expect(
      end(saving({ pick: "move", to: "today", dueAfter: TODAY }), [
        aTask({ due: TODAY }),
      ]),
    ).toMatchObject({ state: "saved", result: "moved", dueAfter: TODAY });
    expect(
      end(saving({ kind: "new", taskId: null, pick: "add_done" }), [
        aTask({ id: id(9) }),
      ]),
    ).toMatchObject({ state: "saved", result: "added", taskId: id(9) });
  });

  it("is offered again when they don't, never done again on its own", () => {
    const failed = {
      state: "failed",
      problem: "This did not get saved. Apply it again.",
    };
    expect(end(saving({ pick: "done" }), [aTask()])).toMatchObject(failed);
    expect(end(saving({ pick: "done" }), [])).toMatchObject(failed);
    expect(
      end(saving({ pick: "move", to: "today", dueAfter: TODAY }), [
        aTask({ due: DAY }),
      ]),
    ).toMatchObject(failed);
    expect(
      end(saving({ kind: "new", taskId: null, pick: "add_done" }), []),
    ).toMatchObject(failed);
  });

  it("is not saved while one of its checklist items is still open", () => {
    const subtasks = [
      { id: "s1", title: "Build", done: true },
      { id: "s2", title: "Test", done: false },
    ];
    const row = (ticks: string[]) => saving({ pick: "still_open", ticks });
    expect(end(row(["s1"]), [aTask({ subtasks })])).toMatchObject({
      state: "saved",
      result: "ticked",
    });
    expect(end(row(["s1", "s2"]), [aTask({ subtasks })]).state).toBe("failed");
    // Deleted meanwhile: nothing is left to tick.
    expect(end(row(["s1", "gone"]), [aTask({ subtasks })]).state).toBe("saved");
  });
});

describe("a new task that is there after all", () => {
  it("counts as made, whatever was said at the time", () => {
    const row = aRow({ state: "failed", pick: "add_done", opId: id(9) });
    expect(end(row, [aTask({ id: id(9) })], NOW)).toMatchObject({
      state: "saved",
      result: "added",
      taskId: id(9),
    });
  });

  it("does not touch rows with nothing to settle", () => {
    const open = aRow({ pick: "add_done" });
    expect(end(open, [aTask()])).toBe(open);
    const saved = aRow({ state: "saved", opId: id(9), result: "added" });
    expect(end(saved, [])).toBe(saved);
  });
});
