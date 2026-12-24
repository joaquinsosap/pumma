// The two stores of the daily review, held to one contract. The Mongo side runs
// over a small stand-in for the driver that knows the few calls it makes.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { randomBytes } from "crypto";
import { isCiphertext } from "@/lib/crypto/fields";
import { reviewId } from "@/lib/daily-review/id";
import type { DailyReview, ReviewRow } from "@/lib/schemas/daily-review";
import { deleteAllUserData, exportUserData } from "@/lib/db/memory/account";
import { getStore, resetStore } from "@/lib/store/memory";

type Row = Record<string, unknown> & { _id: string };

const fake = vi.hoisted(() => ({
  rows: new Map<string, Record<string, unknown> & { _id: string }>(),
  keys: new Map<string, Buffer>(),
  /** Runs once, right before the next write: another tab getting in between. */
  before: null as null | (() => void),
}));

vi.mock("@/lib/crypto/user-key", () => ({
  getUserDek: async (_db: unknown, userId: string) => {
    if (!fake.keys.has(userId)) fake.keys.set(userId, randomBytes(32));
    return fake.keys.get(userId);
  },
}));

vi.mock("@/lib/mongodb", () => {
  const meets = (
    row: Record<string, unknown>,
    filter: Record<string, unknown>,
  ) =>
    Object.entries(filter).every(([key, want]) => {
      const has = row[key] as string;
      if (want === null || typeof want !== "object") return has === want;
      const ops = want as { $gte?: string; $lte?: string; $ne?: unknown };
      return (
        (ops.$gte === undefined || has >= ops.$gte) &&
        (ops.$lte === undefined || has <= ops.$lte) &&
        (!("$ne" in ops) || has !== ops.$ne)
      );
    });
  const interrupt = () => {
    const run = fake.before;
    fake.before = null;
    run?.();
  };
  const all = (filter: Record<string, unknown>) =>
    [...fake.rows.values()].filter((r) => meets(r, filter));
  return {
    getDb: async () => ({
      collection: () => ({
        findOne: async (filter: Record<string, unknown>) =>
          structuredClone(all(filter)[0] ?? null),
        find: (filter: Record<string, unknown>) => ({
          project: (hidden: Record<string, 0>) => ({
            sort: () => ({
              toArray: async () =>
                structuredClone(all(filter))
                  .sort((a, b) => (String(a.date) < String(b.date) ? -1 : 1))
                  .map((row) => {
                    for (const path of Object.keys(hidden)) {
                      const [top, inner] = path.split(".");
                      if (!inner) delete row[top];
                      else
                        for (const r of row[top] as Record<string, unknown>[])
                          delete r[inner];
                    }
                    return row;
                  }),
            }),
          }),
        }),
        insertOne: async (row: Record<string, unknown> & { _id: string }) => {
          interrupt();
          if (fake.rows.has(row._id)) {
            throw Object.assign(new Error("E11000"), { code: 11000 });
          }
          fake.rows.set(row._id, structuredClone(row));
        },
        replaceOne: async (
          filter: Record<string, unknown>,
          row: Record<string, unknown> & { _id: string },
        ) => {
          interrupt();
          const hit = all(filter)[0];
          if (hit) fake.rows.set(hit._id, structuredClone(row));
          return { matchedCount: hit ? 1 : 0 };
        },
        distinct: async (key: string, filter: Record<string, unknown>) => [
          ...new Set(all(filter).map((r) => r[key])),
        ],
      }),
    }),
  };
});

const mongo = await import("@/lib/db/mongo/daily-reviews");
const memory = await import("@/lib/db/memory/daily-reviews");

const TZ = "America/Montevideo";
const DAY = "2026-12-21";
const row: ReviewRow = {
  id: "w:0f0f0f0f",
  kind: "new",
  taskId: null,
  title: "Fix the login redirect",
  why: "Two sessions, tests passed",
  said: "The redirect goes back to the page it came from. It is live.",
  cards: [],
  asks: true,
  maybeTaskId: null,
  small: false,
  gathers: [],
  projectId: "p1",
  tagIds: ["tag1"],
  likely: "done",
  likelyTicks: [],
  mark: "fingerprint",
  edited: false,
  changed: false,
  pick: null,
  to: null,
  ticks: [],
  stamp: "",
  seen: null,
  state: "open",
  opId: null,
  triedAt: null,
  problem: "",
  result: null,
  dueBefore: null,
  dueAfter: null,
  savedAt: null,
};
const withRow = (review: DailyReview): DailyReview => ({
  ...review,
  coverage: [{ source: "Laptop sessions", state: "full" }],
  rows: [...review.rows, { ...row, id: `w:${review.rows.length}` }],
});

beforeEach(() => {
  resetStore();
  fake.rows.clear();
  fake.keys.clear();
  fake.before = null;
});

