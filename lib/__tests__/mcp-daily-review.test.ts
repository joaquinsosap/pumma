// What a connected helper can do to yesterday's review: hand in a draft, look
// up what came of it, and nothing to a task.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ZodType } from "zod/v4";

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

import {
  answerReviewRows,
  applyReview,
  gatherSmall,
  linkReviewRow,
  writeReviewWork,
} from "@/lib/actions/daily-review";
import { MAX_SUGGESTIONS, saysTooMuch } from "@/lib/daily-review/intake";
import { loadReview } from "@/lib/daily-review/load-server";
import { getReview } from "@/lib/db/daily-reviews";
import * as ownTasks from "@/lib/db/tasks";
import { MCP_SCOPE } from "@/lib/mcp/config";
import type { McpCaller } from "@/lib/mcp/context";
import { runTool, type McpToolDef } from "@/lib/mcp/registry";
import { MCP_TOOLS } from "@/lib/mcp/tools";
import { settingsToDto, type Task } from "@/lib/schemas";
import type { ReviewPick } from "@/lib/schemas/daily-review";
import { getStore, newId, resetStore } from "@/lib/store/memory";
import {
  account,
  letIn,
  projectOf,
  tagOf,
  taskOf,
  type Account,
} from "./sharing-fixture";
import { DAY, NOW, TODAY, TZ } from "./daily-review-fixture";

