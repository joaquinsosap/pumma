// The two stores of the improvements and their pictures, held to one contract.
// The Mongo side runs over a small stand-in for the driver that knows the few
// calls it makes.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { randomBytes } from "crypto";
import { isCiphertext, isSealedBytes } from "@/lib/crypto/fields";
import { deleteAllUserData, exportUserData } from "@/lib/db/memory/account";
import type {
  Improvement,
  ImprovementPictureDoc,
} from "@/lib/schemas/improvement";
import { getStore, resetStore } from "@/lib/store/memory";
import { ago, improvement } from "./improvement-fixture";

type Row = Record<string, unknown> & { _id: string };
type Filter = Record<string, unknown>;

const fake = vi.hoisted(() => ({
  tables: new Map<string, Map<string, Record<string, unknown> & { _id: string }>>(),
  keys: new Map<string, Buffer>(),
  /** Runs once, right before the next write: another write getting in between. */
  before: null as null | (() => void),
}));

vi.mock("@/lib/crypto/user-key", () => ({
  getUserDek: async (_db: unknown, userId: string) => {
    if (!fake.keys.has(userId)) fake.keys.set(userId, randomBytes(32));
    return fake.keys.get(userId);
  },
}));

vi.mock("@/lib/mongodb", () => {
  const meets = (row: Row, filter: Filter): boolean =>
    Object.entries(filter).every(([key, want]) => {
      if (key === "$or") return (want as Filter[]).some((f) => meets(row, f));
      const has = row[key] as string;
      if (want === null || typeof want !== "object") return has === want;
      const ops = want as { $gte?: string; $in?: unknown[] };
      return (
        (ops.$gte === undefined || has >= ops.$gte) &&
        (ops.$in === undefined || ops.$in.includes(has))
      );
    });
  const interrupt = () => {
    const run = fake.before;
    fake.before = null;
    run?.();
  };
  const collection = (name: string) => {
    if (!fake.tables.has(name)) fake.tables.set(name, new Map());
    const rows = fake.tables.get(name)! as Map<string, Row>;
    const all = (filter: Filter) => [...rows.values()].filter((r) => meets(r, filter));
    const cursor = (found: Row[]) => ({
      project: (hidden: Record<string, 0>) =>
        cursor(
          found.map((row) => {
            const copy = { ...row };
            for (const key of Object.keys(hidden)) delete copy[key];
            return copy;
          }),
        ),
      toArray: async () => structuredClone(found),
    });
    return {
      find: (filter: Filter) => cursor(all(filter)),
      findOne: async (filter: Filter) => structuredClone(all(filter)[0] ?? null),
      countDocuments: async (filter: Filter) => all(filter).length,
      distinct: async (key: string) => [
        ...new Set([...rows.values()].map((r) => r[key])),
      ],
      insertOne: async (row: Row) => {
        interrupt();
        if (rows.has(row._id)) {
          throw Object.assign(new Error("E11000"), { code: 11000 });
        }
        rows.set(row._id, structuredClone(row));
      },
      replaceOne: async (filter: Filter, row: Row) => {
        interrupt();
        const hit = all(filter)[0];
        if (hit) rows.set(hit._id, structuredClone(row));
        return { matchedCount: hit ? 1 : 0 };
      },
      deleteMany: async (filter: Filter) => {
        for (const row of all(filter)) rows.delete(row._id);
      },
    };
  };
  return { getDb: async () => ({ collection }) };
});

const mongo = await import("@/lib/db/mongo/improvements");
const memory = await import("@/lib/db/memory/improvements");

const ID = "aaaaaaaaaaaaaaaaaaaaaaaa";
const make = (over: Partial<Improvement> = {}) => () => improvement(over);
const picture = (over: Partial<ImprovementPictureDoc> = {}): ImprovementPictureDoc => ({
  _id: "p1",
  userId: "ana",
  improvementId: ID,
  type: "image/png",
  size: 4,
  bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
  createdAt: ago(1),
  ...over,
});

beforeEach(() => {
  resetStore();
  fake.tables.clear();
  fake.keys.clear();
  fake.before = null;
});

