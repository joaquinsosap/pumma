// The phones that may share into an account: making a code, switching one off,
// and telling whose phone is asking. A code adds things and reads tag names,
// and opens nothing else: no page and no other address takes it.
import "server-only";

import { getAccessLevel } from "@/lib/billing/access";
import {
  deleteShareKeys,
  findShareKey,
  insertShareKey,
  listShareKeys,
  markShareKeyUsed,
} from "@/lib/db/share-keys";
import { fingerprint, newLinkToken } from "@/lib/link-token";
import type { ShareKeyDoc } from "@/lib/schemas";
import { MAX_PHONES, phoneName, tokenIn, UNUSED_DAYS } from "@/lib/share/keys";
import { addressWithinLimit, phoneWithinLimit } from "@/lib/share/limit";
import { newId } from "@/lib/store/memory";

/** A phone as Settings lists it. */
export type SharePhone = Pick<
  ShareKeyDoc,
  "name" | "createdAt" | "lastUsedAt"
> & { id: string };

export async function listPhones(userId: string): Promise<SharePhone[]> {
  return (await listShareKeys(userId)).map(
    ({ _id, name, createdAt, lastUsedAt }) => ({ id: _id, name, createdAt, lastUsedAt }),
  );
}

/** A new code. It is told once: only its fingerprint is kept. Null when the account has as many as it can. */
export async function addPhone(
  userId: string,
  userAgent: string,
): Promise<{ phone: SharePhone; token: string } | null> {
  const phones = await listShareKeys(userId);
  const old = new Date(Date.now() - UNUSED_DAYS * 86_400_000).toISOString();
  const unused = phones.filter((p) => !p.lastUsedAt && p.createdAt < old);
  if (unused.length) await deleteShareKeys(userId, unused.map((p) => p._id));
  const kept = phones.filter((p) => !unused.includes(p));
  if (kept.length >= MAX_PHONES) return null;

  const token = newLinkToken();
  const phone = {
    name: phoneName(userAgent, kept.map((p) => p.name)),
    createdAt: new Date().toISOString(),
    lastUsedAt: null,
  };
  const _id = newId();
  await insertShareKey({ ...phone, _id, userId, tokenHash: fingerprint(token) });
  return { phone: { ...phone, id: _id }, token };
}

export const removePhone = async (userId: string, id: string) =>
  (await deleteShareKeys(userId, [id])) > 0;

export type PhoneAsking =
  | { ok: true; userId: string; name: string }
  | { ok: false; say: string };

const NOT_CONNECTED =
  "This phone is not connected. Open PUMMA, Settings, Share from your phone, and connect it again.";
const TOO_OFTEN = "Too many at once. Wait a minute and share it again.";

/** The last address in the list is the one our own proxy wrote. */
const addressOf = (req: Request) =>
  req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "none";

/** Whose phone this is, asked again on every share: the code, the account's plan, and how often. */
export async function phoneAsking(
  req: Request,
  code: unknown,
): Promise<PhoneAsking> {
  if (!(await addressWithinLimit(addressOf(req)))) {
    return { ok: false, say: TOO_OFTEN };
  }
  const token = tokenIn(code);
  const key = token ? await findShareKey(fingerprint(token)) : null;
  if (!key) return { ok: false, say: NOT_CONNECTED };
  if (!(await phoneWithinLimit(key._id, key.userId))) {
    return { ok: false, say: TOO_OFTEN };
  }
  const access = await getAccessLevel(key.userId);
  if (access === "none" || access === "demo") {
    return { ok: false, say: "Your PUMMA plan is over, so nothing was saved." };
  }
  await markShareKeyUsed(key._id, new Date().toISOString());
  return { ok: true, userId: key.userId, name: key.name };
}
