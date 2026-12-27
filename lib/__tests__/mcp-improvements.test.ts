// What a connected helper can do to the improvements: offer, read what was
// picked, say how it goes, and write down an answer the user gave it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ZodType } from "zod/v4";
import { changeImprovement, listImprovements } from "@/lib/db/improvements";
import { improvementId } from "@/lib/improvements/id";
import { pressed, type Press } from "@/lib/improvements/rules";
import { openUploadKey } from "@/lib/improvements/upload-key";
import { MCP_SCOPE } from "@/lib/mcp/config";
import type { McpCaller } from "@/lib/mcp/context";
import { runTool, type McpToolDef } from "@/lib/mcp/registry";
import { MCP_TOOLS } from "@/lib/mcp/tools";
import { settingsToDto } from "@/lib/schemas";
import { getStore, resetStore } from "@/lib/store/memory";
import { NOW } from "./improvement-fixture";

const ME = "ana";
type Allowed = { scopes?: string[]; create?: boolean; update?: boolean };
const caller = (
  userId: string,
  {
    scopes = [MCP_SCOPE.read, MCP_SCOPE.write],
    create = true,
    update = true,
  }: Allowed = {},
): McpCaller => {
  const settings = settingsToDto(getStore().settings[0], []);
  const mcp = { ...settings.mcp, enabled: true };
  return {
    userId,
    clientId: "helper",
    scopes: new Set(scopes),
    settings: {
      ...settings,
      mcp: { ...mcp, allowCreate: create, allowUpdate: update },
    },
    timeZone: "UTC",
  };
};

type Reply = {
  ok?: boolean;
  message?: string;
  state?: string;
  items: { key: string; landed?: string; refused?: string; pictures?: string[] }[];
  upload?: { key: string; url: string } | null;
  toBuild: Record<string, unknown>[];
  waiting: Record<string, unknown>[];
  turnedDown: Record<string, unknown>[];
  built: Record<string, unknown>[];
};
/** Call a tool the way a client does: parsed by its schema, then gated. */
async function callTool(
  name: string,
  input: unknown,
  who = ME,
  allowed?: Allowed,
): Promise<Reply> {
  const tool = (MCP_TOOLS as unknown as McpToolDef<ZodType>[]).find(
    (t) => t.name === name,
  )!;
  const parsed = tool.inputSchema.parse(input);
  const res = await runTool(tool, caller(who, allowed))(parsed);
  if ("isError" in res) throw new Error(res.content[0].text);
  return (res.structuredContent as { result: Reply }).result;
}

const K = ["0a0a0a01", "0a0a0a02", "0a0a0a03"];
const item = (over: Record<string, unknown> = {}) => ({
  key: K[0],
  title: "Water the plants by itself",
  what: "A plant that dries out gets water without a tap.",
  where: "Garden",
  size: "small",
  link: "https://example.com/plan#water",
  options: [
    { name: "Every morning", line: "At seven, all of them." },
    { name: "When dry", line: "Only the ones that need it." },
  ],
  suggested: "B",
  why: "It wastes no water.",
  ...over,
});
const offer = (...items: Record<string, unknown>[]) =>
  callTool("offer_improvements", { items: items.length ? items : [item()] });
const read = () => callTool("get_improvements", {});
const report = (over: Record<string, unknown>) =>
  callTool("report_improvement", { key: K[0], ...over });
const say = (answer: string, words = "yes do that one", key = K[0]) =>
  callTool("pick_improvement", { key, answer, words });
const all = () => listImprovements(ME, "2000-01-01T00:00:00.000Z");

/** Presses it on the page. */
const press = (key: string, p: Press) =>
  changeImprovement(ME, improvementId(ME, key), (i) => {
    const next = i && pressed(i, p, new Date().toISOString());
    if (typeof next === "string") throw new Error(next);
    return next;
  });
const pickedAt = async () => (await read()).toBuild[0].pickedAt;
const later = (minutes: number) =>
  vi.setSystemTime(new Date(Date.parse(NOW) + minutes * 60_000));

