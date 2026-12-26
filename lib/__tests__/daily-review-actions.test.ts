// Yesterday's review from the screen to the tasks: what a draft may never do,
// and what applying does exactly once.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ userId: "", timezone: "" }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => ({ value: session.timezone }) }),
  headers: async () => new Headers(),
}));
vi.mock("@/lib/auth/session", () => ({
  requireUserId: async () => session.userId,
  getSessionUserId: async () => session.userId,
}));

/** What the next insert does in place of a plain one. */
const insert = vi.hoisted(() => ({
  next: null as
    | null
    | "land, then lose the answer"
    | "stay on the way"
    | "let the one on its way land first",
  onItsWay: null as unknown[] | null,
}));
vi.mock("@/lib/db/tasks", async (original) => {
  const real = await original<typeof import("@/lib/db/tasks")>();
  type Args = Parameters<typeof real.insertTasks>;
  return {
    ...real,
    insertTasks: async (...args: Args) => {
      const how = insert.next;
      insert.next = null;
      if (how === "stay on the way") {
        insert.onItsWay = args;
        throw new Error("connection lost");
      }
      if (how === "let the one on its way land first") {
        await real.insertTasks(...(insert.onItsWay as Args));
      }
      const made = await real.insertTasks(...args);
      if (how) throw new Error("connection lost");
      return made;
    },
  };
});

import {
  answerReviewRows,
  applyReview,
  gatherSmall,
  linkReviewRow,
  writeReviewWork,
} from "@/lib/actions/daily-review";
import { dailyReport } from "@/lib/daily";
import { loadReview } from "@/lib/daily-review/load-server";
import { askedRows } from "@/lib/daily-review/screen";
import { changeReview, getReview } from "@/lib/db/daily-reviews";
import * as ownTasks from "@/lib/db/tasks";
import { setPersonRole } from "@/lib/sharing/people-server";
import { listMemberships } from "@/lib/db/sharing";
import { insertSettings } from "@/lib/db/settings";
import type { Task } from "@/lib/schemas";
import type { ReviewPick, ReviewRow } from "@/lib/schemas/daily-review";
import * as access from "@/lib/sharing/access";
import { isOn } from "@/lib/task-dates";
import { getStore, newId, resetStore } from "@/lib/store/memory";
import {
  account,
  letIn,
  projectOf,
  tagOf,
  taskOf,
  type Account,
} from "./sharing-fixture";
import { DAY, NOW, TODAY, TZ, aRow } from "./daily-review-fixture";

let me: Account;
beforeEach(async () => {
  vi.useFakeTimers({ now: new Date(NOW), toFake: ["Date"] });
  resetStore();
  getStore().tasks = [];
  me = await account("Olga");
  session.userId = me.id;
  session.timezone = TZ;
});
afterEach(() => vi.useRealTimers());

const put = (over: Partial<Task> & { title: string }, who = me) =>
  ownTasks.insertTask(taskOf(who, over));
const read = async (id: string) =>
  (await access.getTasksByIds(session.userId, [id]))[0];
const titles = async () =>
  (await access.listTasks(session.userId)).map((t) => t.title).sort();
const suggest = (...rows: Partial<ReviewRow>[]) =>
  changeReview(session.userId, DAY, TZ, (review) => ({
    ...review,
    rows: [...review.rows, ...rows.map((r) => aRow(r))],
  }));
const rowOf = async (id: string, date = DAY) =>
  (await getReview(session.userId, date))?.rows.find((r) => r.id === id);

type Said = { to?: string | null; ticks?: string[]; date?: string };
/** Answer a row the way the page does, and give back what it would send to apply it. */
async function pick(id: string, pick: ReviewPick | null, said: Said = {}) {
  const stamp = newId();
  const { to = null, ticks = [], date = DAY } = said;
  const rows = [{ id, pick, to, ticks, stamp }];
  const res = await answerReviewRows({ date, rows });
  return { id, stamp, res };
}
const apply = (
  rows: { id: string; stamp: string }[],
  over: Partial<Parameters<typeof applyReview>[0]> = {},
) =>
  applyReview({
    date: DAY,
    today: TODAY,
    life: "both",
    rows: rows.map(({ id, stamp }) => ({ id, stamp })),
    ...over,
  });