let me: Account;
beforeEach(async () => {
  vi.useFakeTimers({ now: new Date(NOW), toFake: ["Date"] });
  resetStore();
  getStore().tasks = [];
  me = await account("Olga");
  session.userId = me.id;
  session.timezone = TZ;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

type Allowed = { scopes?: string[]; create?: boolean };
function caller(
  who: Account,
  { scopes = [MCP_SCOPE.read, MCP_SCOPE.write], create = true }: Allowed = {},
): McpCaller {
  const settings = settingsToDto(getStore().settings[0], []);
  return {
    userId: who.id,
    clientId: "helper",
    scopes: new Set(scopes),
    settings: {
      ...settings,
      mcp: { ...settings.mcp, enabled: true, allowCreate: create },
    },
    timeZone: TZ,
  };
}

type Reply = Record<string, unknown> & {
  ok?: boolean;
  items: { key: string; landed?: string; refused?: string }[];
  message?: string;
};
/** Call a tool the way a client does: parsed by its schema, then gated. */
async function callTool(name: string, input: unknown, who = me, allowed?: Allowed) {
  const tool = (MCP_TOOLS as unknown as McpToolDef<ZodType>[]).find(
    (t) => t.name === name,
  )!;
  const parsed = tool.inputSchema.parse(input);
  const res = await runTool(tool, caller(who, allowed))(parsed);
  if ("isError" in res) throw new Error(res.content[0].text);
  return (res.structuredContent as { result: Reply }).result;
}

const K = ["0a0a0a01", "0a0a0a02", "0a0a0a03"];
const work = (over: Record<string, unknown> = {}) => ({
  key: K[0],
  title: "Write the watering guide",
  why: "The file was saved after two sessions",
  likely: "done",
  ...over,
});
const draft = (over: Record<string, unknown> = {}) => ({
  date: DAY,
  timezone: TZ,
  revision: "1",
  generatedAt: "2026-12-22T03:10:00-03:00",
  coverage: [{ source: "Coding sessions", state: "full" }],
  items: [work()],
  ...over,
});
const submit = (over: Record<string, unknown> = {}, who = me, a?: Allowed) =>
  callTool("submit_daily_review", draft(over), who, a);
const put = (over: Partial<Task> & { title: string }, who = me) =>
  ownTasks.insertTask(taskOf(who, over));
const rowOf = async (key: string) =>
  (await getReview(me.id, DAY))?.rows.find((r) => r.id === `w:${key}`);
const page = () =>
  loadReview(session.userId, DAY, { today: TODAY, timezone: TZ, life: "both" });

async function answer(key: string, pick: ReviewPick) {
  const stamp = newId();
  const id = `w:${key}`;
  const rows = [{ id, pick, to: null, ticks: [], stamp }];
  expect(await answerReviewRows({ date: DAY, rows })).toEqual({ ok: true });
  return { id, stamp };
}
const apply = (rows: { id: string; stamp: string }[]) =>
  applyReview({ date: DAY, today: TODAY, life: "both", rows });

describe("handing in a draft", () => {
  it("puts it in front of the person and changes no task", async () => {
    const task = await put({ title: "Oil the hinges" });
    const before = structuredClone(getStore().tasks);
    const res = await submit({
      items: [
        work(),
        work({ key: K[1], taskId: task.id, title: "Oil the hinges" }),
      ],
      loose: [{ count: 4 }],
    });
    expect(res).toMatchObject({
      ok: true,
      date: DAY,
      items: [
        { key: K[0], landed: "added" },
        { key: K[1], landed: "added" },
      ],
    });
    expect(getStore().tasks).toEqual(before);
    expect(await page()).toMatchObject({
      notes: "here",
      open: 2,
      finished: [{ title: "Oil the hinges", likely: "done", pick: null }],
      missing: [{ title: "Write the watering guide", pick: null }],
      coverage: [{ source: "Coding sessions", state: "full" }],
      loose: [{ project: null, count: 4 }],
    });
  });

  it("writes nothing the second time, and answers with the first receipt", async () => {
    const first = await submit();
    const stored = structuredClone(getStore().dailyReviews);
    vi.setSystemTime(new Date(Date.parse(NOW) + 60_000));
    const again = await submit();
    expect(again.items).toEqual([{ key: K[0], landed: "unchanged" }]);
    expect(again.receivedAt).toBe(first.receivedAt);
    expect(getStore().dailyReviews).toEqual(stored);
  });

  it("keeps edits, skips and saved lines through a later, different draft", async () => {
    const items = K.map((key, i) => work({ key, title: `Work ${i}` }));
    await submit({ items });
    await writeReviewWork({
      date: DAY,
      id: `w:${K[0]}`,
      stamp: newId(),
      title: "In my words",
      projectId: null,
      tagIds: [],
    });
    await answer(K[1], "skip");
    await apply([await answer(K[2], "add_done")]);

    const res = await submit({
      generatedAt: "2026-12-22T06:00:00-03:00",
      items: items.map((it) => ({ ...it, title: `${it.title}, again` })),
    });
    expect(res.items.map((i) => i.landed)).toEqual(["updated", "kept", "kept"]);
    expect(await rowOf(K[0])).toMatchObject({
      title: "In my words",
      changed: true,
      pick: null,
    });
    expect(await rowOf(K[1])).toMatchObject({ pick: "skip", title: "Work 1" });
    expect(await rowOf(K[2])).toMatchObject({ state: "saved", title: "Work 2" });
  });

  it("leaves out an older draft that arrives after a newer one", async () => {
    await submit({ generatedAt: "2026-12-22T06:00:00-03:00" });
    const stored = structuredClone(getStore().dailyReviews);
    const res = await submit({ items: [work({ title: "Old news" })] });
    expect(res).toMatchObject({ ok: true, superseded: true, items: [] });
    expect(getStore().dailyReviews).toEqual(stored);
  });

  it("keeps a line that is missing from the next draft", async () => {
    await submit();
    await submit({ generatedAt: "2026-12-22T06:00:00-03:00", items: [] });
    expect(await rowOf(K[0])).toBeDefined();
  });

  it("takes no more lines than a day can hold", async () => {
    const some = (from: number, n: number) =>
      Array.from({ length: n }, (_, i) =>
        work({ key: (from + i).toString(16).padStart(8, "0"), title: `W${i}` }),
      );
    await submit({ items: some(0, MAX_SUGGESTIONS) });
    const res = await submit({
      generatedAt: "2026-12-22T06:00:00-03:00",
      items: some(500, 1),
    });
    expect(res.items).toEqual([{ key: "000001f4", refused: "day_full" }]);
  });
});

describe("what is not taken", () => {
  it.each([
    ["today", { date: TODAY }],
    ["a day to come", { date: "2027-02-01" }],
    ["a day long gone", { date: "2026-03-01" }],
    ["a date that is none", { date: "2026-11-31" }],
    ["no real timezone", { timezone: "Mars/Olympus" }],
    ["a clock that runs ahead", { generatedAt: "2027-01-01T00:00:00Z" }],
  ])("a draft for %s", async (_what, over) => {
    expect((await submit(over)).ok).toBe(false);
    expect(getStore().dailyReviews).toEqual([]);
  });

  it.each([
    ["another shape of date", { date: "21/12/2026" }],
    ["too many items", { items: Array.from({ length: 81 }, (_, i) => work({ key: `${10000000 + i}` })) }],
    ["the same key twice", { items: [work(), work()] }],
    ["a title too long", { items: [work({ title: "a".repeat(201) })] }],
    ["no title", { items: [work({ title: "  " })] }],
    ["several lines", { items: [work({ why: "one\ntwo" })] }],
    ["an answer", { items: [work({ pick: "done" })] }],
    ["a transcript", { items: [work({ evidence: "..." })] }],
    ["somebody to do it as", { userId: "f".repeat(24) }],
    ["an order to apply", { apply: true }],
  ])("a payload with %s", async (_what, over) => {
    await expect(submit(over)).rejects.toThrow();
    expect(getStore().dailyReviews).toEqual([]);
  });

  it("an item with ids that are not this account's, while the rest lands", async () => {
    const leo = await account("Leo");
    const theirs = await put({ title: "Leo's own" }, leo);
    const project = await projectOf(leo, "Leo's house");
    const tag = await tagOf(leo, "leo", null);
    const res = await submit({
      items: [
        work(),
        work({ key: K[1], taskId: theirs.id }),
        work({ key: K[2], projectId: project.id }),
        work({ key: "0a0a0a04", tagIds: [tag.id] }),
      ],
      loose: [{ projectId: project.id, count: 2 }],
    });
    expect(res.items).toEqual([
      { key: K[0], landed: "added" },
      { key: K[1], refused: "unknown_task" },
      { key: K[2], refused: "unknown_project" },
      { key: "0a0a0a04", refused: "unknown_tag" },
    ]);
    const stored = JSON.stringify(getStore().dailyReviews);
    for (const id of [theirs.id, project.id, tag.id]) {
      expect(stored).not.toContain(id);
    }
    expect((await getReview(me.id, DAY))?.loose).toEqual([
      { projectId: null, count: 2 },
    ]);
  });

  it("work in a shared project the person can only look at", async () => {
    const ana = await account("Ana");
    const shared = await projectOf(ana, "Game Dev Ops");
    await tagOf(ana, "game-dev-ops", shared.id, true);
    const task = await put({ title: "Gate", projectId: shared.id }, ana);
    await letIn(ana, shared, me, "viewer");
    const res = await submit({
      items: [
        work({ taskId: task.id }),
        work({ key: K[1], projectId: shared.id }),
      ],
    });
    expect(res.items.map((i) => i.refused)).toEqual(["view_only", "view_only"]);
  });

  it("a second item on the same task, and says so", async () => {
    const task = await put({ title: "Oil the hinges" });
    const res = await submit({
      items: [work({ taskId: task.id }), work({ key: K[1], taskId: task.id })],
    });
    expect(res.items[1]).toEqual({ key: K[1], refused: "same_task" });
  });

  it("a checklist item the task does not have", async () => {
    const task = await put({ title: "Oil the hinges" });
    const res = await submit({
      items: [work({ taskId: task.id, likelyTicks: ["nope"] })],
    });
    expect(res.items[0].refused).toBe("unknown_checklist_item");
  });

  it.each([
    "Edit /Users/someone/work/notes.md",
    "See ~/secret/plan",
    "Read https://example.com/x",
    "Mail ana@example.com",
    `Rotate sk-${"a1B2".repeat(8)}`,
    "Session 0f8fad5b-d9cb-469f-a165-70867728950e",
    "Open C:\\Users\\someone",
  ])("a line that is no summary: %s", async (title) => {
    expect((await submit({ items: [work({ title })] })).items[0].refused).toBe(
      "not_a_summary",
    );
    expect((await getReview(me.id, DAY))?.rows).toEqual([]);
  });

  it("but plain titles are fine", () => {
    for (const title of [
      "Fix the and/or toggle",
      "Move 3/4 of the plants",
      "Write the PUMMA one-capture-surface-for-everything guide",
      "Ship v2.1.0 on 2026-12-21",
      "Reply @ the meeting",
    ]) {
      expect(saysTooMuch(title), title).toBe(false);
    }
  });

  it("anything without leave to write, or with reviews switched off", async () => {
    await expect(submit({}, me, { create: false })).rejects.toThrow(
      "Creating items over MCP is disabled",
    );
    await expect(
      submit({}, me, { scopes: [MCP_SCOPE.read] }),
    ).rejects.toThrow("not granted permission");
    vi.stubEnv("DAILY_REVIEW", "0");
    expect((await submit()).ok).toBe(false);
    expect(getStore().dailyReviews).toEqual([]);
  });
});

describe("what a helper says around a line", () => {
  it("lands with it, and only points at tasks this account has", async () => {
    const done = await put({ title: "Mend the gate", status: "done" });
    const gone = newId();
    await submit({
      items: [
        work({
          asks: false,
          said: "Mended the gate. It closes.",
          cards: [gone, done.id],
          maybeTaskId: gone,
        }),
      ],
    });
    expect(await rowOf(K[0])).toMatchObject({
      asks: false,
      said: "Mended the gate. It closes.",
      cards: [done.id],
      maybeTaskId: null,
    });
  });

  it("drops sentences that say too much and keeps the line", async () => {
    const said = "Saved in /Users/olga/garden/plan.md today.";
    expect(saysTooMuch(said)).toBe(true);
    const res = await submit({ items: [work({ said })] });
    expect(res.items).toEqual([{ key: K[0], landed: "added" }]);
    expect(await rowOf(K[0])).toMatchObject({ said: "" });
  });
});

describe("looking up what became of it", () => {
  it("says what can be said around a line, so a helper never sends more", async () => {
    expect(await lookUp()).toMatchObject({
      accepts: ["said", "cards", "asks", "maybeTaskId", "small"],
    });
  });

  it("counts small things saved together as decided, on no task of their own", async () => {
    await submit({
      items: [
        work({ small: true }),
        work({ key: K[1], title: "Called Leo", small: true }),
      ],
    });
    const line = { id: `m:${newId()}`, stamp: newId() };
    await gatherSmall({ date: DAY, ...line });
    await apply([line]);
    const [day] = (await lookUp()).days;
    expect(day.items).toMatchObject([
      { key: K[0], state: "saved", result: "kept", taskId: null },
      { key: K[1], state: "saved", result: "kept", taskId: null },
    ]);
  });

  const lookUp = async (input: unknown = {}, who = me) =>
    (await callTool("get_daily_review", input, who)) as unknown as {
      on: boolean;
      days: {
        date: string;
        received: null | { revision: string };
        items: Record<string, unknown>[];
      }[];
    };

  it("tells a day with a draft from one without, oldest first", async () => {
    await submit();
    const { days } = await lookUp({ days: 3 });
    expect(days.map((d) => [d.date, d.received?.revision ?? null])).toEqual([
      ["2026-12-19", null],
      ["2026-12-20", null],
      [DAY, "1"],
    ]);
  });

  it("gives back the answers, with the right task after a wrong match", async () => {
    const wrong = await put({ title: "Oil the hinges" });
    const right = await put({ title: "Oil the gate" });
    await submit({
      items: [
        work({ taskId: wrong.id }),
        work({ key: K[1], title: "Prune the vines" }),
        work({ key: K[2], title: "Chatter" }),
      ],
    });
    await linkReviewRow({
      date: DAY,
      id: `w:${K[0]}`,
      stamp: newId(),
      taskId: right.id,
    });
    await apply([
      await answer(K[0], "done"),
      await answer(K[1], "add_done"),
      await answer(K[2], "skip"),
    ]);
    const [day] = (await lookUp()).days;
    expect(day.items).toMatchObject([
      { key: K[0], state: "saved", pick: "done", taskId: right.id, edited: true },
      { key: K[1], state: "saved", pick: "add_done", result: "added" },
      { key: K[2], state: "saved", pick: "skip", result: "kept" },
    ]);
  });

  it("counts work as decided once its task was answered about on another line", async () => {
    const task = await put({ title: "Oil the hinges" });
    await submit({ items: [work({ taskId: task.id }), work({ key: K[1] })] });
    const line = { date: DAY, id: `w:${K[1]}`, stamp: newId() };
    await linkReviewRow({ ...line, taskId: task.id });
    const states = async () => (await lookUp()).days[0].items.map((i) => i.state);
    expect(await states()).toEqual(["open", "open"]);
    await apply([await answer(K[0], "still_open")]);
    const [day] = (await lookUp()).days;
    expect(day.items).toMatchObject([
      { key: K[0], state: "saved", pick: "still_open" },
      { key: K[1], state: "saved", pick: null, taskId: task.id, edited: true },
    ]);
  });

  it("counts work as decided once its task was finished elsewhere or answered by its date", async () => {
    const [done, moved, open] = await Promise.all(
      ["Oil the hinges", "Oil the gate", "Oil the pump"].map((title) =>
        put({ title, due: DAY }),
      ),
    );
    await submit({
      items: [done, moved, open].map((t, i) =>
        work({ key: K[i], title: `Work ${i}`, taskId: t.id }),
      ),
    });
    await ownTasks.updateTask(me.id, done.id, {
      status: "done",
      completedAt: DAY,
    });
    const id = `t:${moved.id}`;
    const stamp = newId();
    const said = { id, stamp, pick: "move" as const, to: "today", ticks: [] };
    const moves = answerReviewRows({ date: DAY, rows: [said] });
    expect(await moves).toEqual({ ok: true });
    const before = (await lookUp()).days[0].items;
    expect(before.map((i) => i.state)).toEqual(["saved", "open", "open"]);
    await apply([{ id, stamp }]);
    const [day] = (await lookUp()).days;
    expect(day.items).toMatchObject([
      { key: K[0], state: "saved", pick: null, result: "already" },
      { key: K[1], state: "saved", pick: null, result: "kept" },
      { key: K[2], state: "open", pick: null, result: null },
    ]);
  });

  it("shows only the caller's own", async () => {
    await submit();
    const leo = await account("Leo");
    expect((await lookUp({}, leo)).days).toEqual([
      { date: DAY, received: null, items: [] },
    ]);
  });

  it("does not list what the person added by hand", async () => {
    await submit();
    await writeReviewWork({
      date: DAY,
      id: `m:${newId()}`,
      stamp: newId(),
      title: "Private errand",
      projectId: null,
      tagIds: [],
      pick: "add_done",
    });
    expect(JSON.stringify(await lookUp())).not.toContain("Private errand");
  });
});

describe("reading every task", () => {
  type Listed = {
    total: number;
    next?: string | null;
    tasks: { id: string; title: string }[];
  };
  const list = async (input: unknown) =>
    (await callTool("list_tasks", input)) as unknown as Listed;

  it("misses none and repeats none while tasks come, go and move in between", async () => {
    const made: Task[] = [];
    for (let i = 0; i < 7; i++) made.push(await put({ title: `T${i}` }));
    const seen: string[] = [];
    let cursor: string | null = "start";
    for (let turn = 0; cursor; turn++) {
      const got: Listed = await list({ cursor, limit: 3 });
      seen.push(...got.tasks.map((t) => t.id));
      cursor = got.next!;
      if (turn === 0) {
        await ownTasks.deleteTask(me.id, seen[0]);
        await ownTasks.updateTask(me.id, seen[1], { order: 99, status: "done" });
      }
    }
    expect(new Set(seen).size).toBe(seen.length);
    expect(new Set(seen)).toEqual(new Set(made.map((t) => t.id)));
  });

  it("says how many there are, and stops when they end", async () => {
    for (let i = 0; i < 4; i++) await put({ title: `T${i}` });
    const first = await list({ cursor: "start", limit: 2 });
    expect(first).toMatchObject({ total: 4 });
    const last = await list({ cursor: first.next, limit: 2 });
    expect(last).toMatchObject({ total: 4, next: null });
  });

  it("gives what matching needs, with the day it was finished on the user's calendar", async () => {
    const tag = await tagOf(me, "bugs", null);
    await put({
      title: "Ship it",
      status: "done",
      tagIds: [tag.id],
      // 22:30 on the 21st in Montevideo.
      completedAt: "2026-12-22T01:30:00.000Z",
      subtasks: [{ id: "s1", title: "Build", done: true }],
    });
    expect((await list({ detail: true })).tasks[0]).toMatchObject({
      tags: [{ id: tag.id, name: "bugs" }],
      lifeArea: "personal",
      completedOn: DAY,
      subtasks: [{ id: "s1", title: "Build", done: true }],
    });
    expect((await list({})).tasks[0]).not.toHaveProperty("tags");
  });
});
