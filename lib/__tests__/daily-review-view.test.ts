import { describe, expect, it } from "vitest";
import { askedRows } from "@/lib/daily-review/screen";
import { reviewView, type ReviewInput } from "@/lib/daily-review/view";
import type { TaskSharing } from "@/lib/schemas";
import type { ReviewRow } from "@/lib/schemas/daily-review";
import {
  DAY,
  NOW,
  TODAY,
  TZ,
  aProject,
  aReview,
  aRow,
  aTag,
  aTask,
  id,
} from "./daily-review-fixture";

const view = (over: Partial<ReviewInput> = {}) =>
  reviewView({
    date: DAY,
    today: TODAY,
    now: NOW,
    timezone: TZ,
    life: "both",
    review: null,
    days: [],
    tasks: [],
    projects: [],
    tags: [],
    jira: false,
    ...over,
  });
const due = aTask({ id: id(1), title: "Oil the hinges", due: DAY });
const draft = {
  revision: "1",
  timezone: TZ,
  generatedAt: NOW,
  receivedAt: NOW,
};
const guest: TaskSharing = {
  owner: "Olga",
  by: null,
  mine: false,
  edit: true,
  tick: true,
  remove: false,
};

describe("with nothing from a helper", () => {
  it("still asks about what was due and shows what got done", () => {
    const v = view({
      tasks: [
        due,
        aTask({ id: id(2), title: "Call Leo", status: "done", completedAt: DAY }),
        aTask({ id: id(3), due: "2026-12-15" }),
        aTask({ id: id(4), due: TODAY }),
        aTask({ id: id(5), due: null }),
      ],
    });
    expect(v.due.map((r) => r.title)).toEqual(["Oil the hinges"]);
    expect(v.older.map((r) => r.taskId)).toEqual([id(3)]);
    expect(v.tracked.map((t) => t.title)).toEqual(["Call Leo"]);
    expect(v).toMatchObject({ open: 1, pending: 1, notes: "none" });
  });

  it("is a quiet page when there is nothing to ask", () => {
    expect(view()).toMatchObject({
      open: 0,
      pending: 0,
      tracked: [],
      receipt: [],
      plan: { planned: 0, whole: false },
    });
  });

  it("counts a completion by the clock on the wall, not by UTC", () => {
    const at = (completedAt: string) =>
      view({ tasks: [aTask({ status: "done", completedAt })] }).tracked.length;
    expect(at("2026-12-22T02:00:00.000Z")).toBe(1); // 23:00 on the 21st
    expect(at("2026-12-22T04:00:00.000Z")).toBe(0);
  });

  it("does not ask about a task that got another date, and says it was moved", () => {
    const review = aReview({
      plan: {
        whole: true,
        tasks: [
          {
            taskId: due.id,
            due: DAY,
            status: "todo",
            from: "start",
            now: "open",
            movedTo: null,
          },
        ],
      },
    });
    const v = view({ review, tasks: [{ ...due, due: "2026-12-24" }] });
    expect(v.due).toEqual([]);
    expect(v.plan).toMatchObject({ planned: 1, moved: 1, open: 0, whole: true });
  });
});

