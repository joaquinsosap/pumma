import { getDb } from "@/lib/mongodb";
import { shareKeySchema, type ShareKeyDoc } from "@/lib/schemas";

async function col() {
  return (await getDb()).collection<ShareKeyDoc>("shareKeys");
}

/** See the memory implementation. */
export async function listShareKeys(userId: string): Promise<ShareKeyDoc[]> {
  const docs = await (await col()).find({ userId }).sort({ createdAt: 1 }).toArray();
  return docs.map((d) => shareKeySchema.parse(d));
}

export async function insertShareKey(doc: ShareKeyDoc): Promise<void> {
  await (await col()).insertOne(doc);
}

export async function findShareKey(
  tokenHash: string,
): Promise<ShareKeyDoc | null> {
  const doc = await (await col()).findOne({ tokenHash });
  return doc ? shareKeySchema.parse(doc) : null;
}

export async function markShareKeyUsed(id: string, at: string): Promise<void> {
  await (await col()).updateOne({ _id: id }, { $set: { lastUsedAt: at } });
}

export async function deleteShareKeys(
  userId: string,
  ids: string[],
): Promise<number> {
  const res = await (await col()).deleteMany({ userId, _id: { $in: ids } });
  return res.deletedCount;
}
