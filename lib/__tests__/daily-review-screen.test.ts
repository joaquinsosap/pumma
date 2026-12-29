import { describe, expect, it } from "vitest";
import {
  askedRows,
  asksChecks,
  chosen,
  isAsking,
  latestShared,
  likelyTasks,
  places,
  press,
  pressDay,
  pressTick,
  tasksNamed,
  tasksShown,
  withPressed,
  withoutRow,
} from "@/lib/daily-review/screen";
import type { ShellTask } from "@/lib/schemas";
import {
  STAMP,
  aCard,
  aTask,
  aView,
  aViewRow,
  id,
} from "./daily-review-fixture";

const match = aViewRow({ id: "w:11111111", kind: "match", taskId: id(1) });
const fresh = aViewRow({ id: "w:22222222", kind: "new" });
const due = aViewRow({ id: `t:${id(3)}`, kind: "due", taskId: id(3) });
const left = [
  { id: "a", title: "Build", likely: true },
  { id: "b", title: "Test", likely: false },
];

describe("pressing a choice", () => {
  it("picks it, and the same press takes it back", () => {
    expect(press(due, "done")).toEqual({ pick: "done", to: null, ticks: [] });
    expect(press({ ...due, pick: "done" }, "done")).toEqual({
      pick: null,
      to: null,
      ticks: [],
    });
  });

  it("drops a date that no longer belongs to the answer", () => {
    const row = { ...match, pick: "still_open" as const, to: "today" };
    expect(press(row, "done").to).toBeNull();
    expect(press(row, "wrong")).toEqual({ pick: "wrong", to: null, ticks: [] });
  });

  it("keeps ticked checks between done and still open", () => {
    const row = { ...match, left, pick: "still_open" as const, ticks: ["a"] };
    expect(press(row, "done").ticks).toEqual(["a"]);
    expect(press(row, "wrong").ticks).toEqual([]);
  });
});

describe("what was shared from a phone", () => {
  it("comes open ones first, then the latest, without the task it is already on", () => {
    const shared = (n: number, over: Partial<ShellTask> = {}) =>
      aTask({ id: id(n), title: `From Instagram ${n}`, ...over }) as ShellTask;
    const found = latestShared(
      [
        shared(1, { createdAt: "2026-12-20" }),
        shared(2, { createdAt: "2026-12-21", status: "done" }),
        shared(3, { createdAt: "2026-12-21" }),
        shared(4),
      ],
      id(4),
    );
    expect(found.map((t) => t.id)).toEqual([3, 1, 2].map(id));
  });
});

describe("the tasks that open over the page", () => {
  it("are all it names: what it asks about, what work was on, and what it changed", () => {
    const card = (n: number) => aCard({ id: id(n) });
    const view = aView({
      worked: [match],
      missing: [{ ...fresh, cards: [card(4)], maybe: card(5) }],
      known: [aViewRow({ kind: "new", cards: [card(6)] })],
      receipt: [
        {
          id: "w:3",
          taskId: id(7),
          pick: "done",
          dueBefore: null,
          dueAfter: null,
          title: "Build",
          result: "done",
          here: true,
        },
      ],
    });
    expect([...tasksNamed(view)].sort()).toEqual([1, 4, 5, 6, 7].map(id));
  });
});

describe("pressing a day", () => {
  it("is the whole answer for a task that was due", () => {
    expect(pressDay(due, "today")).toEqual({
      pick: "move",
      to: "today",
      ticks: [],
    });
    const moved = { ...due, pick: "move" as const, to: "today" };
    expect(pressDay(moved, "today").pick).toBeNull();
    expect(pressDay(moved, "2026-12-24")).toMatchObject({
      pick: "move",
      to: "2026-12-24",
    });
  });

  it("only adds a day to work that is still open", () => {
    const row = { ...match, pick: "still_open" as const, ticks: ["a"] };
    expect(pressDay(row, "today")).toEqual({
      pick: "still_open",
      to: "today",
      ticks: ["a"],
    });
    expect(pressDay({ ...row, to: "today" }, "today")).toEqual({
      pick: "still_open",
      to: null,
      ticks: ["a"],
    });
  });
});

