import { MongoServerError } from "mongodb";
import { getDb } from "@/lib/mongodb";
import { accountLinkSchema, type AccountLinkDoc } from "@/lib/schemas";

// One row per address: `_id` is made from it, so the database itself refuses a second one.

async function col() {
  return (await getDb()).collection<AccountLinkDoc>("accountLinks");
}

/** See the memory implementation. */
export async function claimAddress(
  doc: AccountLinkDoc,
  staleBefore: string,
): Promise<boolean> {
  const { _id, ...rest } = doc;
  try {
    await (await col()).replaceOne(
      { _id, createdAt: { $lt: staleBefore } },
      rest,
      { upsert: true },
    );
    return true;
  } catch (err) {
    // The row is there and it is fresh, so the insert ran into it.
    if (err instanceof MongoServerError && err.code === 11000) return false;
    throw err;
  }
}

/** A new way in. The one before stops working. */
export async function putAccountLink(doc: AccountLinkDoc): Promise<void> {
  const { _id, ...rest } = doc;
  await (await col()).replaceOne({ _id }, rest, { upsert: true });
}

export async function findAccountLink(
  tokenHash: string,
  now: string,
): Promise<AccountLinkDoc | null> {
  const doc = await (await col()).findOne({
    tokenHash,
    expiresAt: { $gt: now },
  });
  return doc ? accountLinkSchema.parse(doc) : null;
}

/** Use a link up. The database hands it to one caller only. */
export async function takeAccountLink(
  tokenHash: string,
  now: string,
): Promise<AccountLinkDoc | null> {
  const doc = await (await col()).findOneAndDelete({
    tokenHash,
    expiresAt: { $gt: now },
  });
  return doc ? accountLinkSchema.parse(doc) : null;
}

/** No way in is left for this account. */
export async function dropAccountLinks(userId: string): Promise<void> {
  await (await col()).deleteMany({ userId });
}
