// Accounts an owner gives: the whole app, with no subscription behind it.
//
// The owner never learns a password. A new account has none, so nobody can sign
// in to it until its person opens the link and picks one. PUMMA sends no mail:
// the owner copies the link and sends it. It works once (see lib/link-token.ts).
import "server-only";

import { bootstrapNewUser } from "@/lib/auth/bootstrap";
import type { Owner } from "@/lib/auth/owner";
import { passwordRefusal } from "@/lib/auth/password";
import {
  createSignIn,
  endSessions,
  findSignIn,
  getSignIn,
  hashPassword,
  setPassword,
} from "@/lib/auth/sign-ins";
import { getAccessLevel } from "@/lib/billing/access";
import { deleteAllUserData } from "@/lib/db/account";
import {
  claimAddress,
  dropAccountLinks,
  findAccountLink,
  putAccountLink,
  takeAccountLink,
} from "@/lib/db/account-links";
import {
  closeUnopened,
  endGiven,
  getUser,
  giveBack,
  listGivenUsers,
  openGiven,
  setGiven,
} from "@/lib/db/users";
import { iso } from "@/lib/date";
import {
  ACCOUNT_LINK_DAYS,
  type AccountLinkView,
  byStateThenNewest,
  type GivenAccount,
  givenState,
} from "@/lib/given/rules";
import { fingerprint, isLinkToken, newLinkToken } from "@/lib/link-token";
import { personName } from "@/lib/sharing/rules";
import { newId } from "@/lib/store/memory";

type Outcome<T> = ({ ok: true } & T) | { ok: false; error: string };
/** `token` goes after the "#" of the address, and is known here only once. */
type Link = { token: string; expiresAt: string };

const no = (error: string) => ({ ok: false as const, error });
const DEAD_LINK = "This link does not work any more. Ask for a new one.";
/** The account went, or changed, between the page and the click. */
const CHANGED = "That changed since this page was drawn. Try again.";
/** A claim older than this was left by an account that never got made. */
const CLAIM_MS = 60_000;

const now = () => new Date().toISOString();

/** The row for a new way into an account, and the one copy of its token. */
function linkFor(userId: string, email: string) {
  const token = newLinkToken();
  const createdAt = now();
  const expiresAt = new Date(
    Date.parse(createdAt) + ACCOUNT_LINK_DAYS * 86_400_000,
  ).toISOString();
  return {
    link: { token, expiresAt },
    row: {
      _id: fingerprint(email),
      userId,
      tokenHash: fingerprint(token),
      createdAt,
      expiresAt,
    },
  };
}

/** Why an account that is there already can't be given. Null when it can. */
async function giveRefusal(userId: string): Promise<string | null> {
  const user = await getUser(userId);
  if (user?.isDemo) return "That address belongs to a demo.";
  if (user?.given) {
    return givenState(user.given) === "ended"
      ? "You ended this account. Give it back in the list."
      : "You gave this address an account already. It is in the list.";
  }
  const level = await getAccessLevel(userId);
  if (level === "owner") return "This account has the whole app already.";
  if (level === "subscribed") {
    return "This account has a subscription, so there is nothing to give.";
  }
  return null;
}

/**
 * Make an account for somebody, and the link that opens it.
 *
 * An address that has an account comes back as `exists`, with nothing changed:
 * the owner is asked first, and `switchOn` does it. Its person has a password,
 * so there is no link.
 */
export async function giveAccount(
  owner: Owner,
  { name, email }: { name: string; email: string },
): Promise<Outcome<{ exists: true } | { exists: false; link: Link }>> {
  if (email === owner.email) return no("That is your own account.");
  const signIn = await findSignIn(email);
  if (signIn) {
    const refused = await giveRefusal(signIn.id);
    if (refused) return no(refused);
    if (signIn.hasPassword) return { ok: true, exists: true };
  }
  const { link, row } = linkFor(signIn?.id ?? newId(), email);
  if (signIn) {
    // Its making stopped half way, so it goes on from there.
    if (!(await getUser(signIn.id))) {
      await bootstrapNewUser({ id: signIn.id, name, email });
    }
    await putAccountLink(row);
  } else {
    const stale = new Date(Date.now() - CLAIM_MS).toISOString();
    if (!(await claimAddress(row, stale))) {
      return no("That account is being made right now. Try again in a minute.");
    }
    try {
      await createSignIn({ id: row.userId, name, email });
    } catch (err) {
      await dropAccountLinks(row.userId);
      throw err;
    }
  }
  await setGiven(row.userId, {
    at: row.createdAt,
    by: owner.id,
    openedAt: null,
    endedAt: null,
  });
  return { ok: true, exists: false, link };
}