describe.each([
  ["memory", memory],
  ["mongo", mongo],
])("the improvement store: %s", (_name, repo) => {
  it("makes one and gives back what it stored, whoever it said it was for", async () => {
    const saved = await repo.changeImprovement("ana", ID, make({ userId: "leo", id: "x" }));
    expect(saved).toMatchObject({ id: ID, userId: "ana", rev: 1 });
    expect(await repo.getImprovements("ana", [ID])).toEqual([saved]);
    expect(await repo.getImprovements("leo", [ID])).toEqual([]);
    expect(await repo.getImprovements("ana", [])).toEqual([]);
  });

  it("counts every write, and writes nothing when the change says so", async () => {
    await repo.changeImprovement("ana", ID, make());
    const same = await repo.changeImprovement("ana", ID, () => null);
    expect(same?.rev).toBe(1);
    const next = await repo.changeImprovement(
      "ana",
      ID,
      (i) => i && { ...i, state: "refused" },
    );
    expect(next).toMatchObject({ rev: 2, state: "refused" });
    expect(await repo.changeImprovement("ana", "nothing", () => null)).toBeNull();
  });

  it("lists what is open however old, and what was settled lately", async () => {
    await repo.changeImprovement("ana", "1", make({ createdAt: ago(9999) }));
    await repo.changeImprovement("ana", "2", make({ state: "built" }));
    await repo.changeImprovement("leo", "3", make());
    const ids = async (since: string) =>
      (await repo.listImprovements("ana", since)).map((i) => i.id);
    expect(await ids(ago(1))).toEqual(["1", "2"]);
    // A write is stamped with the clock, so nothing was touched after next year.
    expect(await ids("2999-01-01T00:00:00.000Z")).toEqual(["1"]);
  });

  it("counts only the ones that ask for a pick", async () => {
    await repo.changeImprovement("ana", "1", make());
    await repo.changeImprovement("ana", "2", make({ state: "picked" }));
    await repo.changeImprovement("ana", "3", make({ state: "built" }));
    expect(await repo.countWaiting("ana")).toBe(1);
    expect(await repo.countWaiting("leo")).toBe(0);
  });

  it("keeps a picture byte for byte, for its own account only", async () => {
    await repo.addPicture(picture());
    const found = await repo.readPicture("ana", "p1");
    expect(found?.type).toBe("image/png");
    expect([...found!.bytes]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    expect(await repo.readPicture("leo", "p1")).toBeNull();
    expect(await repo.readPicture("ana", "p2")).toBeNull();
  });

  it("lists pictures without their bytes, and deletes only its own account's", async () => {
    await repo.addPicture(picture());
    await repo.addPicture(picture({ _id: "p2" }));
    await repo.addPicture(picture({ _id: "p3", userId: "leo" }));
    const held = await repo.listPictures("ana");
    expect(held).toEqual([
      expect.objectContaining({ _id: "p1", improvementId: ID, size: 4 }),
      expect.objectContaining({ _id: "p2", createdAt: ago(1) }),
    ]);
    for (const p of held) expect(p).not.toHaveProperty("bytes");
    expect(await repo.usersWithPictures()).toEqual(["ana", "leo"]);
    await repo.deletePictures("ana", ["p1", "p3"]);
    expect((await repo.listPictures("ana")).map((p) => p._id)).toEqual(["p2"]);
    expect(await repo.listPictures("leo")).toHaveLength(1);
  });
});

describe("in the database", () => {
  const stored = (name: string) => [...fake.tables.get(name)!.values()][0];

  it("nothing anybody wrote can be read", async () => {
    await mongo.changeImprovement(
      "ana",
      ID,
      make({ words: "Skip the cactus", note: "Tests failed", result: "Done" }),
    );
    const row = stored("improvements");
    for (const field of ["title", "what", "where", "link", "why", "words", "note", "result"]) {
      expect(isCiphertext(row[field]), field).toBe(true);
    }
    const blob = JSON.stringify(row);
    for (const word of ["Water", "plant", "Garden", "example", "cactus", "morning", "Tests"]) {
      expect(blob).not.toContain(word);
    }
    // What the app asks for stays readable: whose, and how it stands.
    expect(row).toMatchObject({ userId: "ana", state: "waiting" });
  });

  it("a picture is no picture", async () => {
    await mongo.addPicture(picture());
    const bytes = stored("improvementPictures").bytes as Uint8Array;
    expect(isSealedBytes(bytes)).toBe(true);
    expect(Buffer.from(bytes).includes(Buffer.from([0x89, 0x50, 0x4e, 0x47]))).toBe(false);
  });

  it("loses neither a pick nor a report when both get in at once", async () => {
    await mongo.changeImprovement("ana", ID, make());
    const rows = fake.tables.get("improvements")!;
    fake.before = () => {
      rows.set(ID, { ...rows.get(ID)!, rev: 2, state: "picked", pick: 1 });
    };
    const after = await mongo.changeImprovement(
      "ana",
      ID,
      (i) => i && { ...i, startedAt: ago(0) },
    );
    expect(after).toMatchObject({ rev: 3, state: "picked", pick: 1, startedAt: ago(0) });
  });

  it("makes one when two first writes race", async () => {
    await mongo.changeImprovement("ana", ID, make({ title: "Theirs" }));
    const rows = fake.tables.get("improvements")!;
    const theirs = rows.get(ID)!;
    rows.clear();
    fake.before = () => rows.set(ID, theirs);
    const seen: (string | null)[] = [];
    await mongo.changeImprovement("ana", ID, (i) => {
      seen.push(i?.title ?? null);
      return i ? null : improvement();
    });
    expect(seen).toEqual([null, "Theirs"]);
    expect(rows.size).toBe(1);
  });
});

describe("the account they belong to", () => {
  it("takes the words along in its export, not the pictures, and leaves neither behind", async () => {
    const me = getStore().users[0]._id;
    await memory.changeImprovement(me, ID, make());
    await memory.changeImprovement("leo", "2", make());
    await memory.addPicture(picture({ userId: me }));
    await memory.addPicture(picture({ _id: "p2", userId: "leo" }));
    const data = await exportUserData(me);
    expect(data.improvements).toHaveLength(1);
    expect(JSON.stringify(data)).toContain("Water the plants");
    expect(data).not.toHaveProperty("improvementPictures");

    await deleteAllUserData(me);
    expect(await memory.getImprovements(me, [ID])).toEqual([]);
    expect(await memory.listPictures(me)).toEqual([]);
    expect(await memory.countWaiting("leo")).toBe(1);
    expect(await memory.listPictures("leo")).toHaveLength(1);
  });
});
