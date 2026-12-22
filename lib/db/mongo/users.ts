import { getDb } from "@/lib/mongodb";
import { toDto, type Given, type User, userSchema } from "@/lib/schemas";
import type { UserDoc } from "@/lib/schemas";

async function col() {
  const db = await getDb();
  return db.collection<UserDoc>("users");
}

export async function getUser(userId: string): Promise<User | null> {
  const c = await col();
  const doc = await c.findOne({ _id: userId });
  return doc ? toDto(userSchema.parse(doc)) : null;
}

/** Created once at signup (auth bootstrap). Idempotent. */
export async function insertUser(doc: UserDoc): Promise<User> {
  const c = await col();
  await c.updateOne({ _id: doc._id }, { $setOnInsert: doc }, { upsert: true });
  const saved = await c.findOne({ _id: doc._id });
  return toDto(userSchema.parse(saved));
}

export async function updateUser(
  userId: string,
  patch: Partial<Pick<UserDoc, "name" | "email">>,
): Promise<User | null> {
  const c = await col();
  const doc = await c.findOneAndUpdate(
    { _id: userId },
    { $set: patch },
    { returnDocument: "after" },
  );
  return doc ? toDto(userSchema.parse(doc)) : null;
}

/** Every account somebody was given. It reads across accounts, so only an owner's own page may ask. */
export async function listGivenUsers(): Promise<User[]> {
  const c = await col();
  const docs = await c.find({ "given.at": { $exists: true } }).toArray();
  return docs.map((doc) => toDto(userSchema.parse(doc)));
}

export async function setGiven(userId: string, given: Given): Promise<boolean> {
  const c = await col();
  const res = await c.updateOne({ _id: userId }, { $set: { given } });
  return res.matchedCount > 0;
}

/** Its person got in. False when it was ended first: the database takes the two one at a time. */
export async function openGiven(userId: string, at: string): Promise<boolean> {
  const c = await col();
  const res = await c.updateOne(
    { _id: userId, "given.at": { $exists: true }, "given.endedAt": null },
    [{ $set: { "given.openedAt": { $ifNull: ["$given.openedAt", at] } } }],
  );
  return res.matchedCount > 0;
}

/** Close an account that is in use. False when it is not, or was closed already. */
export async function endGiven(userId: string, at: string): Promise<boolean> {
  const c = await col();
  const res = await c.updateOne(
    { _id: userId, "given.openedAt": { $type: "string" }, "given.endedAt": null },
    { $set: { "given.endedAt": at } },
  );
  return res.matchedCount > 0;
}

/** Close an account nobody opened, before it is removed. False when somebody got in first. */
export async function closeUnopened(
  userId: string,
  at: string,
): Promise<boolean> {
  const c = await col();
  const res = await c.updateOne(
    { _id: userId, "given.at": { $exists: true }, "given.openedAt": null },
    { $set: { "given.endedAt": at } },
  );
  return res.matchedCount > 0;
}

export async function giveBack(userId: string): Promise<boolean> {
  const c = await col();
  const res = await c.updateOne(
    {
      _id: userId,
      "given.openedAt": { $type: "string" },
      "given.endedAt": { $type: "string" },
    },
    { $set: { "given.endedAt": null } },
  );
  return res.matchedCount > 0;
}
