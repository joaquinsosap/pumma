import type { Binary } from "mongodb";
import {
  decryptAllFor,
  decryptFor,
  encryptFor,
  openBytesFor,
  sealBytesFor,
} from "@/lib/db/mongo/encrypted";
import { getDb } from "@/lib/mongodb";
import { toDto } from "@/lib/schemas";
import {
  improvementSchema,
  type Improvement,
  type ImprovementDoc,
  type ImprovementPictureDoc,
} from "@/lib/schemas/improvement";

const OPEN = ["waiting", "picked", "building"] as const;

async function col() {
  const db = await getDb();
  return db.collection<ImprovementDoc>("improvements");
}

const read = (doc: ImprovementDoc): Improvement =>
  toDto(improvementSchema.parse(doc));

/** Everything not settled yet, and what was touched since. */
export async function listImprovements(
  userId: string,
  since: string,
): Promise<Improvement[]> {
  const docs = await (await col())
    .find({
      userId,
      $or: [{ state: { $in: [...OPEN] } }, { updatedAt: { $gte: since } }],
    })
    .toArray();
  return (await decryptAllFor("improvements", userId, docs)).map(read);
}

export async function getImprovements(
  userId: string,
  ids: string[],
): Promise<Improvement[]> {
  if (!ids.length) return [];
  const docs = await (await col())
    .find({ userId, _id: { $in: ids } })
    .toArray();
  return (await decryptAllFor("improvements", userId, docs)).map(read);
}

/** How many ask for a pick. */
export async function countWaiting(userId: string): Promise<number> {
  return (await col()).countDocuments({ userId, state: "waiting" });
}

const isTaken = (err: unknown) =>
  (err as { code?: unknown } | null)?.code === 11000;

/**
 * Change one. `change` gets it as it is stored now, or null when there is
 * none, and runs again whenever another write got in first, so a pick and a
 * report never write over each other. It returns null to leave things as they
 * are. Gives back what is stored.
 */
export async function changeImprovement(
  userId: string,
  id: string,
  change: (now: Improvement | null) => Improvement | null,
): Promise<Improvement | null> {
  const c = await col();
  for (let attempt = 0; attempt < 8; attempt++) {
    const raw = await c.findOne({ _id: id, userId });
    const current = raw
      ? read(await decryptFor("improvements", userId, raw))
      : null;
    const next = change(current);
    if (!next) return current;
    const full = improvementSchema.parse({
      ...next,
      _id: id,
      userId,
      rev: (current?.rev ?? 0) + 1,
      updatedAt: new Date().toISOString(),
    });
    const sealed = await encryptFor("improvements", userId, full);
    if (current) {
      const res = await c.replaceOne(
        { _id: id, userId, rev: current.rev },
        sealed,
      );
      if (res.matchedCount) return toDto(full);
      continue;
    }
    try {
      await c.insertOne(sealed);
      return toDto(full);
    } catch (err) {
      // Somebody else made it first: read theirs and change that.
      if (!isTaken(err)) throw err;
    }
  }
  throw new Error("This kept changing while it was being saved. Try again.");
}

/** As stored: the driver hands bytes back in a wrapper of its own. */
type PictureRow = Omit<ImprovementPictureDoc, "bytes"> & {
  bytes: Uint8Array | Binary;
};

async function pictures() {
  const db = await getDb();
  return db.collection<PictureRow>("improvementPictures");
}

export async function addPicture(doc: ImprovementPictureDoc): Promise<void> {
  const bytes = await sealBytesFor(doc.userId, doc.bytes);
  await (await pictures()).insertOne({ ...doc, bytes });
}

export async function readPicture(
  userId: string,
  id: string,
): Promise<Pick<ImprovementPictureDoc, "type" | "bytes"> | null> {
  const row = await (await pictures()).findOne({ _id: id, userId });
  if (!row) return null;
  const sealed =
    row.bytes instanceof Uint8Array ? row.bytes : row.bytes.value();
  return { type: row.type, bytes: await openBytesFor(userId, sealed) };
}

/** What an account holds, without the bytes. */
export async function listPictures(
  userId: string,
): Promise<Omit<ImprovementPictureDoc, "bytes">[]> {
  return (await pictures())
    .find({ userId })
    .project<Omit<ImprovementPictureDoc, "bytes">>({ bytes: 0 })
    .toArray();
}

export async function usersWithPictures(): Promise<string[]> {
  return (await pictures()).distinct("userId");
}

export async function deletePictures(
  userId: string,
  ids: string[],
): Promise<void> {
  if (!ids.length) return;
  await (await pictures()).deleteMany({ userId, _id: { $in: ids } });
}