describe("ticking a checklist item", () => {
  it("never finishes the task by itself", () => {
    expect(pressTick({ ...match, left }, "a")).toEqual({
      pick: "still_open",
      to: null,
      ticks: ["a"],
    });
  });

  it("goes with the answer that is there", () => {
    const row = { ...match, left, pick: "done" as const, ticks: ["a"] };
    expect(pressTick(row, "b")).toEqual({
      pick: "done",
      to: null,
      ticks: ["a", "b"],
    });
    expect(pressTick(row, "a").ticks).toEqual([]);
  });

  it("is offered where it can be answered", () => {
    expect(asksChecks({ ...match, left })).toBe(true);
    expect(asksChecks({ ...due, left })).toBe(false);
    expect(asksChecks({ ...due, left, pick: "done" })).toBe(true);
    expect(asksChecks(match)).toBe(false);
  });
});

describe("the view while a save runs", () => {
  const view = aView({
    finished: [match],
    missing: [fresh],
    due: [due],
    open: 3,
  });

  it("shows the answer on its row and touches no other", () => {
    const next = withPressed(
      due.id,
      { pick: "done", to: null, ticks: [] },
      "b".repeat(24),
    )(view);
    expect(next.due[0]).toMatchObject({ pick: "done", stamp: "b".repeat(24) });
    expect(next.finished).toEqual(view.finished);
    expect(next.missing).toEqual(view.missing);
  });

  it("finds the row in whichever list it is", () => {
    const answer = { pick: "done" as const, to: null, ticks: [] };
    for (const key of [
      "finished",
      "worked",
      "missing",
      "due",
      "older",
    ] as const) {
      const next = withPressed(
        match.id,
        answer,
        STAMP,
      )(aView({ [key]: [match] }));
      expect(next[key][0].pick, key).toBe("done");
      expect(
        chosen(next).map((r) => r.id),
        key,
      ).toEqual([match.id]);
      expect(askedRows(next), key).toHaveLength(key === "older" ? 0 : 1);
    }
  });

  it("clears the problem and the notice of a row that is answered again", () => {
    const failed = {
      ...due,
      state: "failed" as const,
      problem: "Gone",
      changed: true,
    };
    const next = withPressed(
      due.id,
      { pick: "leave", to: null, ticks: [] },
      STAMP,
    )({ ...view, due: [failed] });
    expect(next.due[0]).toMatchObject({
      state: "open",
      problem: "",
      changed: false,
    });
  });

  it("needs one less with each answer, and the changes after the last one", () => {
    const answer = { pick: "done" as const, to: null, ticks: [] };
    const press = (v: typeof view, id: string) =>
      withPressed(id, answer, STAMP)(v);
    const one = press(view, match.id);
    expect(one.open).toBe(2);
    const two = press(one, fresh.id);
    expect(two.open).toBe(1);
    expect(press(two, due.id).open).toBe(1);
  });

  it("takes out work somebody added and took back", () => {
    const next = withoutRow(fresh.id)(view);
    expect(next.missing).toEqual([]);
    expect(next.open).toBe(2);
    expect(withoutRow("m:nobody")(view).open).toBe(3);
  });
});

describe("what gets applied", () => {
  it("is every answer, the older list too, and nothing without one", () => {
    const view = aView({
      finished: [{ ...match, pick: "wrong" }],
      missing: [fresh],
      older: [{ ...due, pick: "move", to: "today" }],
    });
    expect(chosen(view).map((r) => r.id)).toEqual([match.id, due.id]);
  });

  it("leaves out a row another tab is saving, and offers a failed one again", () => {
    const view = aView({
      due: [
        { ...due, pick: "done", state: "saving" },
        { ...match, pick: "done", state: "failed" },
      ],
    });
    expect(chosen(view).map((r) => r.id)).toEqual([match.id]);
  });
});

