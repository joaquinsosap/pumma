// How often a phone, or an address with a wrong code, may ask. Counted in the
// database for the reasons in lib/mcp/rate-limit.ts, in the same collection,
// which clears itself after an hour.
import "server-only";
import { keyedHash } from "@/lib/crypto";

/** Per phone: nobody shares thirty things in a minute, and a code that leaked stops at a few hundred. */
const PHONE = { minute: 30, hour: 200 };
/** Per address, whoever is behind it. */
const ADDRESS = { minute: 60, hour: 600 };

const memory = new Map<string, number>();

async function countUp(key: string, userId: string | null): Promise<number> {
  if (process.env.DATA_SOURCE !== "mongodb") {
    if (memory.size > 500) memory.clear();
    const count = (memory.get(key) ?? 0) + 1;
    memory.set(key, count);
    return count;
  }
  const { getDb } = await import("@/lib/mongodb");
  const doc = await (await getDb()).collection("mcpRate").findOneAndUpdate(
    { key },
    {
      $inc: { count: 1 },
      $setOnInsert: { key, ...(userId ? { userId } : {}), at: new Date() },
    },
    { upsert: true, returnDocument: "after" },
  );
  return doc?.count ?? 1;
}

async function within(
  who: string,
  userId: string | null,
  max: { minute: number; hour: number },
): Promise<boolean> {
  const now = new Date().toISOString();
  const [minute, hour] = await Promise.all([
    countUp(`share:${who}:${now.slice(0, 16)}`, userId),
    countUp(`share:${who}:${now.slice(0, 13)}`, userId),
  ]);
  return minute <= max.minute && hour <= max.hour;
}

export const phoneWithinLimit = (keyId: string, userId: string) =>
  within(keyId, userId, PHONE);

/** The address is stored as a fingerprint, for the hour the count lasts. */
export const addressWithinLimit = (address: string) =>
  within(`ip:${keyedHash(address).slice(0, 24)}`, null, ADDRESS);
