import { toDto } from "@/lib/schemas";
import {
  improvementSchema,
  type Improvement,
  type ImprovementDoc,
  type ImprovementPictureDoc,
} from "@/lib/schemas/improvement";
import { getStore } from "@/lib/store/memory";

const read = (doc: ImprovementDoc): Improvement =>
  toDto(improvementSchema.parse(structuredClone(doc)));

const mine = (userId: string) =>
  getStore().improvements.filter((i) => i.userId === userId);

const isSettled = (i: ImprovementDoc) =>
  i.state === "built" || i.state === "refused";

export async function listImprovements(
  userId: string,
  since: string,
): Promise<Improvement[]> {
  return mine(userId)
    .filter((i) => !isSettled(i) || i.updatedAt >= since)
    .map(read);
}

export async function getImprovements(
  userId: string,
  ids: string[],
): Promise<Improvement[]> {
  return mine(userId)
    .filter((i) => ids.includes(i._id))
    .map(read);
}

export async function countWaiting(userId: string): Promise<number> {
  return mine(userId).filter((i) => i.state === "waiting").length;
}

/** Mirrors the mongo layer's changeImprovement. */
export async function changeImprovement(
  userId: string,
  id: string,
  change: (now: Improvement | null) => Improvement | null,
): Promise<Improvement | null> {
  const store = getStore();
  const stored = mine(userId).find((i) => i._id === id);
  const current = stored ? read(stored) : null;
  const next = change(current);
  if (!next) return current;
  const full = improvementSchema.parse({
    ...next,
    _id: id,
    userId,
    rev: (current?.rev ?? 0) + 1,
    updatedAt: new Date().toISOString(),
  });
  if (stored) store.improvements[store.improvements.indexOf(stored)] = full;
  else store.improvements.push(full);
  return read(full);
}

const picturesOf = (userId: string) =>
  getStore().improvementPictures.filter((p) => p.userId === userId);

export async function addPicture(doc: ImprovementPictureDoc): Promise<void> {
  getStore().improvementPictures.push({ ...doc, bytes: doc.bytes.slice() });
}

export async function readPicture(
  userId: string,
  id: string,
): Promise<Pick<ImprovementPictureDoc, "type" | "bytes"> | null> {
  const row = picturesOf(userId).find((p) => p._id === id);
  return row ? { type: row.type, bytes: row.bytes } : null;
}

export async function listPictures(
  userId: string,
): Promise<Omit<ImprovementPictureDoc, "bytes">[]> {
  return picturesOf(userId).map(
    ({ _id, improvementId, type, size, createdAt }) => ({
      _id,
      userId,
      improvementId,
      type,
      size,
      createdAt,
    }),
  );
}

export async function usersWithPictures(): Promise<string[]> {
  return [...new Set(getStore().improvementPictures.map((p) => p.userId))];
}

export async function deletePictures(
  userId: string,
  ids: string[],
): Promise<void> {
  const store = getStore();
  store.improvementPictures = store.improvementPictures.filter(
    (p) => p.userId !== userId || !ids.includes(p._id),
  );
}