describe("whether the review comes first", () => {
  it("does while a question of the day is open", () => {
    expect(isAsking(aView({ due: [due], open: 1 }))).toBe(true);
    expect(isAsking(aView())).toBe(false);
  });

  it("does not for older tasks alone, unless an answer waits there", () => {
    expect(isAsking(aView({ older: [due] }))).toBe(false);
    expect(isAsking(aView({ older: [{ ...due, pick: "leave" }] }))).toBe(true);
    expect(isAsking(aView({ older: [{ ...due, state: "failed" }] }))).toBe(
      true,
    );
  });

  it("knows every task it shows, so no other list repeats one", () => {
    const view = aView({
      finished: [match],
      missing: [fresh],
      older: [due],
      tracked: [{ id: id(9), title: "Call Leo", project: null, doneOn: "" }],
    });
    expect([...tasksShown(view)].sort()).toEqual([id(1), id(3), id(9)].sort());
  });
});

describe("the work of the day by project", () => {
  const row = (n: number, project: string | null) =>
    aViewRow({
      id: `w:0000000${n}`,
      projectId: project && id(100),
      project: project ? { title: project, color: "" } : null,
    });

  it("puts the busiest project first and work with none last", () => {
    const farm = { ...row(1, "Farm"), projectId: id(101) };
    const view = aView({
      missing: [row(2, null), row(3, "Garden"), farm],
      order: [id(101), id(100)],
    });
    expect(places(view).map((p) => p.title)).toEqual([
      "Farm",
      "Garden",
      "No project",
    ]);
  });

  it("keeps what is asked apart from what is on its tasks already", () => {
    const asked = row(1, "Garden");
    const known = row(2, "Garden");
    expect(places(aView({ worked: [asked], known: [known] }))).toEqual([
      {
        id: id(100),
        title: "Garden",
        color: asked.project!.color,
        asked: [asked],
        known: [known],
      },
    ]);
  });
});

describe("finding the task some work belongs to", () => {
  const slim = (n: number, over: Partial<ShellTask>): ShellTask => ({
    ...aTask({ id: id(n) }),
    ...over,
  });
  const yard = id(100);
  const tasks = [
    slim(1, { title: "Fix the gate latch", projectId: yard }),
    slim(2, { title: "Paint the fence", projectId: yard }),
    slim(3, { title: "Photos of the gate", projectId: id(101) }),
    slim(4, { title: "Fix the gate hinge", projectId: yard, status: "done" }),
    slim(5, { title: "Call the dentist", projectId: null }),
  ];
  const names = { tagNames: new Map(), projectTitles: new Map() };
  const work = {
    title: "Adjust the gate latch",
    projectId: yard as string | null,
    not: null as string | null,
  };
  const found = (query = "", over: Partial<typeof work> = {}, list = tasks) =>
    likelyTasks(list, { ...work, ...over }, query, names).map((t) => t.id);

  it("starts with the tasks of its project that share its words, finished ones too", () => {
    const first = found();
    expect(first[0]).toBe(id(1));
    expect(first).toContain(id(4));
    expect(first.indexOf(id(3))).toBeGreaterThan(first.indexOf(id(2)));
    expect(first).not.toContain(id(5));
  });

  it("does not take a word every title has for a likeness", () => {
    const list = ["Oil", "Paint", "Sand", "Clean", "Check"].map((verb, i) =>
      slim(20 + i, { title: `${verb} the garden` }),
    );
    const other = { title: "Heat the garden", projectId: null };
    expect(found("", other, list)).toEqual([]);
    const one = slim(30, { title: "Heat pump offer" });
    expect(
      found("", { ...other, title: "Compare pump prices" }, [...list, one]),
    ).toEqual([id(30)]);
  });

  it("leaves out the task that was the wrong match", () => {
    expect(found("", { not: id(1) })).not.toContain(id(1));
  });

  it("finds any task by name, its project first", () => {
    expect(found("gate")).toEqual(
      expect.arrayContaining([id(1), id(3), id(4)]),
    );
    expect(found("gate").at(-1)).toBe(id(3));
    expect(found("dentist")).toEqual([id(5)]);
  });

  it("offers no task this person can only look at", () => {
    const shared = {
      owner: "Olga",
      by: null,
      mine: false,
      edit: false,
      tick: false,
      remove: false,
    };
    const list = [slim(1, { title: "Fix the gate latch", shared })];
    expect(found("gate", {}, list)).toEqual([]);
  });
});
