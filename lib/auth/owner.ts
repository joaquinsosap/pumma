// Who may give accounts away: somebody signed in with an address on the
// server's own OWNER_EMAILS list, where billing is on. Never
// `getAccessLevel() === "owner"`: with billing off that is everybody.
import "server-only";
import { cache } from "react";
import { getSessionUser, getSessionUserNow } from "@/lib/auth/session";
import { billingEnabled, ownerEmails } from "@/lib/billing/access";

export type Owner = { id: string; email: string };

function asOwner(
  user: { id: string; email: string | null } | null,
): Owner | null {
  const email = user?.email?.trim().toLowerCase();
  if (!user || !email || !billingEnabled()) return null;
  return ownerEmails().includes(email) ? { id: user.id, email } : null;
}

/** The owner looking at a page, or null. */
export const getOwner = cache(
  async (): Promise<Owner | null> => asOwner(await getSessionUser()),
);

/** The owner asking for a change, or null. */
export async function getOwnerNow(): Promise<Owner | null> {
  return asOwner(await getSessionUserNow());
}
