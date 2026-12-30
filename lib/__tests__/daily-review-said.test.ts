import { describe, expect, it } from "vitest";
import {
  alsoKnow,
  applied,
  didWhat,
  gapsSaid,
  listed,
  looseSaid,
  planSaid,
  planTable,
  reviewTitle,
  willDo,
} from "@/lib/daily-review/said";
import type { Receipt, ReviewView } from "@/lib/daily-review/view";
import { DAY, STAMP, TODAY, aViewRow, id } from "./daily-review-fixture";

const items = [
  { id: "a", title: "Build", likely: true },
  { id: "b", title: "Test", likely: false },
  { id: "c", title: "Ship", likely: false },
];
const does = (over: Parameters<typeof aViewRow>[0]) =>
  willDo(aViewRow(over), DAY, TODAY);

describe("what the preview says an answer will do", () => {
  it("names the day the work counts for, not today", () => {
    expect(does({ kind: "due", pick: "done", due: DAY })).toBe(
      "Done on Dec 21",
    );
    expect(does({ pick: "add_done" })).toBe("New task, done on Dec 21");
  });

  it("says where a task leaves from and where it goes, its time kept", () => {
    expect(does({ kind: "due", pick: "move", to: "today", due: DAY })).toBe(
      "Moves from Dec 21 to today",
    );
    expect(
      does({
        kind: "due",
        pick: "move",
        to: "2026-12-24",
        due: `${DAY}T15:30`,
      }),
    ).toBe("Moves from Dec 21 to Thu, Dec 24 at 15:30");
  });

  it("does not call it a move when the task had no date", () => {
    expect(
      does({ kind: "match", pick: "still_open", to: "today", due: null }),
    ).toBe("Goes to today");
  });

  it("names every checklist item it ticks", () => {
    expect(
      does({ kind: "match", pick: "done", left: items, ticks: ["a", "c"] }),
    ).toBe("Done on Dec 21, checks off “Build” and “Ship”");
    expect(
      does({ kind: "match", pick: "still_open", left: items, ticks: ["b"] }),
    ).toBe("Stays open, checks off “Test”");
  });

  it("says when a new task gets no date", () => {
    expect(does({ pick: "add_open" })).toBe("New task, no date");
    expect(does({ pick: "add_open", to: "today" })).toBe("New task for today");
  });

  it("promises no change for the answers that make none", () => {
    expect(does({ kind: "match", pick: "wrong" })).toContain("nothing changes");
    expect(does({ pick: "skip" })).toBe("Left out");
    expect(does({ kind: "due", pick: "leave", due: DAY })).toBe(
      "Stays as it is",
    );
  });
});

describe("what somebody should know before saying yes", () => {
  it("says Jira is not told when a task with a ticket is finished here", () => {
    const row = aViewRow({ kind: "match", pick: "done", ticket: "FARM-12" });
    expect(alsoKnow(row).join(" ")).toContain("FARM-12 stays as it is in Jira");
    expect(alsoKnow({ ...row, pick: "still_open" })).toEqual([]);
  });

  it("says who else sees it", () => {
    expect(alsoKnow(aViewRow({ pick: "add_done", others: "Ana" }))).toEqual([
      "Ana can see this.",
    ]);
  });

  it("says which checklist items a finished task leaves unticked", () => {
    const row = aViewRow({ kind: "match", pick: "done", left: items });
    expect(alsoKnow({ ...row, ticks: ["a"] })).toEqual([
      "2 checklist items stay unticked.",
    ]);
    expect(alsoKnow({ ...row, ticks: ["a", "b"] })).toEqual([
      "1 checklist item stays unticked.",
    ]);
    expect(alsoKnow({ ...row, ticks: ["a", "b", "c"] })).toEqual([]);
  });
});

describe("the receipt", () => {
  const receipt: Receipt = {
    id: "w:0f0f0f0f",
    taskId: id(1),
    pick: "done",
    title: "Fix the sprinkler",
    result: "done",
    dueBefore: null,
    dueAfter: null,
    here: true,
  };
  const did = (over: Partial<Receipt>) => didWhat({ ...receipt, ...over });

  it("tells an added task that is done from one that is open", () => {
    expect(did({ result: "added", pick: "add_done" })).toBe("Added as done");
    expect(did({ result: "added", pick: "add_open" })).toBe("Added");
    expect(did({ result: "added", pick: "add_open", dueAfter: TODAY })).toBe(
      "Added for Dec 22",
    );
  });

  it("gives both days of a move", () => {
    expect(did({ result: "moved", dueBefore: DAY, dueAfter: TODAY })).toBe(
      "Moved from Dec 21 to Dec 22",
    );
    expect(did({ result: "moved", dueAfter: TODAY })).toBe("Goes to Dec 22");
  });

  it("does not claim a completion somebody made first", () => {
    expect(did({ result: "already" })).toBe("Was done already");
  });
});

