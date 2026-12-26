import { describe, expect, it } from "vitest";
import { PICKS, answerRefusal } from "@/lib/daily-review/answer";
import {
  asksMore,
  choicesOf,
  clearAnswers,
  questionOf,
} from "@/lib/daily-review/choices";
import type { ViewRow } from "@/lib/daily-review/view";
import { GONE } from "@/lib/sharing/rules";
import {
  TODAY,
  aRow,
  aTask,
  aViewRow,
  id,
} from "./daily-review-fixture";

const match = aViewRow({ id: "w:11111111", kind: "match", taskId: id(1) });
const fresh = aViewRow({ id: "w:22222222", kind: "new" });
const due = aViewRow({ id: `t:${id(3)}`, kind: "due", taskId: id(3) });
const card = { id: id(9), title: "Water the beds", done: false };

const names = (row: ViewRow) => choicesOf(row, TODAY).map((c) => c.name);
const choice = (row: ViewRow, name: string) =>
  choicesOf(row, TODAY).find((c) => c.name === name)!;
const on = (row: ViewRow) =>
  choicesOf(row, TODAY)
    .filter((c) => c.on)
    .map((c) => c.name);

describe("the answers to a question", () => {
  it("fit what is asked", () => {
    expect(questionOf(match)).toBe("Is it finished?");
    expect(names(match)).toEqual(["Done", "Still open", "Not this task"]);
    expect(questionOf(fresh)).toBe("Keep it as a task?");
    expect(names(fresh)).toEqual(["Yes, done", "Yes, still open", "Skip it"]);
    expect(questionOf(due)).toBe("Did you finish it?");
    expect(names(due)).toEqual([
      "I did it",
      "Move to today",
      "Another day",
      "Leave it",
    ]);
  });

  it("give only what the server takes for that kind of row", () => {
    for (const row of [match, fresh, due]) {
      for (const { gives } of choicesOf(row, TODAY)) {
        if (typeof gives === "string") continue;
        expect(PICKS[row.kind]).toContain(gives.pick);
        const stored = aRow({ kind: row.kind, taskId: row.taskId });
        const task = row.taskId ? aTask({ id: row.taskId }) : null;
        expect(answerRefusal(stored, gives, task, TODAY, null)).toBeNull();
      }
    }
  });

  it("say that what somebody added here themselves is taken out", () => {
    const own = aViewRow({ id: `m:${id(4)}`, kind: "new", pick: "add_done" });
    expect(names(own).at(-1)).toBe("Remove it");
  });

  it("ask for the task or the day where one press can't know it", () => {
    expect(choice(match, "Not this task").gives).toBe("link");
    expect(choice(due, "Another day").gives).toBe("date");
  });
});

describe("the answer a row has", () => {
  it("is one of them, whichever day it goes to", () => {
    expect(on(match)).toEqual([]);
    expect(on({ ...match, pick: "wrong" })).toEqual(["Not this task"]);
    expect(on({ ...due, pick: "move", to: "today" })).toEqual([
      "Move to today",
    ]);
    // Named by its date it is today all the same.
    expect(on({ ...due, pick: "move", to: TODAY })).toEqual(["Move to today"]);
    const later = { ...due, pick: "move" as const, to: "2026-12-24" };
    expect(on(later)).toEqual(["Another day"]);
    expect(choice(later, "Another day").line).toBe("Thu, Dec 24.");
  });

  it("drops the mark on the likely one", () => {
    const row = { ...match, likely: "done" as const };
    expect(choice(row, "Done").likely).toBe(true);
    expect(choice(row, "Still open").likely).toBe(false);
    expect(choice({ ...row, pick: "still_open" }, "Done").likely).toBe(false);
  });
});

describe("an answer that can't be given", () => {
  const off = (row: ViewRow) =>
    choicesOf(row, TODAY)
      .filter((c) => c.off)
      .map((c) => c.name);

  it("is the tick alone while Jira holds the status", () => {
    const lock = "Jira decides its status.";
    expect(off({ ...match, lock })).toEqual(["Done"]);
    expect(off({ ...due, lock })).toEqual(["I did it"]);
    expect(choice({ ...match, lock }, "Done").off).toBe(lock);
  });

  it("is every one that needs the right to edit when it is held", () => {
    const held = "You can look at this project.";
    expect(off({ ...fresh, held })).toEqual(["Yes, done", "Yes, still open"]);
    expect(off({ ...due, held })).toEqual(["Move to today", "Another day"]);
  });

  it("is any of them while its last one is being saved", () => {
    for (const row of [match, fresh, due]) {
      const saving = { ...row, state: "saving" as const };
      expect(off(saving)).toEqual(names(saving));
    }
  });
});

describe("the ones that look clear", () => {
  const clear = (...rows: ViewRow[]) =>
    clearAnswers(rows, TODAY).map(({ row, answer }) => [row.id, answer.pick]);

  it("get the answer the work points to", () => {
    expect(
      clear(
        { ...match, likely: "done" },
        { ...fresh, likely: "open" },
        { ...due },
      ),
    ).toEqual([
      [match.id, "done"],
      [fresh.id, "add_open"],
    ]);
  });

  it("are never one that is answered already", () => {
    const row = { ...match, likely: "done" as const };
    expect(clear({ ...row, pick: "still_open" })).toEqual([]);
  });

  it("leave out what wants a look first", () => {
    const row = { ...fresh, likely: "done" as const };
    expect(clear({ ...row, maybe: card })).toEqual([]);
    expect(clear({ ...row, changed: true })).toEqual([]);
    expect(clear({ ...row, unplaced: true })).toEqual([]);
    expect(clear({ ...row, problem: "It could not be saved." })).toEqual([]);
  });

  it("leave out an answer that can't be given", () => {
    expect(clear({ ...match, likely: "done", lock: "Jira" })).toEqual([]);
    expect(clear({ ...fresh, likely: "done", held: GONE })).toEqual([]);
    expect(clear({ ...match, likely: "done", state: "saving" })).toEqual([]);
  });
});

describe("a task that was due and got done", () => {
  it("stays open while its checklist may have something to tick", () => {
    const done = { pick: "done" as const, to: null, ticks: [] };
    const left = [{ id: "a", title: "Test", likely: false }];
    expect(asksMore({ ...due, left }, done)).toBe(true);
    expect(asksMore(due, done)).toBe(false);
    // The others show their checklist before the answer.
    expect(asksMore({ ...match, left }, done)).toBe(false);
  });
});