describe("a draft", () => {
  it("changes no task, whatever is answered, edited, linked or added", async () => {
    const due = await put({ title: "Oil the hinges", due: DAY });
    const other = await put({ title: "Fix the sprinkler" });
    await suggest(
      { id: "w:00000001", kind: "match", taskId: due.id },
      { id: "w:00000002" },
      { id: "w:00000003" },
    );
    const before = structuredClone(getStore().tasks);

    const oks = [
      (await pick("w:00000001", "done")).res,
      (await pick("w:00000002", "add_done")).res,
      (await pick(`t:${due.id}`, "move", { to: "today" })).res,
      await linkReviewRow({
        date: DAY,
        id: "w:00000003",
        stamp: newId(),
        taskId: other.id,
      }),
      await writeReviewWork({
        date: DAY,
        id: `m:${newId()}`,
        stamp: newId(),
        title: "Called the plumber",
        projectId: null,
        tagIds: [],
        pick: "add_done",
      }),
    ];
    expect(oks.every((r) => r.ok)).toBe(true);
    expect(getStore().tasks).toEqual(before);
  });

  it("survives a reload, and goes when the answer is taken back", async () => {
    const due = await put({ title: "Oil the hinges", due: DAY });
    const id = `t:${due.id}`;
    await pick(id, "move", { to: "2026-12-24" });
    expect(await rowOf(id)).toMatchObject({ pick: "move", to: "2026-12-24" });
    await pick(id, null);
    expect(await rowOf(id)).toBeUndefined();
  });

  it("is refused for a day that is not over, or long gone", async () => {
    await suggest({ id: "w:00000001" });
    for (const date of [TODAY, "2026-12-30", "2026-01-01", "2026-02-31"]) {
      const { res } = await pick("w:00000001", "skip", { date });
      expect(res.ok, date).toBe(false);
      expect(await getReview(me.id, date)).toBeNull();
    }
  });

  it("takes a hand-added line once, however often it is sent, and out again on Remove", async () => {
    const line = {
      date: DAY,
      id: `m:${newId()}`,
      stamp: newId(),
      title: "Called the plumber",
      projectId: null,
      tagIds: [],
      pick: "add_done" as const,
    };
    await writeReviewWork(line);
    await writeReviewWork(line);
    expect((await getReview(me.id, DAY))?.rows).toHaveLength(1);
    await pick(line.id, "skip");
    expect((await getReview(me.id, DAY))?.rows).toEqual([]);
  });

  it("joins linked work to the line its task has, and gives it back on undo", async () => {
    const task = await put({ title: "Oil the hinges" });
    const other = await put({ title: "Fix the sprinkler" });
    await suggest(
      { id: "w:00000001", kind: "match", taskId: task.id },
      { id: "w:00000002" },
    );
    const line = { date: DAY, id: "w:00000002" };
    const link = (taskId: string) =>
      linkReviewRow({ ...line, stamp: newId(), taskId });
    const asked = async () => {
      const v = await loadReview(me.id, DAY, {
        today: TODAY,
        timezone: TZ,
        life: "both",
      });
      return v && v !== "off" ? askedRows(v).map((r) => r.id) : v;
    };

    expect(await link(other.id)).toEqual({ ok: true, data: { joined: false } });
    expect(await asked()).toEqual(["w:00000001", "w:00000002"]);
    expect(await link(task.id)).toEqual({ ok: true, data: { joined: true } });
    expect(await asked()).toEqual(["w:00000001"]);
    const words = { title: "Oil it all", projectId: null, tagIds: [] };
    await writeReviewWork({ ...line, stamp: newId(), ...words });
    expect(await asked()).toEqual(["w:00000001", "w:00000002"]);
  });
});

