// The key a helper sends pictures with: whose it is, and for how long.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fingerprint } from "@/lib/link-token";

type Row = Record<string, unknown>;
const table = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[] }));
vi.mock("@/lib/mongodb", () => ({
  getDb: async () => ({
    collection: () => ({
      insertOne: async (row: Row) => void table.rows.push(structuredClone(row)),
      findOne: async (filter: Row) =>
        table.rows.find((r) =>
          Object.entries(filter).every(([k, v]) => r[k] === v),
        ) ?? null,
      findOneAndDelete: async (filter: Row) => {
        const at = table.rows.findIndex((r) => r.handle === filter.handle);
        return at < 0 ? null : table.rows.splice(at, 1)[0];
      },
    }),
  }),
}));

import {
  newUploadKey,
  openUploadKey,
  type Grant,
} from "@/lib/improvements/upload-key";
import { redeemDelete, stageDelete } from "@/lib/mcp/confirm";

const grant: Grant = {
  userId: "ana",
  clientId: "helper",
  improvementIds: ["i1", "i2"],
};

beforeEach(() => {
  table.rows = [];
  vi.useFakeTimers({ now: new Date("2026-12-26T15:00:00Z"), toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe.each(["memory", "mongodb"])("an upload key: %s", (source) => {
  beforeEach(() => vi.stubEnv("DATA_SOURCE", source));

  it("opens what it was made for, as often as there are pictures", async () => {
    const key = await newUploadKey(grant);
    for (let i = 0; i < 3; i++) expect(await openUploadKey(key)).toEqual(grant);
  });

  it("opens nothing after a quarter of an hour", async () => {
    const key = await newUploadKey(grant);
    vi.setSystemTime(new Date("2026-12-26T15:14:59Z"));
    expect(await openUploadKey(key)).not.toBeNull();
    vi.setSystemTime(new Date("2026-12-26T15:15:01Z"));
    expect(await openUploadKey(key)).toBeNull();
  });

  it("is not opened by a guess, by its fingerprint or by a delete's code", async () => {
    const key = await newUploadKey(grant);
    const code = await stageDelete("ana", { entity: "project", id: "p1", summary: "" });
    for (const guess of ["", "x".repeat(43), fingerprint(key), code, `${key} `]) {
      expect(await openUploadKey(guess), guess).toBeNull();
    }
  });

  it("deletes nothing", async () => {
    const key = await newUploadKey(grant);
    for (const handle of [key, fingerprint(key)]) {
      const res = await redeemDelete("ana", handle, { entity: "project", id: "" });
      expect(res.ok).toBe(false);
    }
  });
});

it("is kept as a fingerprint only", async () => {
  vi.stubEnv("DATA_SOURCE", "mongodb");
  const key = await newUploadKey(grant);
  expect(JSON.stringify(table.rows)).not.toContain(key);
  expect(table.rows[0].handle).toBe(fingerprint(key));
});