/** Give the whole app to an account its person made themselves. */
export async function switchOn(
  owner: Owner,
  email: string,
): Promise<Outcome<object>> {
  const signIn = await findSignIn(email);
  if (!signIn?.hasPassword) return no(CHANGED);
  const refused = await giveRefusal(signIn.id);
  if (refused) return no(refused);
  const at = now();
  const given = { at, by: owner.id, openedAt: at, endedAt: null };
  return (await setGiven(signIn.id, given)) ? { ok: true } : no(CHANGED);
}

/** Another link into an account that was given: the first one ran out, or its person forgot the password. The one before stops working. */
export async function newAccountLink(
  userId: string,
): Promise<Outcome<{ link: Link }>> {
  const [user, signIn] = await Promise.all([
    getUser(userId),
    getSignIn(userId),
  ]);
  if (!signIn || !user?.given || user.given.endedAt) return no(CHANGED);
  const { link, row } = linkFor(userId, signIn.email);
  await putAccountLink(row);
  return { ok: true, link };
}

/** Close an account that was given. Everything in it stays, and a plan its person pays for goes on. */
export async function endAccess(userId: string): Promise<boolean> {
  if (!(await endGiven(userId, now()))) return false;
  await dropAccountLinks(userId);
  return true;
}

export async function openAgain(userId: string): Promise<boolean> {
  return giveBack(userId);
}

/** Remove an account nobody ever opened. Closed first, so the link can't open it on the way out. */
export async function removeUnopened(userId: string): Promise<boolean> {
  if (!(await closeUnopened(userId, now()))) return false;
  await deleteAllUserData(userId);
  return true;
}

/** The accounts that were given, for the owner's own page. */
export async function listGivenAccounts(
  timeZone: string,
): Promise<GivenAccount[]> {
  const given = (await listGivenUsers()).flatMap((u) =>
    u.given ? [{ ...u, given: u.given }] : [],
  );
  return given
    .sort((a, b) => byStateThenNewest(a.given, b.given))
    .map((u) => {
      const { at, openedAt, endedAt } = u.given;
      const state = givenState(u.given);
      const since = { waiting: at, in: openedAt, ended: endedAt }[state] ?? at;
      return {
        id: u.id,
        name: personName(u.name),
        email: u.email ?? "",
        state,
        day: iso(new Date(since), timeZone),
      };
    });
}

/** The account behind a link that still works, or null. */
async function openLink(token: string) {
  if (!isLinkToken(token)) return null;
  const link = await findAccountLink(fingerprint(token), now());
  if (!link) return null;
  const [user, signIn] = await Promise.all([
    getUser(link.userId),
    getSignIn(link.userId),
  ]);
  return user?.given && !user.given.endedAt && signIn
    ? { user, given: user.given, signIn }
    : null;
}

/** What a link opens, for the page that asks for a password. Whoever holds the link may see this much. */
export async function lookAtAccountLink(
  token: string,
): Promise<AccountLinkView | null> {
  const open = await openLink(token);
  if (!open) return null;
  return {
    name: personName(open.user.name),
    email: open.signIn.email,
    owner: personName((await getUser(open.given.by))?.name),
    opened: open.given.openedAt !== null,
  };
}

/** Use a link: the account gets this password, and is signed out everywhere it was in. */
export async function openAccount(
  token: string,
  password: string,
): Promise<Outcome<{ email: string }>> {
  const open = await openLink(token);
  if (!open) return no(DEAD_LINK);
  // Everything that can say no comes before the link is used up.
  const refused = passwordRefusal(password);
  if (refused) return no(refused);
  const hash = await hashPassword(password);
  const link = await takeAccountLink(fingerprint(token), now());
  if (!link || !(await openGiven(link.userId, now()))) return no(DEAD_LINK);
  await setPassword(link.userId, hash);
  await endSessions(link.userId);
  return { ok: true, email: open.signIn.email };
}