describe("one question per task", () => {
  const match = aRow({ kind: "match", taskId: due.id });

  it("asks about the work a helper found, not about the date as well", () => {
    const v = view({ review: aReview({ rows: [match] }), tasks: [due] });
    expect(v.finished).toHaveLength(1);
    expect(v.due).toEqual([]);
    expect(v.open).toBe(1);
  });

  it("says it looks finished only where the helper says so", () => {
    const rows = (["done", "open", null] as const).map((likely, i) =>
      aRow({ id: `w:0000000${i}`, kind: "match", taskId: id(20 + i), likely }),
    );
    const tasks = rows.map((r) => aTask({ id: r.taskId! }));
    const v = view({ review: aReview({ rows }), tasks });
    expect(v.finished.map((r) => r.taskId)).toEqual([id(20)]);
    expect(v.worked.map((r) => r.taskId)).toEqual([id(21), id(22)]);
    expect(v).toMatchObject({ open: 3, pending: 3 });
  });

  it("keeps an answer given about the date when the helper comes in later", () => {
    const answered = aRow({
      id: `t:${due.id}`,
      kind: "due",
      taskId: due.id,
      pick: "move",
      to: "today",
    });
    const review = aReview({ rows: [answered, match] });
    const v = view({ review, tasks: [due] });
    expect([...v.finished, ...v.worked]).toEqual([]);
    expect(v.due).toMatchObject([{ pick: "move" }]);
  });

  it("does not ask about the work once that answer was applied, on its day or in the badge", () => {
    const applied = aRow({
      id: `t:${due.id}`,
      kind: "due",
      taskId: due.id,
      pick: "move",
      to: "today",
      state: "saved",
      result: "moved",
    });
    const tasks = [{ ...due, due: TODAY }];
    const rows = [applied, match];
    const v = view({ review: aReview({ rows }), tasks });
    expect(v).toMatchObject({ open: 0, pending: 0, finished: [], worked: [] });
    expect(v.receipt).toHaveLength(1);
    const friday = aReview({ date: "2026-12-18", draft, rows });
    expect(view({ days: [friday], tasks })).toMatchObject({
      waiting: [],
      pending: 0,
    });
  });

  it("asks once about several pieces of work on it, the helper's own line first", () => {
    const linked = aRow({
      id: "w:00000009",
      kind: "match",
      taskId: due.id,
      edited: true,
    });
    const asked = (...rows: ReviewRow[]) => {
      const v = view({ review: aReview({ rows }), tasks: [due] });
      return askedRows(v).map((r) => r.id);
    };
    expect(asked(linked, match)).toEqual([match.id]);
    // The one with an answer speaks for both, unless it was no match at all.
    expect(asked(match, { ...linked, pick: "still_open" })).toEqual([linked.id]);
    expect(asked({ ...match, pick: "wrong" }, linked)).toHaveLength(2);
    const kept = { state: "saved", result: "kept" } as const;
    expect(asked({ ...match, pick: "still_open", ...kept }, linked)).toEqual([]);
    expect(asked({ ...match, pick: "wrong", ...kept }, linked)).toEqual([
      linked.id,
    ]);
  });

  it("never asks about a task that is already done, and tracks it", () => {
    const done = { ...due, status: "done" as const, completedAt: DAY };
    const v = view({ review: aReview({ rows: [match] }), tasks: [done] });
    expect(v.open).toBe(0);
    expect(v.tracked.map((t) => t.id)).toEqual([due.id]);
  });

  it("tracks matched work on a task finished another day, with that day", () => {
    const done = { ...due, status: "done" as const, completedAt: "2026-12-18" };
    const v = view({ review: aReview({ rows: [match] }), tasks: [done] });
    expect(v.tracked).toMatchObject([{ id: due.id, doneOn: "2026-12-18" }]);
  });

  it("asks which project only while nobody placed the work or said it has none", () => {
    const shed = aProject({ id: id(60), title: "Shed" });
    const rows = [
      aRow({ id: "w:00000001" }),
      aRow({ id: "w:00000002", projectId: shed.id }),
      aRow({ id: "w:00000003", edited: true }),
      aRow({ id: "w:00000004", kind: "match", taskId: due.id }),
    ];
    const v = view({
      review: aReview({ rows }),
      projects: [shed],
      tasks: [due],
    });
    const asked = [...v.missing, ...v.finished].filter((r) => r.unplaced);
    expect(asked.map((r) => r.id)).toEqual(["w:00000001"]);
  });

  it("asks about work whose task was deleted as new work", () => {
    const v = view({ review: aReview({ rows: [match] }) });
    expect(v.missing).toMatchObject([
      { title: "Write the watering guide", taskId: null },
    ]);
  });
});

describe("work nobody has to answer", () => {
  const card = aTask({
    id: id(4),
    title: "Mend the gate",
    status: "done",
    completedAt: DAY,
  });
  const known = aRow({ id: "w:00000001", asks: false, cards: [card.id] });
  const small = aRow({ id: "w:00000002", title: "Called Leo", small: true });

  it("is on the page with its tasks, and waits for nothing", () => {
    const v = view({
      review: aReview({ draft, rows: [known, small] }),
      tasks: [card],
    });
    expect(v).toMatchObject({ open: 0, pending: 0, finished: [], missing: [] });
    expect(v.known).toMatchObject([
      { id: known.id, cards: [{ id: card.id, title: card.title, done: true }] },
    ]);
    expect(v.small).toMatchObject([{ title: "Called Leo" }]);
  });

  it("names its tasks once, not under what was tracked too", () => {
    const v = view({ review: aReview({ draft, rows: [known] }), tasks: [card] });
    expect(v.tracked).toEqual([]);
  });

  it("points at the task it may be, done or not, until it is reworded", () => {
    const row = aRow({ maybeTaskId: card.id });
    const maybe = (over = {}) =>
      view({
        review: aReview({ draft, rows: [{ ...row, ...over }] }),
        tasks: [card],
      }).missing[0]?.maybe;
    expect(maybe()).toMatchObject({
      id: card.id,
      title: card.title,
      done: true,
    });
    expect(maybe({ edited: true })).toBeNull();
  });
});

describe("what was applied", () => {
  const saved = aRow({
    id: `t:${due.id}`,
    kind: "due",
    title: "",
    taskId: due.id,
    pick: "done",
    state: "saved",
    result: "done",
  });

  it("moves to the receipt, and is not counted as tracked as well", () => {
    const done = { ...due, status: "done" as const, completedAt: DAY };
    const v = view({ review: aReview({ rows: [saved] }), tasks: [done] });
    expect(v.receipt).toMatchObject([{ title: "Oil the hinges", here: true }]);
    expect(v.tracked).toEqual([]);
    expect(v.open).toBe(0);
  });

  it("is not asked again after a leave, though the task is still late", () => {
    const left = { ...saved, pick: "leave" as const, result: "kept" as const };
    const v = view({ review: aReview({ rows: [left] }), tasks: [due] });
    expect(v).toMatchObject({ open: 0, receipt: [], older: [], due: [] });
  });

  it("says so when the task was deleted since", () => {
    const v = view({ review: aReview({ rows: [saved] }) });
    expect(v.receipt).toMatchObject([{ title: "A deleted task", here: false }]);
  });
});