beforeEach(() => {
  resetStore();
  vi.useFakeTimers({ now: new Date(NOW), toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("offering", () => {
  it("puts it in front of the user, picked by nobody", async () => {
    const res = await offer();
    expect(res).toMatchObject({
      ok: true,
      items: [{ key: K[0], landed: "added", pictures: ["now", "a", "b"] }],
    });
    expect(await all()).toMatchObject([
      { state: "waiting", pick: null, suggested: 1, asked: true, key: K[0] },
    ]);
  });

  it("hands out a key for the pictures of these ones, and of nobody else's", async () => {
    const res = await offer(item(), item({ key: K[1] }));
    expect(res.upload?.url).toMatch(/\/api\/improvements\/pictures$/);
    expect(await openUploadKey(res.upload!.key)).toEqual({
      userId: ME,
      clientId: "helper",
      improvementIds: [K[0], K[1]].map((k) => improvementId(ME, k)),
    });
  });

  it("said twice makes one, and leaves an answer alone", async () => {
    await offer();
    expect((await offer()).items[0].landed).toBe("unchanged");
    expect((await offer(item({ title: "Water them" }))).items[0].landed).toBe(
      "updated",
    );
    await press(K[0], { kind: "pick", option: 0 });
    const res = await offer(item({ title: "Something else" }));
    expect(res.items).toEqual([{ key: K[0], landed: "kept" }]);
    // Nothing to send pictures for.
    expect(res.upload).toBeNull();
    expect(await all()).toMatchObject([{ title: "Water them", pick: 0 }]);
  });

  it("takes the good ones when one is not", async () => {
    const res = await offer(
      item(),
      item({ key: K[1], what: "See /Users/ana/garden/plan.md" }),
      item({ key: K[2], options: [], suggested: "B" }),
    );
    expect(res.items).toMatchObject([
      { landed: "added" },
      { refused: "not_a_summary" },
      { refused: "no_such_option" },
    ]);
    expect(await all()).toHaveLength(1);
  });

  it("stops at forty that wait, and still takes changes and fixes", async () => {
    const some = (from: number, n: number) =>
      Array.from({ length: n }, (_, i) =>
        item({ key: (from + i).toString(16).padStart(8, "0") }),
      );
    await offer(...some(1, 20));
    await offer(...some(21, 20));
    const res = await offer(
      item(),
      item({ key: "00000001", title: "Changed" }),
      item({ key: K[1], built: { result: "The tap closes again." } }),
    );
    expect(res.items).toMatchObject([
      { refused: "too_many_open" },
      { landed: "updated" },
      { landed: "added" },
    ]);
  });

  it("shows something fixed already as done, with nothing to answer", async () => {
    const built = {
      result: "The tap closes again.",
      pushedAt: "2026-12-26T09:00:00-03:00",
    };
    const res = await offer(item({ options: [], suggested: null, built }));
    expect(res.items[0].pictures).toEqual(["now", "a", "after"]);
    expect(await all()).toMatchObject([
      {
        state: "built",
        asked: false,
        result: "The tap closes again.",
        pushedAt: "2026-12-26T12:00:00.000Z",
      },
    ]);
    expect((await read()).toBuild).toEqual([]);
  });

  it("links only to a page behind https", async () => {
    for (const link of ["http://example.com", "javascript:alert(1)", "/plan"]) {
      await expect(offer(item({ link })), link).rejects.toThrow();
    }
  });

  it("is refused where helpers may not create or change", async () => {
    const input = { items: [item()] };
    const readOnly = { scopes: [MCP_SCOPE.read] };
    await expect(
      callTool("offer_improvements", input, ME, readOnly),
    ).rejects.toThrow(/permission/);
    await expect(
      callTool("offer_improvements", input, ME, { create: false }),
    ).rejects.toThrow(/disabled/);
    const pick = { key: K[0], answer: "A", words: "x" };
    await expect(
      callTool("pick_improvement", pick, ME, { update: false }),
    ).rejects.toThrow(/disabled/);
    expect(await all()).toEqual([]);
  });
});

describe("reading what was picked", () => {
  it("gives the picks in the order to build them, with letters and words", async () => {
    await offer(item(), item({ key: K[1], title: "Second" }), item({ key: K[2], title: "Third" }));
    await press(K[1], { kind: "pick", option: 1 });
    later(1);
    await press(K[0], { kind: "words", words: "Only on Sundays" });
    const { toBuild, waiting } = await read();
    expect(toBuild).toMatchObject([
      { key: K[1], pick: "B", option: { name: "When dry" }, words: "", fix: false },
      { key: K[0], pick: null, option: null, words: "Only on Sundays" },
    ]);
    expect(waiting).toMatchObject([
      {
        key: K[2],
        options: [
          { letter: "A", name: "Every morning" },
          { letter: "B", name: "When dry" },
        ],
        suggested: "B",
      },
    ]);
  });

  it("puts what was sent back first, and tells what was turned down and built", async () => {
    await offer(item(), item({ key: K[1] }), item({ key: K[2], options: [], suggested: null }));
    await press(K[2], { kind: "pick", option: 0 });
    await report({ key: K[2], pickedAt: await pickedAt(), state: "built", text: "It works." });
    expect((await read()).built).toMatchObject([{ key: K[2], looksGood: false }]);
    await press(K[1], { kind: "refuse" });
    await press(K[0], { kind: "pick", option: 0 });
    later(5);
    await press(K[2], { kind: "fix", words: "It drips" });
    const { toBuild, turnedDown, built } = await read();
    expect(toBuild).toMatchObject([
      { key: K[2], fix: true, pick: "yes", words: "It drips" },
      { key: K[0], fix: false, pick: "A" },
    ]);
    expect(turnedDown).toMatchObject([{ key: K[1] }]);
    expect(built).toEqual([]);
  });

  it("lists what waits as the page has it: by project, with its name", async () => {
    const made = async (name: string, input: unknown) =>
      ((await callTool(name, input)) as unknown as { id: string }).id;
    const task = async (title: string) => {
      const projectId = await made("create_project", { title });
      return made("create_task", { title: `${title} task`, projectId });
    };
    const kitchen = await task("Kitchen");
    const garden = await task("Garden");
    await offer(item({ taskId: garden }));
    later(1);
    await offer(item({ key: K[1], taskId: kitchen }));
    later(2);
    await offer(item({ key: K[2], taskId: garden }));
    const { waiting } = await read();
    const named = waiting.map((i) => [i.project, i.key]);
    // Which project comes first is the list's business. What is for one stays together.
    expect(named.map(([p]) => p).filter((p, n, all) => p !== all[n - 1])).toHaveLength(2);
    expect(named.filter(([p]) => p === "Garden")).toEqual([["Garden", K[0]], ["Garden", K[2]]]);
    await press(K[1], { kind: "pick", option: 0 });
    expect((await read()).toBuild).toMatchObject([{ key: K[1], project: "Kitchen" }]);
  });

  it("shows nobody else's", async () => {
    await offer();
    const theirs = await callTool("get_improvements", {}, "leo");
    expect(theirs).toMatchObject({ toBuild: [], waiting: [] });
  });
});

describe("saying how it goes", () => {
  beforeEach(async () => {
    await offer();
    await press(K[0], { kind: "pick", option: 0 });
  });

  it("starts, finishes, and gets a key for the picture of it", async () => {
    const at = await pickedAt();
    expect(await report({ pickedAt: at, state: "building" })).toMatchObject({
      ok: true,
      state: "building",
    });
    const res = await report({
      pickedAt: at,
      state: "built",
      text: "Water at seven.",
      pushedAt: "2026-12-26T14:00:00Z",
    });
    expect(res).toMatchObject({ ok: true, state: "built" });
    expect((await openUploadKey(res.upload!.key))?.improvementIds).toEqual([
      improvementId(ME, K[0]),
    ]);
    expect(await all()).toMatchObject([
      { result: "Water at seven.", builtAt: NOW, pushedAt: "2026-12-26T14:00:00.000Z" },
    ]);
  });

  it("is told when they changed their mind, and nothing changes", async () => {
    const at = await pickedAt();
    later(1);
    await press(K[0], { kind: "pick", option: 1 });
    const res = await report({ pickedAt: at, state: "building" });
    expect(res).toMatchObject({ ok: false });
    expect(res.message).toMatch(/answered differently/);
    await press(K[0], { kind: "undo" });
    expect((await report({ pickedAt: at, state: "building" })).message).toMatch(
      /Do not build it/,
    );
    expect(await all()).toMatchObject([{ state: "waiting" }]);
  });

  it("says why it waits, and asks what it has to know", async () => {
    const at = await pickedAt();
    await report({ pickedAt: at, state: "held", text: "The tests did not pass." });
    expect(await all()).toMatchObject([
      { state: "picked", note: "The tests did not pass." },
    ]);
    await report({ pickedAt: at, state: "question", text: "Tap or rain water?" });
    expect(await all()).toMatchObject([
      { state: "waiting", question: "Tap or rain water?" },
    ]);
  });

  it("gets a question back with the answer to it", async () => {
    await report({
      pickedAt: await pickedAt(),
      state: "question",
      text: "Tap or rain water?",
    });
    await press(K[0], { kind: "words", words: "Rain" });
    expect((await read()).toBuild).toMatchObject([
      { question: "Tap or rain water?", words: "Rain", pick: null },
    ]);
  });

  it("does not take a report with nothing to read, or a log", async () => {
    const at = await pickedAt();
    for (const text of ["", "failed at /Users/ana/garden/x.ts"]) {
      const res = await report({ pickedAt: at, state: "held", text });
      expect(res.ok, text).toBe(false);
    }
    expect((await report({ key: K[1], pickedAt: at, state: "building" })).ok).toBe(
      false,
    );
    expect(await all()).toMatchObject([{ state: "picked", note: "" }]);
  });
});

describe("an answer given in a chat", () => {
  beforeEach(async () => {
    await offer(item(), item({ key: K[1], options: [], suggested: null }));
  });

  it("lands as said there, in their words", async () => {
    expect(await say("A", "A for the\nfirst one")).toMatchObject({
      ok: true,
      state: "picked",
    });
    expect((await all())[0]).toMatchObject({
      pick: 0,
      saidIn: "chat",
      words: "A for the first one",
    });
  });

  it("asks which when a bare yes has more than one meaning", async () => {
    const res = await say("yes", "go");
    expect(res.ok).toBe(false);
    expect(res.message).toContain("A, Every morning; B, When dry");
    expect(await say("yes", "go", K[1])).toMatchObject({ ok: true });
    expect((await all())[0]).toMatchObject({ state: "waiting" });
  });

  it("can be anything the page can say", async () => {
    await say("other", "only on Sundays");
    expect((await all())[0]).toMatchObject({ pick: null, words: "only on Sundays" });
    await say("undo", "never mind");
    expect((await all())[0]).toMatchObject({ state: "waiting", words: "" });
    await say("no", "I like watering");
    expect((await read()).turnedDown).toMatchObject([{ words: "I like watering" }]);
    await say("yes", "do it", K[1]);
    await report({ key: K[1], pickedAt: await pickedAt(), state: "built", text: "Done." });
    await say("fix", "it drips", K[1]);
    expect((await read()).toBuild).toMatchObject([{ fix: true, words: "it drips" }]);
  });

  it("is refused for an option there is not, or once it is being built", async () => {
    expect((await say("D")).message).toMatch(/no such option/);
    await say("A");
    await report({ pickedAt: await pickedAt(), state: "building" });
    expect((await say("B")).message).toMatch(/being built/);
    expect((await say("A", "x", "ffffffff")).ok).toBe(false);
  });

  it("needs their words", async () => {
    await expect(say("A", " ")).rejects.toThrow();
  });
});
