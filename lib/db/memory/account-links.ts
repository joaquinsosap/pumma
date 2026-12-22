import { getStore } from "@/lib/store/memory";
import type { AccountLinkDoc } from "@/lib/schemas";

// One row per address: `_id` is made from it.

/**
 * Take an address for an account that is about to be made. False when somebody
 * took it a moment ago, so two clicks can't make two accounts. A row from
 * before `staleBefore` was left by one that never got made.
 */
export async function claimAddress(
  doc: AccountLinkDoc,
  staleBefore: string,
): Promise<boolean> {
  const { accountLinks } = getStore();
  const held = accountLinks.find((l) => l._id === doc._id);
  if (held && held.createdAt >= staleBefore) return false;
  await putAccountLink(doc);
  return true;
}

/** A new way in. The one before stops working. */
export async function putAccountLink(doc: AccountLinkDoc): Promise<void> {
  const { accountLinks } = getStore();
  const i = accountLinks.findIndex((l) => l._id === doc._id);
  if (i < 0) accountLinks.push(doc);
  else accountLinks[i] = doc;
}

export async function findAccountLink(
  tokenHash: string,
  now: string,
): Promise<AccountLinkDoc | null> {
  return (
    getStore().accountLinks.find(
      (l) => l.tokenHash === tokenHash && l.expiresAt > now,
    ) ?? null
  );
}

/** Use a link up: one caller gets it. */
export async function takeAccountLink(
  tokenHash: string,
  now: string,
): Promise<AccountLinkDoc | null> {
  const { accountLinks } = getStore();
  // Found and taken in one go, with nothing awaited in between.
  const i = accountLinks.findIndex(
    (l) => l.tokenHash === tokenHash && l.expiresAt > now,
  );
  return i < 0 ? null : accountLinks.splice(i, 1)[0];
}

/** No way in is left for this account. */
export async function dropAccountLinks(userId: string): Promise<void> {
  const { accountLinks } = getStore();
  const kept = accountLinks.filter((l) => l.userId !== userId);
  accountLinks.length = 0;
  accountLinks.push(...kept);
}