describe("several answers in one press", () => {
  const said = (id: string, pick: ReviewPick, to: string | null = null) => ({
    id,
    pick,
    to,
    ticks: [],
    stamp: newId(),
  });
  const picks = async () =>
    (await getReview(me.id, DAY))!.rows.map((r) => [r.id, r.pick]);

  it("are drafts, saved together", async () => {
    const task = await put({ title: "Oil the hinges" });
    const due = await put({ title: "Fix the sprinkler", due: DAY });
    await suggest(
      { id: "w:00000001", kind: "match", taskId: task.id },
      { id: "w:00000002" },
    );
    const before = structuredClone(getStore().tasks);
    const { rev } = getStore().dailyReviews[0];
    const rows = [
      said("w:00000001", "done"),
      said("w:00000002", "add_open"),
      said(`t:${due.id}`, "move", "today"),
    ];
    expect(await answerReviewRows({ date: DAY, rows })).toEqual({ ok: true });
    expect(await picks()).toEqual([
      ["w:00000001", "done"],
      ["w:00000002", "add_open"],
      [`t:${due.id}`, "move"],
    ]);
    expect(getStore().dailyReviews[0].rev).toBe(rev + 1);
    expect(getStore().tasks).toEqual(before);
  });

  it("are saved without the ones that are refused, and it says how many", async () => {
    await suggest({ id: "w:00000001" }, { id: "w:00000002", state: "saved" });
    const rows = [
      said("w:00000002", "add_done"),
      said("w:00000009", "add_done"),
      said("w:00000001", "add_done"),
    ];
    expect(await answerReviewRows({ date: DAY, rows })).toEqual({
      ok: false,
      error: "2 of 3 could not be answered. This one is already saved.",
    });
    expect(await picks()).toEqual([
      ["w:00000001", "add_done"],
      ["w:00000002", null],
    ]);
  });

  it("answer a row once, however often it is named", async () => {
    const own = `m:${newId()}`;
    const work = { title: "Called the plumber", projectId: null, tagIds: [] };
    await writeReviewWork({ date: DAY, id: own, stamp: newId(), ...work });
    const rows = [said(own, "add_done"), said(own, "skip")];
    expect(await answerReviewRows({ date: DAY, rows })).toEqual({ ok: true });
    expect(await picks()).toEqual([]);
  });
});