describe("the two sides of life", () => {
  const office = aProject({ id: id(50), title: "Office", lifeArea: "work" });
  const review = aReview({
    rows: [
      aRow({ id: "w:00000001", projectId: office.id, title: "Office work" }),
      aRow({ id: "w:00000002", title: "No project" }),
    ],
    loose: [
      { projectId: office.id, count: 3 },
      { projectId: null, count: 2 },
      { projectId: id(99), count: 1 },
    ],
  });
  const all = { review, projects: [office], tasks: [due] };

  it("shows its own, and work nobody placed yet on both", () => {
    const names = (life: ReviewInput["life"]) =>
      view({ ...all, life }).missing.map((r) => r.title);
    expect(names("work")).toEqual(["Office work", "No project"]);
    expect(names("personal")).toEqual(["No project"]);
  });

  it("says how much waits on the other side", () => {
    expect(view({ ...all, life: "work" })).toMatchObject({
      pending: 2,
      elsewhere: 1,
    });
    expect(view(all)).toMatchObject({ pending: 3, elsewhere: 0 });
  });

  it("still says so when all of it there is answered and nothing was changed", () => {
    const rows = review.rows.map((r) =>
      r.projectId ? { ...r, pick: "add_done" as const } : r,
    );
    const answered = { ...all, review: { ...review, rows } };
    expect(view({ ...answered, life: "personal" }).elsewhere).toBe(1);
  });

  it("keeps activity nobody could name, by project", () => {
    expect(view(all).loose).toEqual([
      { project: "Office", count: 3 },
      { project: null, count: 3 },
    ]);
    expect(view({ ...all, life: "personal" }).loose).toEqual([
      { project: null, count: 3 },
    ]);
  });
});

describe("other days", () => {
  const friday = aReview({
    date: "2026-12-18",
    draft,
    rows: [
      aRow({ id: "w:00000001", title: "" }),
      aRow({ id: "w:00000002", title: "", state: "saved", result: "kept" }),
      aRow({ id: `t:${due.id}`, kind: "due", taskId: due.id, pick: "leave" }),
    ],
  });

  it("are pointed at while work from a helper still waits there, and count in the badge", () => {
    const v = view({ days: [friday] });
    expect(v.waiting).toEqual([{ date: "2026-12-18", count: 1 }]);
    expect(v).toMatchObject({ open: 0, pending: 1 });
  });

  it("tell whether a helper is late or there is none", () => {
    expect(view({ days: [friday] }).notes).toBe("waiting");
    expect(view({ days: [friday], review: aReview({ draft }) }).notes).toBe(
      "here",
    );
    expect(view({ days: [aReview({ date: "2026-12-18" })] }).notes).toBe("none");
  });
});

describe("what can be done with a task", () => {
  it("says why its status is held, and that nothing goes to its ticket", () => {
    const task = aTask({
      due: DAY,
      ticketUrl: "https://jira.example.com/browse/ABC-1",
      ticketMine: false,
    });
    expect(view({ tasks: [task], jira: true }).due[0]).toMatchObject({
      ticket: "ABC-1",
      lock: expect.stringContaining("not assigned to you"),
    });
    expect(view({ tasks: [task], jira: false }).due[0].lock).toBeNull();
  });

  it("leaves out of the day what this person can only look at", () => {
    const task = aTask({ due: DAY, shared: { ...guest, edit: false } });
    expect(view({ tasks: [task] })).toMatchObject({ due: [], open: 0 });
  });

  it("shows open checklist items one by one, marking what looks finished", () => {
    const task = aTask({
      subtasks: [
        { id: "s1", title: "Build", done: true },
        { id: "s2", title: "Test", done: false },
        { id: "s3", title: "Ship", done: false },
      ],
    });
    const review = aReview({
      rows: [aRow({ kind: "match", taskId: task.id, likelyTicks: ["s2"] })],
    });
    expect(view({ review, tasks: [task] }).finished[0].left).toEqual([
      { id: "s2", title: "Test", likely: true },
      { id: "s3", title: "Ship", likely: false },
    ]);
  });

  it("names a row by its project and its own tags, not by the tags that only file it", () => {
    const project = aProject();
    const tags = [
      aTag({ id: id(1), name: "personal" }),
      aTag({ id: id(2), name: "garden", projectId: project.id, isProjectPrimary: true }),
      aTag({ id: id(3), name: "bugs" }),
    ];
    const task = aTask({
      due: DAY,
      projectId: project.id,
      tagIds: tags.map((t) => t.id),
    });
    const [row] = view({ tasks: [task], projects: [project], tags }).due;
    expect(row.project?.title).toBe("Garden");
    expect(row.tags.map((t) => t.name)).toEqual(["bugs"]);
  });
});
