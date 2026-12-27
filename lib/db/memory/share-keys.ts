import { getStore } from "@/lib/store/memory";
import type { ShareKeyDoc } from "@/lib/schemas";

/** An account's phones, the first one first. */
export async function listShareKeys(userId: string): Promise<ShareKeyDoc[]> {
  return getStore()
    .shareKeys.filter((k) => k.userId === userId)
    .sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
}

export async function insertShareKey(doc: ShareKeyDoc): Promise<void> {
  getStore().shareKeys.push(doc);
}

export async function findShareKey(
  tokenHash: string,
): Promise<ShareKeyDoc | null> {
  return getStore().shareKeys.find((k) => k.tokenHash === tokenHash) ?? null;
}

export async function markShareKeyUsed(id: string, at: string): Promise<void> {
  const { shareKeys } = getStore();
  const i = shareKeys.findIndex((k) => k._id === id);
  if (i >= 0) shareKeys[i] = { ...shareKeys[i], lastUsedAt: at };
}

/** Switches phones off. The account is part of the ask, so nobody reaches another one's. */
export async function deleteShareKeys(
  userId: string,
  ids: string[],
): Promise<number> {
  const store = getStore();
  const kept = store.shareKeys.filter(
    (k) => !(k.userId === userId && ids.includes(k._id)),
  );
  const gone = store.shareKeys.length - kept.length;
  store.shareKeys = kept;
  return gone;
}