describe.each([
  ["memory", memory],
  ["mongo", mongo],
])("the review store: %s", (_name, repo) => {
  it("has nothing for a day nobody touched", async () => {
    expect(await repo.getReview("ana", DAY)).toBeNull();
    expect(await repo.listReviewDays("ana", DAY, DAY)).toEqual([]);
  });

  it("makes the day on the first change and gives back what it stored", async () => {
    const saved = await repo.changeReview("ana", DAY, TZ, withRow);
    expect(saved).toMatchObject({
      id: reviewId("ana", DAY),
      userId: "ana",
      date: DAY,
      timezone: TZ,
      rev: 1,
    });
    expect(await repo.getReview("ana", DAY)).toEqual(saved);
  });

  it("keeps two people's same day apart", async () => {
    await repo.changeReview("ana", DAY, TZ, withRow);
    await repo.changeReview("leo", DAY, "Europe/Madrid", (r) => ({
      ...r,
      opened: true,
    }));
    const [ana, leo] = await Promise.all([
      repo.getReview("ana", DAY),
      repo.getReview("leo", DAY),
    ]);
    expect(ana?.rows).toHaveLength(1);
    expect(leo?.rows).toEqual([]);
    expect(leo?.timezone).toBe("Europe/Madrid");
    expect(ana?.id).not.toBe(leo?.id);
  });

  it("counts every write, and writes nothing when the change says so", async () => {
    await repo.changeReview("ana", DAY, TZ, withRow);
    const same = await repo.changeReview("ana", DAY, TZ, () => null);
    expect(same?.rev).toBe(1);
    const next = await repo.changeReview("ana", DAY, TZ, withRow);
    expect(next).toMatchObject({ rev: 2 });
    expect(next?.rows.map((r) => r.id)).toEqual(["w:0", "w:1"]);
  });

  it("makes no day when there is nothing to put in it", async () => {
    expect(await repo.changeReview("ana", DAY, TZ, () => null)).toBeNull();
    expect(await repo.getReview("ana", DAY)).toBeNull();
  });

  it("lists a span oldest first, without a word in it", async () => {
    for (const date of ["2026-12-20", "2026-12-18", "2026-12-23"]) {
      await repo.changeReview("ana", date, TZ, withRow);
    }
    const days = await repo.listReviewDays("ana", "2026-12-18", "2026-12-21");
    expect(days.map((d) => d.date)).toEqual(["2026-12-18", "2026-12-20"]);
    expect(days[0].rows[0]).toMatchObject({
      id: "w:0",
      title: "",
      why: "",
      mark: "",
    });
    expect(days[0].coverage).toEqual([]);
  });

  it("knows who had PUMMA open lately, not whose day only the clock wrote", async () => {
    await repo.changeReview("ana", DAY, TZ, (r) => ({
      ...r,
      opened: true,
    }));
    await repo.changeReview("leo", DAY, TZ, withRow);
    expect(await repo.usersOpenedSince("2026-12-15")).toEqual(["ana"]);
    expect(await repo.usersOpenedSince("2026-12-22")).toEqual([]);
  });
});

describe("in the database", () => {
  it("nothing the person or the helper wrote can be read", async () => {
    await mongo.changeReview("ana", DAY, TZ, withRow);
    const [stored] = fake.rows.values() as Iterable<Row>;
    const [sealed] = stored.rows as ReviewRow[];
    for (const field of ["title", "why", "mark"] as const) {
      expect(isCiphertext(sealed[field]), field).toBe(true);
    }
    const blob = JSON.stringify(stored);
    for (const word of ["login", "sessions", "redirect goes", "Laptop", "fingerprint"]) {
      expect(blob).not.toContain(word);
    }
    // What the app has to ask for stays readable: whose, which day, which task.
    expect(stored).toMatchObject({ userId: "ana", date: DAY });
  });

  it("keeps that PUMMA was opened that day and never when, and drops a time it had", async () => {
    await mongo.changeReview("ana", DAY, TZ, withRow);
    const [stored] = fake.rows.values() as Iterable<Row>;
    const at = "2026-12-21T12:34:56.000Z";
    const plan = { at, whole: true, tasks: [] };
    fake.rows.set(stored._id, { ...stored, createdAt: at, updatedAt: at, plan });
    await mongo.changeReview("ana", DAY, TZ, (r) => ({ ...r, opened: true }));
    const [now] = fake.rows.values() as Iterable<Row>;
    expect(now).toMatchObject({ opened: true, plan: { whole: true } });
    expect(JSON.stringify(now)).not.toMatch(/\d{4}-\d{2}-\d{2}T/);
  });

  it("loses neither write when two get in at once", async () => {
    await mongo.changeReview("ana", DAY, TZ, withRow);
    const [stored] = fake.rows.values() as Iterable<Row>;
    fake.before = () => {
      fake.rows.set(stored._id, {
        ...stored,
        rev: 2,
        opened: true,
      });
    };
    const after = await mongo.changeReview("ana", DAY, TZ, withRow);
    expect(after).toMatchObject({
      rev: 3,
      opened: true,
    });
    expect(after?.rows).toHaveLength(2);
  });

  it("makes one day when two first writes race", async () => {
    let theirs: Row | null = null;
    await mongo.changeReview("ana", DAY, TZ, withRow);
    theirs = [...fake.rows.values()][0];
    fake.rows.clear();
    fake.before = () => fake.rows.set(theirs!._id, theirs!);
    const mine = await mongo.changeReview("ana", DAY, TZ, withRow);
    expect(fake.rows.size).toBe(1);
    expect(mine?.rows).toHaveLength(2);
  });
});

describe("the account the reviews belong to", () => {
  it("takes them along in its export and leaves none behind when it is deleted", async () => {
    const me = getStore().users[0]._id;
    await memory.changeReview(me, DAY, TZ, withRow);
    await memory.changeReview("leo", DAY, TZ, withRow);
    const data = await exportUserData(me);
    expect(data.dailyReviews).toHaveLength(1);
    expect(JSON.stringify(data.dailyReviews)).toContain(
      "Fix the login redirect",
    );

    await deleteAllUserData(me);
    expect(await memory.getReview(me, DAY)).toBeNull();
    expect((await memory.getReview("leo", DAY))?.rows).toHaveLength(1);
  });
});