describe("applying", () => {
  it("credits finished work to the day under review and touches nothing else", async () => {
    const task = await put({ title: "Oil the hinges", due: `${DAY}T14:00` });
    const answer = await pick(`t:${task.id}`, "done");
    expect(await apply([answer])).toEqual({
      ok: true,
      data: { saved: 1, failed: 0, passed: 0 },
    });
    const after = await read(task.id);
    expect(after).toEqual({
      ...task,
      status: "done",
      completedAt: DAY,
      updatedAt: after.updatedAt,
    });
    const report = dailyReport({
      today: TODAY,
      timezone: TZ,
      weekStart: "mon",
      tasks: [after],
      habits: [],
      habitEntries: [],
      notes: [],
    });
    expect(report.completed.map((t) => t.id)).toEqual([task.id]);
  });

  it("moves to the day it is applied, however late, and keeps the hour", async () => {
    const late = "2026-12-17";
    const task = await put({ title: "Call Leo", due: `${late}T09:30` });
    const answer = await pick(`t:${task.id}`, "move", {
      to: "today",
      date: late,
    });
    await apply([answer], { date: late });
    expect((await read(task.id)).due).toBe(`${TODAY}T09:30`);
    expect(await rowOf(`t:${task.id}`, late)).toMatchObject({
      state: "saved",
      result: "moved",
      dueBefore: `${late}T09:30`,
      dueAfter: `${TODAY}T09:30`,
    });
  });

  it("moves the days of work of a task that has no due date", async () => {
    const task = await put({
      title: "Paint",
      start: "2026-12-18",
      end: DAY,
      due: null,
    });
    await apply([await pick(`t:${task.id}`, "move", { to: "today" })]);
    const after = await read(task.id);
    expect(after.due).toBeNull();
    expect(isOn(after, TODAY)).toBe(true);
  });

  it("keeps a moved task in that day's numbers, though its plan was never saved", async () => {
    const done = await put({ title: "Oil the hinges", due: DAY });
    const moved = await put({ title: "Oil the gate", due: DAY });
    const plan = async () => {
      const view = await loadReview(me.id, DAY, {
        today: TODAY,
        timezone: TZ,
        life: "both",
      });
      return view && view !== "off" ? view.plan : null;
    };
    expect(await plan()).toMatchObject({ planned: 2, open: 2, whole: false });
    await apply([
      await pick(`t:${done.id}`, "done"),
      await pick(`t:${moved.id}`, "move", { to: "today" }),
    ]);
    expect(await plan()).toMatchObject({
      planned: 2,
      done: 1,
      moved: 1,
      open: 0,
      whole: false,
    });
  });

  it("adds work under its project, as the capture bar would, with tags that exist", async () => {
    const project = await projectOf(me, "Garden");
    const flag = await tagOf(me, "garden", project.id, true);
    const bugs = await tagOf(me, "bugs", null);
    await suggest({
      id: "w:00000001",
      projectId: project.id,
      tagIds: [bugs.id, "f".repeat(24)],
    });
    const tagsBefore = (await access.listTags(me.id)).length;
    await apply([await pick("w:00000001", "add_done")]);

    const [made] = await access.listTasks(me.id);
    expect(made).toMatchObject({
      title: "Write the watering guide",
      status: "done",
      completedAt: DAY,
      createdAt: TODAY,
      due: null,
      projectId: project.id,
      lifeArea: "personal",
    });
    expect(new Set(made.tagIds)).toEqual(
      new Set([flag.id, bugs.id, me.tags.personal]),
    );
    expect((await access.listTags(me.id)).length).toBe(tagsBefore);
  });

  it("saves the small things as one done task with a line for each", async () => {
    await suggest(
      { id: "w:00000001", title: "Called Leo", small: true },
      { id: "w:00000002", title: "Restarted Bluetooth", small: true },
      { id: "w:00000003", title: "Mended the gate" },
    );
    const line = { date: DAY, id: `m:${newId()}`, stamp: newId() };
    expect(await gatherSmall(line)).toEqual({ ok: true });
    expect(await gatherSmall({ ...line, stamp: newId() })).toEqual({ ok: true });
    expect(await titles()).toEqual([]);

    expect((await apply([line])).ok).toBe(true);
    const [made, ...rest] = await access.listTasks(me.id);
    expect(rest).toEqual([]);
    expect(made).toMatchObject({
      title: "Small things, Dec 21",
      status: "done",
      completedAt: DAY,
      subtasks: [
        { title: "Called Leo", done: true },
        { title: "Restarted Bluetooth", done: true },
      ],
    });
  });

  it("gives the small things back when their line is taken out", async () => {
    await suggest({ id: "w:00000001", title: "Called Leo", small: true });
    const line = { date: DAY, id: `m:${newId()}`, stamp: newId() };
    await gatherSmall(line);
    const again = { date: DAY, id: `m:${newId()}`, stamp: newId() };
    expect(await gatherSmall(again)).toMatchObject({ ok: false });
    await pick(line.id, "skip");
    expect(await rowOf(line.id)).toBeUndefined();
    expect(await gatherSmall(again)).toEqual({ ok: true });
  });

  it("keeps what was said about the work on the task it adds", async () => {
    await suggest({ id: "w:00000001", said: "Wrote it. It is on the site." });
    await apply([await pick("w:00000001", "add_done")]);
    const [made] = await access.listTasks(me.id);
    expect(made.description).toBe("Wrote it. It is on the site.");
  });

  it("adds open work with the date it was given, or none", async () => {
    await suggest({ id: "w:00000001", title: "A" }, { id: "w:00000002", title: "B" });
    await apply([
      await pick("w:00000001", "add_open", { to: "today" }),
      await pick("w:00000002", "add_open"),
    ]);
    const made = new Map(
      (await access.listTasks(me.id)).map((t) => [t.title, t]),
    );
    expect(made.get("A")).toMatchObject({ status: "todo", due: TODAY });
    expect(made.get("B")).toMatchObject({ due: null, completedAt: null });
  });

  it("ticks only the checklist items that were ticked here", async () => {
    const task = await put({
      title: "Ship it",
      subtasks: [
        { id: "s1", title: "Build", done: false },
        { id: "s2", title: "Test", done: false },
      ],
    });
    await suggest({
      id: "w:00000001",
      kind: "match",
      taskId: task.id,
      likelyTicks: ["s1", "s2"],
    });
    await apply([await pick("w:00000001", "still_open", { ticks: ["s1"] })]);
    const after = await read(task.id);
    expect(after.status).toBe("todo");
    expect(after.subtasks.map((s) => s.done)).toEqual([true, false]);
  });

  it("closes a no without touching the task", async () => {
    const task = await put({ title: "Oil the hinges", due: DAY });
    await suggest({ id: "w:00000001" });
    const answers = [
      await pick(`t:${task.id}`, "leave"),
      await pick("w:00000001", "skip"),
    ];
    expect(await apply(answers)).toMatchObject({ data: { saved: 2 } });
    expect(await read(task.id)).toEqual(task);
    expect(await titles()).toEqual(["Oil the hinges"]);
    expect(await rowOf("w:00000001")).toMatchObject({
      state: "saved",
      result: "kept",
    });
  });

  it("applies only what was sent, and only the answer that was on the screen", async () => {
    await suggest({ id: "w:00000001", title: "A" }, { id: "w:00000002", title: "B" });
    const old = await pick("w:00000001", "add_done");
    // Another tab renames it after the preview was drawn here.
    await writeReviewWork({
      date: DAY,
      id: "w:00000001",
      stamp: newId(),
      title: "A, renamed",
      projectId: null,
      tagIds: [],
    });
    await pick("w:00000002", "add_done");
    expect(await apply([old])).toMatchObject({
      data: { saved: 0, failed: 0, passed: 1 },
    });
    expect(await titles()).toEqual([]);
    expect(await rowOf("w:00000001")).toMatchObject({
      state: "open",
      pick: "add_done",
      title: "A, renamed",
    });
  });

  it("refuses once the day changed under the page", async () => {
    await suggest({ id: "w:00000001" });
    const answer = await pick("w:00000001", "add_open", { to: "today" });
    vi.setSystemTime(new Date("2026-12-23T12:00:00.000Z"));
    const res = await apply([answer]);
    expect(res).toMatchObject({ ok: false });
    expect(await titles()).toEqual([]);
  });
});

