// Keeping a picture: the limits, the one it takes the place of, and when old
// ones go.
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  addPicture,
  changeImprovement,
  getImprovements,
  listPictures,
  readPicture,
} from "@/lib/db/improvements";
import { pressed } from "@/lib/improvements/rules";
import {
  MAX_ACCOUNT,
  MAX_PICTURE,
  roomFrom,
  tooOld,
  type Held,
} from "@/lib/improvements/pictures";
import {
  dropAllOldPictures,
  dropOldPictures,
  keepPicture,
} from "@/lib/improvements/pictures-server";
import type { Improvement } from "@/lib/schemas/improvement";
import { getStore, resetStore } from "@/lib/store/memory";
import { ago, improvement, NOW } from "./improvement-fixture";

const ID = "aaaaaaaaaaaaaaaaaaaaaaaa";
const DAY = 24;

/** A gif of so many bytes, which says it is this wide. */
function gif(w = 8, size = 40) {
  const bytes = new Uint8Array(size);
  bytes.set(Buffer.from("GIF89a"));
  bytes.set([w, 0, 6, 0], 6);
  return bytes;
}
const put = (over: Partial<Improvement> = {}, id = ID) =>
  changeImprovement("ana", id, () => improvement({ id, ...over }));
const now = async () => (await getImprovements("ana", [ID]))[0];
const keep = (slot: "now" | "a" | "b" | "c" | "after", bytes = gif(), still = false) =>
  keepPicture("ana", ID, { slot, still }, bytes);

beforeEach(() => {
  resetStore();
});

describe("a picture that comes in", () => {
  it("is shown in its place, with its size", async () => {
    await put();
    const kept = await keep("a", gif(80));
    expect(kept.ok).toBe(true);
    const [shown] = (await now()).pictures;
    expect(shown).toMatchObject({ slot: "a", still: false, w: 80, h: 6, bytes: 40 });
    expect((await readPicture("ana", shown.id))?.type).toBe("image/gif");
  });

  it("takes the place of the one that was there, and leaves its still alone", async () => {
    await put();
    await keep("a", gif(1));
    await keep("a", gif(2), true);
    await keep("a", gif(3));
    const { pictures } = await now();
    expect(pictures.map((p) => [p.w, p.still])).toEqual([
      [2, true],
      [3, false],
    ]);
    // Nothing is left lying around.
    expect((await listPictures("ana")).map((p) => p._id).sort()).toEqual(
      pictures.map((p) => p.id).sort(),
    );
  });

  it("is turned away with the reason, and nothing is kept", async () => {
    await put();
    const cases = [
      [keep("a", new Uint8Array(Buffer.from("<svg onload='x'/>"))), /no jpeg/],
      [keep("a", gif(1, MAX_PICTURE + 1)), /more than 1 MB/],
      [keep("c"), /has no "c"/],
      [keep("after"), /not built yet/],
      [keepPicture("ana", "bbbbbbbbbbbbbbbbbbbbbbbb", { slot: "a", still: false }, gif()), /no such/],
      [keepPicture("leo", ID, { slot: "a", still: false }, gif()), /no such/],
    ] as const;
    for (const [res, why] of cases) {
      expect(await res).toMatchObject({ ok: false, error: expect.stringMatching(why) });
    }
    expect(await listPictures("ana")).toEqual([]);
    expect(await listPictures("leo")).toEqual([]);
  });

  it("does not change what somebody already picked from", async () => {
    await put();
    await keep("a", gif(1));
    await changeImprovement("ana", ID, (i) => {
      const next = i && pressed(i, { kind: "pick", option: 0 }, NOW);
      return typeof next === "string" ? null : next;
    });
    expect(await keep("a", gif(2))).toMatchObject({
      ok: false,
      error: expect.stringMatching(/stay as they are/),
    });
    expect((await now()).pictures.map((p) => p.w)).toEqual([1]);
    expect(await listPictures("ana")).toHaveLength(1);
  });

  /** Files that fill all the room but one picture's. */
  async function fillUp(improvementId: string) {
    for (let i = 0; i < MAX_ACCOUNT / MAX_PICTURE - 1; i++) {
      await addPicture({
        _id: `x${i}`,
        userId: "ana",
        improvementId,
        type: "image/gif",
        size: MAX_PICTURE,
        bytes: gif(),
        createdAt: ago(0),
      });
    }
  }

  it("stops at what an account may hold, not counting the one it replaces", async () => {
    await put();
    await keep("a", gif(1, MAX_PICTURE));
    await put({}, "waits");
    await fillUp("waits");
    expect(await keep("b")).toMatchObject({
      ok: false,
      error: expect.stringMatching(/fill their 25 MB/),
    });
    expect(await keep("a", gif(2, MAX_PICTURE))).toMatchObject({ ok: true });
  });

  it("takes the room of what was settled when there is none left", async () => {
    await put();
    await keep("a", gif(1, MAX_PICTURE));
    await put({ state: "built", builtAt: ago(1) }, "done");
    await fillUp("done");
    expect(await keep("b", gif(2, MAX_PICTURE))).toMatchObject({ ok: true });
    expect((await now()).pictures.map((p) => p.slot)).toEqual(["a", "b"]);
    expect((await listPictures("ana")).map((p) => p.improvementId)).toEqual([ID, ID]);
  });
});

