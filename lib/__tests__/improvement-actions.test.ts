// What somebody presses in The Daily about something a helper offered.
import { beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ userId: "ana" }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({
  requireUserId: async () => session.userId,
}));

import { revalidatePath } from "next/cache";
import { pressImprovement } from "@/lib/actions/improvements";
import {
  changeImprovement,
  countWaiting,
  getImprovements,
  listImprovements,
} from "@/lib/db/improvements";
import { recordMcpCall } from "@/lib/db/mcp-audit";
import { improvementId } from "@/lib/improvements/id";
import { loadImprovements } from "@/lib/improvements/load-server";
import { asSeen, type Press } from "@/lib/improvements/rules";
import type { McpAuditEntry } from "@/lib/mcp/audit-types";
import type { Improvement } from "@/lib/schemas/improvement";
import { resetStore } from "@/lib/store/memory";
import { improvement } from "./improvement-fixture";
import { call, junkIn } from "./junk";

const recent = (hours: number) =>
  new Date(Date.now() - hours * 3600_000).toISOString();
async function put(over: Partial<Improvement> = {}, userId = "ana") {
  const id = improvementId(userId, over.key ?? "0a0a0a01");
  return (await changeImprovement(userId, id, () =>
    improvement({ ...over, id, userId }),
  ))!;
}
const read = async (i: Improvement) =>
  (await getImprovements(i.userId, [i.id]))[0];
const aCall = (over: Partial<McpAuditEntry>): McpAuditEntry => ({
  userId: "ana",
  clientId: "helper",
  tool: "get_improvements",
  opClass: "read",
  ok: true,
  tookMs: 1,
  at: recent(0),
  ...over,
});
const press = (i: Improvement, press: Press) =>
  pressImprovement({ id: i.id, seen: asSeen(i), press });

beforeEach(() => {
  resetStore();
  session.userId = "ana";
  vi.mocked(revalidatePath).mockClear();
});

describe("a press", () => {
  it("is stored, can change, and can be taken back", async () => {
    const i = await put();
    expect(await press(i, { kind: "pick", option: 1 })).toEqual({ ok: true });
    expect(await read(i)).toMatchObject({
      state: "picked",
      pick: 1,
      saidIn: "page",
    });
    await press(i, { kind: "pick", option: 0 });
    expect(await read(i)).toMatchObject({ state: "picked", pick: 0 });
    await press(i, { kind: "undo" });
    expect(await read(i)).toMatchObject({ state: "waiting", pick: null });
  });

  it("takes their own words, a no, a good and a fix", async () => {
    const own = await put({ key: "0a0a0a02" });
    await press(own, { kind: "words", words: "  A, but slower " });
    expect(await read(own)).toMatchObject({ words: "A, but slower" });
    const no = await put({ key: "0a0a0a03" });
    await press(no, { kind: "refuse" });
    expect((await read(no)).state).toBe("refused");
    const built = await put({
      key: "0a0a0a04",
      state: "built",
      builtAt: recent(2),
    });
    await press(built, { kind: "good" });
    expect((await read(built)).seenAt).not.toBeNull();
    await press(built, { kind: "fix", words: "It floods" });
    expect(await read(built)).toMatchObject({ state: "picked", again: true });
  });

  it("is refused for an offer that changed under it, and the page is read again", async () => {
    const i = await put();
    await changeImprovement("ana", i.id, (now) => ({
      ...now!,
      options: [now!.options[1], now!.options[0]],
    }));
    const res = await press(i, { kind: "pick", option: 0 });
    expect(res).toMatchObject({ ok: false, error: /changed/ });
    expect((await read(i)).state).toBe("waiting");
    expect(revalidatePath).toHaveBeenCalled();
    // The same names, saying something else.
    const other = await put({ key: "0a0a0a05" });
    await changeImprovement("ana", other.id, (now) => ({
      ...now!,
      options: now!.options.map((o) => ({ ...o, line: "Not that at all." })),
    }));
    expect(await press(other, { kind: "pick", option: 0 })).toMatchObject({
      ok: false,
    });
  });

  it("is refused while it is being built", async () => {
    const i = await put({
      state: "building",
      pick: 0,
      pickedAt: recent(5),
      startedAt: recent(1),
    });
    expect((await press(i, { kind: "pick", option: 1 })).ok).toBe(false);
    expect(await read(i)).toMatchObject({ state: "building", pick: 0 });
  });

  it("never reaches somebody else's", async () => {
    const theirs = await put({}, "bea");
    const res = await press(theirs, { kind: "pick", option: 0 });
    expect(res).toMatchObject({ ok: false, error: /no longer here/ });
    expect((await read(theirs)).state).toBe("waiting");
  });

  it("leaves everything readable, whatever is sent", async () => {
    const i = await put();
    const presses: Press[] = [
      { kind: "pick", option: 1 },
      { kind: "words", words: "Slower" },
      { kind: "refuse" },
      { kind: "undo" },
    ];
    for (const p of presses) {
      const good = call("pressImprovement", pressImprovement, {
        id: i.id,
        seen: asSeen(i),
        press: p,
      });
      for (const [how, args] of junkIn(good.args)) {
        await good.run(args).catch(() => {});
        const all = await listImprovements("ana", recent(1));
        expect(all, how).toHaveLength(1);
        expect(await listImprovements("somebody-else", recent(1))).toEqual([]);
      }
    }
  });
});

describe("what the paper loads", () => {
  it("is nothing for somebody with no helper", async () => {
    expect(await loadImprovements("ana")).toBeNull();
  });

  it("leaves out what left the page, and says when somebody last came for the picks", async () => {
    await put({ key: "0a0a0a02", state: "built", builtAt: recent(200) });
    expect(await loadImprovements("ana")).toBeNull();
    const i = await put();
    expect(await loadImprovements("ana")).toMatchObject({
      items: [{ id: i.id }],
      lastRead: null,
    });
    await press(i, { kind: "pick", option: 0 });
    const at = recent(0);
    await recordMcpCall(aCall({ at, tool: "offer_improvements" }));
    expect((await loadImprovements("ana"))?.lastRead).toBeNull();
    await recordMcpCall(aCall({ at, tool: "get_improvements" }));
    expect((await loadImprovements("ana"))?.lastRead).toBe(at);
  });

  it("counts only what waits for a pick", async () => {
    await put({ key: "0a0a0a02", state: "picked", pick: 0 });
    await put({ key: "0a0a0a03" });
    expect(await countWaiting("ana")).toBe(1);
  });
});