describe("applying twice", () => {
  it("makes one task on a double click, and says the rest is being saved", async () => {
    await suggest({ id: "w:00000001" });
    const answer = await pick("w:00000001", "add_done");
    const both = await Promise.all([apply([answer]), apply([answer])]);
    expect(both.every((r) => r.ok)).toBe(true);
    expect(await titles()).toEqual(["Write the watering guide"]);
    // And once more after it is long saved.
    expect(await apply([answer])).toMatchObject({ data: { saved: 1 } });
    expect(await titles()).toHaveLength(1);
  });

  it("makes one task when the first answer was lost on the way back", async () => {
    await suggest({ id: "w:00000001" });
    const answer = await pick("w:00000001", "add_done");
    insert.next = "land, then lose the answer";
    expect(await apply([answer])).toMatchObject({ data: { saved: 1 } });
    await apply([answer]);
    expect(await titles()).toHaveLength(1);
  });

  it("can be tried again when nothing was made, and then makes one", async () => {
    await suggest({ id: "w:00000001" });
    const answer = await pick("w:00000001", "add_done");
    insert.next = "stay on the way";
    expect(await apply([answer])).toMatchObject({ data: { failed: 1 } });
    expect(await rowOf("w:00000001")).toMatchObject({
      state: "failed",
      problem: "This did not get saved. Apply it again.",
    });
    expect(await apply([answer])).toMatchObject({ data: { saved: 1 } });
    expect(await titles()).toHaveLength(1);
  });

  it("makes no second task when the first one lands in the middle of the retry", async () => {
    await suggest({ id: "w:00000001" });
    const answer = await pick("w:00000001", "add_done");
    insert.next = "stay on the way";
    expect(await apply([answer])).toMatchObject({ data: { failed: 1 } });
    insert.next = "let the one on its way land first";
    expect(await apply([answer])).toMatchObject({ data: { saved: 1 } });
    expect(await titles()).toHaveLength(1);
  });

  it("finds the task a stopped server left behind instead of making another", async () => {
    await suggest({ id: "w:00000001" });
    const answer = await pick("w:00000001", "add_done");
    await apply([answer]);
    // As if the server had stopped right after the task went in.
    await changeReview(me.id, DAY, TZ, (review) => ({
      ...review,
      rows: review.rows.map((r) => ({
        ...r,
        state: "saving" as const,
        taskId: null,
        result: null,
        savedAt: null,
      })),
    }));
    expect(await apply([answer])).toMatchObject({ data: { passed: 1 } });
    vi.setSystemTime(new Date(Date.parse(NOW) + 2 * 60_000));
    expect(await apply([answer])).toMatchObject({ data: { saved: 1 } });
    expect(await titles()).toHaveLength(1);
  });

  it("lets a stuck line be answered again once its save is long over", async () => {
    const task = await put({ title: "Oil the hinges", due: DAY });
    const id = `t:${task.id}`;
    await pick(id, "done");
    await changeReview(me.id, DAY, TZ, (review) => ({
      ...review,
      rows: review.rows.map((r) => ({
        ...r,
        state: "saving" as const,
        opId: newId(),
        triedAt: NOW,
      })),
    }));
    expect((await pick(id, "leave")).res).toMatchObject({ ok: false });
    vi.setSystemTime(new Date(Date.parse(NOW) + 2 * 60_000));
    expect((await pick(id, "leave")).res).toMatchObject({ ok: true });
  });
});

