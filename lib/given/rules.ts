// The accounts an owner gives, as the screens and the server both read them. No server-only import.
import type { Given } from "@/lib/schemas";

/** How long the link into an account works. */
export const ACCOUNT_LINK_DAYS = 7;

/**
 * Where a given account stands.
 * - waiting: nobody opened its link yet, so nobody can sign in to it
 * - in: open, with no subscription behind it
 * - ended: closed by an owner, with everything in it kept
 */
export type GivenState = "waiting" | "in" | "ended";

export function givenState(given: Given): GivenState {
  // Not opened outranks ended: a removal that stopped half way is still one to remove.
  if (!given.openedAt) return "waiting";
  return given.endedAt ? "ended" : "in";
}

/** One line of the owner's list. */
export type GivenAccount = {
  id: string;
  name: string;
  email: string;
  state: GivenState;
  /** YYYY-MM-DD where the owner is: when it was given, opened or ended. */
  day: string;
};

const ORDER: Record<GivenState, number> = { waiting: 0, in: 1, ended: 2 };

/** Who still has to open theirs, then who is in, then the ended ones. The newest of each first. */
export function byStateThenNewest(a: Given, b: Given): number {
  return (
    ORDER[givenState(a)] - ORDER[givenState(b)] || (a.at < b.at ? 1 : -1)
  );
}

/** What the page behind a link shows before anybody signs in. */
export type AccountLinkView = {
  name: string;
  email: string;
  /** Who gave it. */
  owner: string;
  /** Used before: this link sets a new password. */
  opened: boolean;
};