describe("old pictures", () => {
  const held = (id: string, improvementId: string, hours = 500): Held => ({
    _id: id,
    userId: "ana",
    improvementId,
    type: "image/gif",
    size: 9,
    createdAt: ago(hours),
  });
  const shown = (id: string) => [
    { id, slot: "a" as const, still: false, w: 4, h: 3, bytes: 9 },
  ];

  it("go two weeks after it was built or turned down, and never while it waits", () => {
    const list = [
      improvement({ id: "b-old", state: "built", builtAt: ago(14 * DAY + 1), pictures: shown("1") }),
      improvement({ id: "b-new", state: "built", builtAt: ago(14 * DAY - 1), pictures: shown("2") }),
      improvement({ id: "r-old", state: "refused", refusedAt: ago(15 * DAY), pictures: shown("3") }),
      improvement({ id: "w-old", createdAt: ago(90 * DAY), pictures: shown("4") }),
      // Built long ago and sent back since.
      improvement({ id: "again", state: "picked", again: true, builtAt: ago(90 * DAY), pictures: shown("5") }),
    ];
    const files = list.map((i) => held(i.pictures[0].id, i.id));
    expect(tooOld(files, list, NOW)).toEqual({
      clear: ["b-old", "r-old"],
      drop: [],
    });
  });

  it("make room from the longest settled on, and never from one that waits", () => {
    const list = [
      improvement({ id: "new", state: "built", builtAt: ago(1) }),
      improvement({ id: "old", state: "refused", refusedAt: ago(20) }),
      improvement({ id: "waits" }),
    ];
    const files = [held("1", "new"), held("2", "old"), held("3", "old"), held("4", "waits")];
    expect(roomFrom(files, list, 10)).toEqual(["old"]);
    expect(roomFrom(files, list, 19)).toEqual(["old", "new"]);
    expect(roomFrom(files, list, 28)).toBeNull();
  });

  it("nobody shows go too, once an upload could not still be on its way", () => {
    const i = improvement({ pictures: shown("1") });
    const files = [held("1", i.id), held("lost", i.id), held("new", i.id, 0), held("gone", "none")];
    expect(tooOld(files, [i], NOW)).toEqual({ clear: [], drop: ["lost", "gone"] });
  });

  it("leave the store and the improvement together", async () => {
    vi.useFakeTimers({ now: new Date(ago(20 * DAY)), toFake: ["Date"] });
    await put({ state: "built", builtAt: ago(20 * DAY) });
    await keep("after");
    await put({}, "bbbbbbbbbbbbbbbbbbbbbbbb");
    vi.setSystemTime(new Date(NOW));
    await dropOldPictures("ana");
    vi.useRealTimers();
    expect((await now()).pictures).toEqual([]);
    expect(await listPictures("ana")).toEqual([]);
  });

  it("leave everybody's, also when one account can't be read", async () => {
    const file = (userId: string) => ({
      _id: `p-${userId}`,
      userId,
      improvementId: ID,
      type: "image/gif" as const,
      size: 40,
      bytes: gif(),
      createdAt: ago(20 * DAY),
    });
    for (const userId of ["ana", "leo", "mia"]) await addPicture(file(userId));
    // A row that does not parse.
    getStore().improvements.push({ _id: ID, userId: "ana" } as never);
    await dropAllOldPictures();
    expect(await listPictures("ana")).toHaveLength(1);
    expect(await listPictures("leo")).toEqual([]);
    expect(await listPictures("mia")).toEqual([]);
  });
});
