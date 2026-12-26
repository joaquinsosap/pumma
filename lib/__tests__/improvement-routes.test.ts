// The two addresses a picture goes through: in with a helper's key, out to the
// account it is for.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const who = vi.hoisted(() => ({
  signedIn: null as string | null,
  access: "full",
  serves: true,
}));
vi.mock("@/lib/auth/session", () => ({
  getSessionUser: async () => (who.signedIn ? { id: who.signedIn } : null),
}));
vi.mock("@/lib/billing/access", () => ({
  getAccessLevel: async () => who.access,
}));
vi.mock("@/lib/mcp/config", async (original) => ({
  ...(await original<typeof import("@/lib/mcp/config")>()),
  mcpAvailable: () => who.serves,
}));

import { GET } from "@/app/api/improvements/pictures/[id]/route";
import { POST } from "@/app/api/improvements/pictures/route";
import { changeImprovement, getImprovements, listPictures } from "@/lib/db/improvements";
import { listMcpAudit } from "@/lib/db/mcp-audit";
import { improvementId } from "@/lib/improvements/id";
import { MAX_PICTURE } from "@/lib/improvements/pictures";
import { newUploadKey } from "@/lib/improvements/upload-key";
import { newLinkToken } from "@/lib/link-token";
import { getStore, resetStore } from "@/lib/store/memory";
import { improvement, NOW } from "./improvement-fixture";

const KEY = "0a0a0a01";
let me = "";
let id = "";
let key = "";

const GIF = new Uint8Array(60);
GIF.set(Buffer.from("GIF89a"));
GIF.set([32, 3, 194, 1], 6);

const send = (
  body: BodyInit = GIF,
  query = `improvement=${KEY}&slot=a`,
  headers: Record<string, string> = { authorization: `Bearer ${key}` },
) =>
  POST(
    new Request(`https://pumma.test/api/improvements/pictures?${query}`, {
      method: "POST",
      body,
      headers,
      // Node wants this said for a body that is a stream.
      ...({ duplex: "half" } as object),
    }),
  );
const get = (pictureId: string, headers: Record<string, string> = {}) =>
  GET(new Request(`https://pumma.test/x/${pictureId}`, { headers }), {
    params: Promise.resolve({ id: pictureId }),
  });
const pictures = async () => (await getImprovements(me, [id]))[0].pictures;

beforeEach(async () => {
  resetStore();
  vi.useFakeTimers({ now: new Date(NOW), toFake: ["Date"] });
  Object.assign(who, { signedIn: null, access: "full", serves: true });
  me = getStore().users[0]._id;
  getStore().settings[0].mcp.enabled = true;
  id = improvementId(me, KEY);
  await changeImprovement(me, id, () => improvement({ key: KEY }));
  key = await newUploadKey({ userId: me, clientId: "helper", improvementIds: [id] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("a picture on its way in", () => {
  it("lands beside its improvement, and in the log of what the helper did", async () => {
    const res = await send();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(await pictures()).toMatchObject([{ slot: "a", still: false, w: 800, h: 450 }]);
    expect(await send(GIF, `improvement=${KEY}&slot=a&still=1`)).toHaveProperty("status", 200);
    expect((await pictures()).map((p) => p.still)).toEqual([false, true]);
    expect((await listMcpAudit(me, 1))[0]).toMatchObject({
      tool: "send_picture",
      clientId: "helper",
      ok: true,
      entityIds: [id],
    });
  });

  it("needs a key that is right, whole and not over", async () => {
    for (const headers of [
      {},
      { authorization: key },
      { authorization: `Basic ${key}` },
      { authorization: `Bearer ${newLinkToken()}` },
      { authorization: "Bearer " },
    ]) {
      expect((await send(GIF, undefined, headers as Record<string, string>)).status).toBe(401);
    }
    vi.setSystemTime(new Date(Date.parse(NOW) + 16 * 60_000));
    expect((await send()).status).toBe(401);
    expect(await pictures()).toEqual([]);
  });

  it("goes only where the key was made for", async () => {
    const other = improvementId(me, "0a0a0a02");
    await changeImprovement(me, other, () => improvement({ key: "0a0a0a02" }));
    expect((await send(GIF, "improvement=0a0a0a02&slot=a")).status).toBe(403);
    expect((await send(GIF, "slot=a")).status).toBe(403);
    expect((await send(GIF, `improvement=${KEY}`)).status).toBe(400);
    expect((await send(GIF, `improvement=${KEY}&slot=../x`)).status).toBe(400);
    expect(await listPictures(me)).toEqual([]);
  });

  it("stops the moment helpers are switched off, or the account has no access", async () => {
    getStore().settings[0].mcp.enabled = false;
    expect((await send()).status).toBe(403);
    getStore().settings[0].mcp.enabled = true;
    getStore().settings[0].mcp.allowCreate = false;
    expect((await send()).status).toBe(403);
    getStore().settings[0].mcp.allowCreate = true;
    who.access = "none";
    expect((await send()).status).toBe(403);
    who.access = "full";
    who.serves = false;
    expect((await send()).status).toBe(404);
    expect(await listPictures(me)).toEqual([]);
  });

  it("is counted as it comes, whatever size it said it had", async () => {
    const big = new Uint8Array(MAX_PICTURE + 1);
    big.set(GIF);
    expect((await send(big)).status).toBe(413);
    let sent = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(c) {
        sent += 1;
        c.enqueue(new Uint8Array(64 * 1024));
      },
    });
    const res = await send(endless, undefined, {
      authorization: `Bearer ${key}`,
      "content-length": "60",
    });
    expect(res.status).toBe(413);
    // It stopped reading soon after the limit.
    expect(sent).toBeLessThan(25);
    expect(await listPictures(me)).toEqual([]);
  });

  it("is a picture, whatever it is called", async () => {
    const res = await send("<html><script>alert(1)</script></html>", undefined, {
      authorization: `Bearer ${key}`,
      "content-type": "image/png",
    });
    expect(res.status).toBe(400);
    expect(await pictures()).toEqual([]);
  });
});

describe("a picture on its way out", () => {
  let picture = "";
  beforeEach(async () => {
    await send();
    picture = (await pictures())[0].id;
  });

  it("goes to its own account, as what its bytes say it is", async () => {
    who.signedIn = me;
    const res = await get(picture);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/gif");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("cache-control")).toMatch(/^private/);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(GIF);
  });

  it("goes to nobody else", async () => {
    expect((await get(picture)).status).toBe(401);
    who.signedIn = "somebody-else";
    expect((await get(picture)).status).toBe(404);
    who.signedIn = me;
    who.access = "none";
    expect((await get(picture)).status).toBe(403);
    who.access = "full";
    const fromElsewhere = { origin: "https://evil.example", host: "pumma.test" };
    expect((await get(picture, fromElsewhere)).status).toBe(403);
  });

  it("is not there under any other name", async () => {
    who.signedIn = me;
    for (const name of ["ffffffffffffffffffffffff", "x", "../../etc", ""]) {
      expect((await get(name)).status, name).toBe(404);
    }
  });
});