describe("the answer to Apply", () => {
  it("is plain when all of it was saved", () => {
    expect(applied({ saved: 3, failed: 0, passed: 0 })).toEqual({
      text: "Saved. Today’s plan is up to date.",
      well: true,
    });
  });

  it("never reads as done while something is left", () => {
    const some = applied({ saved: 2, failed: 1, passed: 0 });
    expect(some).toMatchObject({ well: false });
    expect(some.text).toContain("1 could not be saved and is still");
    const none = applied({ saved: 0, failed: 0, passed: 2 });
    expect(none).toMatchObject({ well: false });
    expect(none.text).toContain("2 changed since you opened this");
  });
});

describe("how the day went", () => {
  const plan: ReviewView["plan"] = {
    planned: 5,
    later: 0,
    done: 2,
    moved: 1,
    gone: 0,
    open: 2,
    whole: true,
  };

  it("sets what was planned against what became of it", () => {
    expect(planSaid(plan)).toBe("5 planned: 2 done, 1 moved, 2 still open.");
  });

  it("keeps work added during the day apart from the plan", () => {
    expect(planSaid({ ...plan, planned: 3, later: 2 })).toBe(
      "3 planned, 2 added during the day: 2 done, 1 moved, 2 still open.",
    );
    expect(
      planSaid({ ...plan, planned: 0, later: 1, done: 1, moved: 0, open: 0 }),
    ).toBe("Nothing planned, 1 added during the day: 1 done.");
  });

  it("says when the plan was pieced together afterwards", () => {
    expect(planSaid({ ...plan, whole: false })).toContain(
      "something may be missing",
    );
  });

  it("says nothing about a day with no plan", () => {
    const none = { planned: 0, done: 0, moved: 0, open: 0, whole: false };
    expect(planSaid({ ...plan, ...none })).toBeNull();
  });
});

describe("what the work notes leave out", () => {
  it("names each source that is short, and only those", () => {
    expect(
      gapsSaid([
        { source: "Editor", state: "full" },
        { source: "Terminal", state: "partial" },
        { source: "Phone", state: "none" },
      ]),
    ).toBe(
      "The work notes don’t cover the whole day: Terminal in part, Phone missing.",
    );
    expect(gapsSaid([{ source: "Editor", state: "full" }])).toBeNull();
    expect(gapsSaid([])).toBeNull();
  });

  it("counts what could not be sorted, by project", () => {
    expect(
      looseSaid([
        { project: "Garden", count: 4 },
        { project: null, count: 9 },
      ]),
    ).toBe(
      "13 more bits of activity could not be named: 4 in Garden, 9 with no project. If something is missing, add it below.",
    );
    expect(looseSaid([{ project: "Garden", count: 1 }])).toBe(
      "1 more bit of activity in Garden could not be named. If something is missing, add it below.",
    );
    expect(looseSaid([{ project: null, count: 9 }])).toBe(
      "9 more bits of activity with no project could not be named. If something is missing, add it below.",
    );
    expect(looseSaid([])).toBeNull();
  });
});

describe("the plan as a table, once the review is folded away", () => {
  const plan: ReviewView["plan"] = {
    planned: 0,
    later: 4,
    done: 3,
    moved: 0,
    gone: 0,
    open: 1,
    whole: false,
  };
  const names = (p: typeof plan) => planTable(p)?.rows.map((r) => r.name);

  it("counts what got done out of all that was on it", () => {
    expect(planTable(plan)).toMatchObject({
      value: "3 of 4",
      held: "Nothing planned · 4 added",
    });
    expect(planTable({ ...plan, planned: 2 })?.value).toBe("3 of 6");
  });

  it("names what became of the rest, and only where there is any", () => {
    expect(names(plan)).toEqual([
      "Planned",
      "Added during the day",
      "Done",
      "Still open",
    ]);
    expect(names({ ...plan, moved: 1, gone: 1, open: 0 })?.slice(3)).toEqual([
      "Moved",
      "Deleted",
    ]);
  });

  it("is not there for a day with no plan", () => {
    expect(planTable({ ...plan, later: 0 })).toBeNull();
  });
});

describe("the small words", () => {
  it("calls only the day before today yesterday", () => {
    expect(reviewTitle(DAY, TODAY)).toBe("Yesterday’s review");
    expect(reviewTitle("2026-12-18", TODAY)).toBe("Review of Friday");
  });

  it("lists names the way people do", () => {
    expect(listed(["Build"])).toBe("Build");
    expect(listed(["Build", "Test"])).toBe("Build and Test");
    expect(listed(["Build", "Test", "Ship"])).toBe("Build, Test and Ship");
  });

  it("has no em or en dash anywhere", () => {
    const all = [
      does({ kind: "due", pick: "move", to: "2026-12-24", due: DAY }),
      ...alsoKnow(
        aViewRow({
          kind: "match",
          pick: "done",
          ticket: "FARM-12",
          others: "Ana",
          left: items,
        }),
      ),
      applied({ saved: 1, failed: 2, passed: 1 }).text,
      looseSaid([{ project: null, count: 1 }]),
    ].join(" ");
    expect(all).not.toMatch(/[\u2013\u2014]/);
    expect(STAMP).toHaveLength(24);
  });
});