describe("when things changed since the answer", () => {
  it("asks again about a task somebody gave another date", async () => {
    const task = await put({ title: "Oil the hinges", due: DAY });
    const answer = await pick(`t:${task.id}`, "done");
    await ownTasks.updateTask(me.id, task.id, { due: "2026-12-30" });
    await apply([answer]);
    expect(await read(task.id)).toMatchObject({
      status: "todo",
      due: "2026-12-30",
    });
    expect(await rowOf(`t:${task.id}`)).toMatchObject({
      state: "open",
      pick: null,
      changed: false,
      problem: "Its date changed after you answered. Pick again.",
    });
  });

  it("leaves alone what was finished meanwhile, with the day it was finished", async () => {
    const task = await put({ title: "Oil the hinges", due: DAY });
    const answer = await pick(`t:${task.id}`, "done");
    await ownTasks.updateTask(me.id, task.id, {
      status: "done",
      completedAt: TODAY,
    });
    expect(await apply([answer])).toMatchObject({ data: { saved: 1 } });
    expect((await read(task.id)).completedAt).toBe(TODAY);
    expect(await rowOf(`t:${task.id}`)).toMatchObject({ result: "already" });
  });

  it("saves the others when one can't be, and says why", async () => {
    const gone = await put({ title: "Oil the hinges", due: DAY });
    const fine = await put({ title: "Call Leo", due: DAY });
    const answers = [
      await pick(`t:${gone.id}`, "done"),
      await pick(`t:${fine.id}`, "done"),
    ];
    await ownTasks.deleteTask(me.id, gone.id);
    expect(await apply(answers)).toMatchObject({
      data: { saved: 1, failed: 1 },
    });
    expect((await read(fine.id)).status).toBe("done");
    expect((await rowOf(`t:${gone.id}`))?.state).toBe("failed");
  });

  it("holds a task whose ticket is a colleague's, and never writes to it", async () => {
    const [seeded] = getStore().settings;
    await insertSettings({
      ...seeded,
      _id: newId(),
      userId: me.id,
      jiraTokenLast4: "1234",
    });
    const task = await put({
      title: "Rotate the keys",
      due: DAY,
      ticketUrl: "https://jira.example.com/browse/ABC-1",
      ticketMine: false,
    });
    expect((await pick(`t:${task.id}`, "done")).res).toMatchObject({
      ok: false,
      error: expect.stringContaining("ABC-1 is not assigned to you"),
    });
  });

  it("keeps out of a project somebody was taken out of, or can only look at", async () => {
    const ana = await account("Ana");
    const shared = await projectOf(me, "Game Dev Ops");
    await tagOf(me, "game-dev-ops", shared.id, true);
    await letIn(me, shared, ana, "editor");
    const task = await put({
      title: "Fix the gate",
      due: DAY,
      projectId: shared.id,
    });
    session.userId = ana.id;
    await suggest({ id: "w:00000001", projectId: shared.id });
    const answers = [
      await pick(`t:${task.id}`, "done"),
      await pick("w:00000001", "add_done"),
    ];
    expect(answers.every((a) => a.res.ok)).toBe(true);

    const [member] = await listMemberships(ana.id);
    await setPersonRole(me.id, member.id, "viewer");
    expect(await apply(answers)).toMatchObject({ data: { saved: 0, failed: 2 } });
    expect(await rowOf("w:00000001")).toMatchObject({
      problem: "You can view Game Dev Ops, not add to it.",
    });
    session.userId = me.id;
    expect((await read(task.id)).status).toBe("todo");
    expect(await titles()).toEqual(["Fix the gate"]);
  });

  it("does add to a shared project somebody can write in, as its owner's row", async () => {
    const ana = await account("Ana");
    const shared = await projectOf(me, "Game Dev Ops");
    await tagOf(me, "game-dev-ops", shared.id, true);
    await letIn(me, shared, ana, "editor");
    session.userId = ana.id;
    await suggest({ id: "w:00000001", projectId: shared.id });
    const answer = await pick("w:00000001", "add_done");
    insert.next = "land, then lose the answer";
    await apply([answer]);
    session.userId = me.id;
    const [made] = await access.listTasks(me.id);
    expect(made).toMatchObject({ status: "done", completedAt: DAY });
    expect(await titles()).toHaveLength(1);
  });
});

describe("the page", () => {
  it("keeps one person's review out of another's", async () => {
    await suggest({ id: "w:00000001", title: "Mine alone" });
    const leo = await account("Leo");
    const asked = { today: TODAY, timezone: TZ, life: "both" as const };
    const his = await loadReview(leo.id, DAY, asked);
    expect(JSON.stringify(his)).not.toContain("Mine alone");
    expect(await loadReview(me.id, DAY, asked)).toMatchObject({
      open: 1,
      pending: 1,
    });
  });

  it("goes out without the review when it can't be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await suggest({ id: "w:00000001" });
    getStore().dailyReviews[0].rows = "junk" as never;
    const asked = { today: TODAY, timezone: TZ, life: "both" as const };
    expect(await loadReview(me.id, DAY, asked)).toBeNull();
  });
});
