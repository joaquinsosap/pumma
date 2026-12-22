// The sign-in side of an account that was made for somebody, written through the
// library's own store. Its sign-up call would do the same, and sign in whoever
// makes the account as the new person.
import "server-only";
import { headers } from "next/headers";
import { getAuth } from "@/lib/auth";

export type SignIn = {
  id: string;
  email: string;
  /** Without one nobody can sign in to it yet. */
  hasPassword: boolean;
};

const context = async () => await getAuth().$context;

/** Who signs in with this address, or null when nobody does. */
export async function findSignIn(email: string): Promise<SignIn | null> {
  const { internalAdapter } = await context();
  const found = await internalAdapter.findUserByEmail(email);
  return found && (await signInOf(found.user));
}

/** How this account signs in, or null when it is gone. */
export async function getSignIn(userId: string): Promise<SignIn | null> {
  const { internalAdapter } = await context();
  const user = await internalAdapter.findUserById(userId);
  return user && (await signInOf(user));
}

async function signInOf(user: { id: string; email: string }): Promise<SignIn> {
  const { internalAdapter } = await context();
  const own = await internalAdapter.findCredentialAccount(user.id);
  return {
    id: user.id,
    email: user.email.toLowerCase(),
    hasPassword: Boolean(own?.password),
  };
}

/** A new account under the id it was promised, with no password. The library's own hook gives it everything a new account starts with. */
export async function createSignIn(user: {
  id: string;
  name: string;
  email: string;
}): Promise<void> {
  const { internalAdapter } = await context();
  const made = await internalAdapter.createUser(
    { ...user, emailVerified: false },
    { method: "email-password" },
  );
  if (made?.id !== user.id) throw new Error("The account was not made.");
}

/** What is stored of a password. The slow part, so it is done before a link is used up. */
export async function hashPassword(password: string): Promise<string> {
  return (await context()).password.hash(password);
}

/** Set an account's password to one that was hashed. */
export async function setPassword(userId: string, hash: string): Promise<void> {
  const { internalAdapter } = await context();
  if (await internalAdapter.findCredentialAccount(userId)) {
    await internalAdapter.updatePassword(userId, hash);
    return;
  }
  await internalAdapter.createAccount({
    userId,
    providerId: "credential",
    accountId: userId,
    password: hash,
  });
}

/** Sign an account out everywhere. */
export async function endSessions(userId: string): Promise<void> {
  await (await context()).internalAdapter.deleteUserSessions(userId);
}

/** Sign in here, in this browser, in place of whoever was. */
export async function signInHere(
  email: string,
  password: string,
): Promise<void> {
  const { api } = getAuth();
  const here = await headers();
  await api.signOut({ headers: here });
  await api.signInEmail({ body: { email, password }, headers: here });
}
