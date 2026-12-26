import { describe, expect, it } from "vitest";
import {
  PICKS,
  answerRefusal,
  leftOf,
  movedOn,
  standing,
  withAnswer,
  writes,
} from "@/lib/daily-review/answer";
import type { Task, TaskSharing } from "@/lib/schemas";
import type { ReviewRow } from "@/lib/schemas/daily-review";
import { DAY, TODAY, aRow, aTask, id } from "./daily-review-fixture";

const answer = (
  pick: ReviewRow["pick"],
  over: { to?: string | null; ticks?: string[] } = {},
) => ({ pick, to: null, ticks: [], ...over });
const due = aRow({ id: `t:${id(1)}`, kind: "due", taskId: id(1) });
const match = aRow({ kind: "match", taskId: id(1) });
const refuse = (
  row: ReviewRow,
  a: ReturnType<typeof answer>,
  task: Task | null = aTask({ due: DAY }),
  lock: string | null = null,
) => answerRefusal(row, a, task, TODAY, lock);
const guest: TaskSharing = {
  owner: "Olga",
  by: null,
  mine: false,
  edit: true,
  tick: true,
  remove: false,
};

describe("which answers change a task", () => {
  it.each([
    ["done", {}, true],
    ["add_done", {}, true],
    ["add_open", {}, true],
    ["move", { to: "today" }, true],
    ["still_open", {}, false],
    ["still_open", { ticks: ["s1"] }, true],
    ["still_open", { to: "today" }, true],
    ["wrong", {}, false],
    ["skip", {}, false],
    ["leave", {}, false],
    [null, {}, false],
  ] as const)("%s %j: %s", (pick, over, expected) => {
    expect(writes({ ...aRow(), pick, ...over } as ReviewRow)).toBe(expected);
  });
});

describe("what can be answered", () => {
  it("is what its kind of row asks, and nothing of another kind", () => {
    for (const [kind, picks] of Object.entries(PICKS)) {
      const row = aRow({ kind: kind as ReviewRow["kind"], taskId: id(1) });
      for (const pick of ["done", "add_done", "leave", "skip", "wrong"] as const) {
        const said = refuse(row, answer(pick));
        expect(said === null, `${kind}: ${pick}`).toBe(
          (picks as readonly string[]).includes(pick),
        );
      }
    }
  });

  it("needs a date to move to, today or later", () => {
    expect(refuse(due, answer("move"))).toBe("Pick a date first.");
    expect(refuse(due, answer("move", { to: DAY }))).toBe(
      "Pick today or a later date.",
    );
    expect(refuse(due, answer("move", { to: TODAY }))).toBeNull();
    expect(refuse(due, answer("move", { to: "today" }))).toBeNull();
  });

  it("does not tick what follows somebody's ticket, but can still move its date", () => {
    const lock = "ABC-1 is not assigned to you in Jira, so its status follows Jira.";
    expect(refuse(due, answer("done"), undefined, lock)).toBe(lock);
    expect(refuse(due, answer("move", { to: "today" }), undefined, lock)).toBeNull();
    const held = aTask({ due: DAY, shared: { ...guest, tick: false } });
    expect(refuse(due, answer("done"), held)).toContain("a ticket of Olga");
  });

  it("changes nothing in a project this person can only look at", () => {
    const view = aTask({ due: DAY, shared: { ...guest, edit: false } });
    const no = "You can view this project, not change it.";
    expect(refuse(due, answer("done"), view)).toBe(no);
    expect(refuse(due, answer("move", { to: "today" }), view)).toBe(no);
    expect(refuse(match, answer("still_open", { ticks: ["s1"] }), view)).toBe(no);
    expect(refuse(match, answer("wrong"), view)).toBeNull();
  });

  it("is always open to taking the answer back", () => {
    expect(refuse(due, answer(null), null)).toBeNull();
  });
});

describe("how much some rows still need", () => {
  it("is an answer each, and then a yes to the changes", () => {
    const open = answer(null);
    const said = answer("done");
    expect(leftOf([])).toBe(0);
    expect(leftOf([open, open, open])).toBe(3);
    expect(leftOf([open, said, said])).toBe(1);
    // All of them answered is not all of them done.
    expect(leftOf([said, said, said])).toBe(1);
  });
});

describe("the row with its answer", () => {
  const task = aTask({
    due: `${DAY}T10:00`,
    subtasks: [
      { id: "s1", title: "Build", done: false },
      { id: "s2", title: "Test", done: true },
    ],
  });

  it("remembers the task as it was answered about", () => {
    const row = withAnswer(due, answer("done"), task, "b".repeat(24));
    expect(row.seen).toEqual({
      status: "todo",
      due: `${DAY}T10:00`,
      updatedAt: task.updatedAt,
    });
    expect(row.stamp).toBe("b".repeat(24));
    expect(movedOn(row, task)).toBe(false);
    expect(movedOn(row, { ...task, title: "Renamed" })).toBe(false);
    expect(movedOn(row, { ...task, due: "2026-12-30" })).toBe(true);
  });

  it("keeps only the ticks of open items that are on the list", () => {
    const ticks = ["s1", "s2", "nope"];
    expect(withAnswer(match, answer("done", { ticks }), task, "").ticks).toEqual([
      "s1",
    ]);
    expect(withAnswer(match, answer("wrong", { ticks }), task, "").ticks).toEqual(
      [],
    );
  });

  it("drops a date from an answer that has none", () => {
    const row = withAnswer(due, answer("done", { to: "today" }), task, "");
    expect(row.to).toBeNull();
  });

  it("clears a failed try and the call to look again", () => {
    const failed = aRow({
      ...due,
      state: "failed",
      problem: "No",
      changed: true,
      opId: id(9),
    });
    expect(withAnswer(failed, answer("done"), task, "")).toMatchObject({
      state: "open",
      problem: "",
      changed: false,
      // The same id on every try is what keeps a retry from making a second task.
      opId: id(9),
    });
  });
});

describe("work matched to a task that is gone", () => {
  const row = aRow({ ...match, pick: "done", state: "failed", problem: "No" });

  it("is asked about as new work, unanswered", () => {
    expect(standing(row, null)).toMatchObject({
      kind: "new",
      taskId: null,
      pick: null,
      state: "open",
      title: row.title,
    });
  });

  it("stays as it is while the task is there, or once it was saved", () => {
    expect(standing(row, aTask())).toBe(row);
    const saved = aRow({ ...match, state: "saved" });
    expect(standing(saved, null)).toBe(saved);
  });
});
