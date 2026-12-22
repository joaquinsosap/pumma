import { getStore } from "@/lib/store/memory";
import { toDto, type Given, type User, userSchema } from "@/lib/schemas";
import type { UserDoc } from "@/lib/schemas";

export async function getUser(userId: string): Promise<User | null> {
  const store = getStore();
  const doc = store.users.find((u) => u._id === userId);
  return doc ? toDto(userSchema.parse(doc)) : null;
}

/** Created once at signup (auth bootstrap). Idempotent. */
export async function insertUser(doc: UserDoc): Promise<User> {
  const store = getStore();
  const existing = store.users.find((u) => u._id === doc._id);
  if (existing) return toDto(userSchema.parse(existing));
  store.users.push(doc);
  return toDto(userSchema.parse(doc));
}

export async function updateUser(
  userId: string,
  patch: Partial<Pick<UserDoc, "name" | "email">>,
): Promise<User | null> {
  const store = getStore();
  const idx = store.users.findIndex((u) => u._id === userId);
  if (idx < 0) return null;
  store.users[idx] = { ...store.users[idx], ...patch };
  return toDto(userSchema.parse(store.users[idx]));
}

/** Every account somebody was given. It reads across accounts, so only an owner's own page may ask. */
export async function listGivenUsers(): Promise<User[]> {
  return getStore()
    .users.filter((u) => u.given)
    .map((u) => toDto(userSchema.parse(u)));
}

/** Change the mark on one account, if `when` says it may. False when it may not, or there is no such account. */
function mark(
  userId: string,
  when: (given: Given) => boolean,
  patch: (given: Given) => Partial<Given>,
): boolean {
  const { users } = getStore();
  const i = users.findIndex((u) => u._id === userId);
  const given = users[i]?.given;
  if (!given || !when(given)) return false;
  users[i] = { ...users[i], given: { ...given, ...patch(given) } };
  return true;
}

export async function setGiven(userId: string, given: Given): Promise<boolean> {
  const { users } = getStore();
  const i = users.findIndex((u) => u._id === userId);
  if (i < 0) return false;
  users[i] = { ...users[i], given };
  return true;
}

/** Its person got in. False when it was ended first. */
export async function openGiven(userId: string, at: string): Promise<boolean> {
  return mark(
    userId,
    (g) => !g.endedAt,
    (g) => ({ openedAt: g.openedAt ?? at }),
  );
}

/** Close an account that is in use. False when it is not, or was closed already. */
export async function endGiven(userId: string, at: string): Promise<boolean> {
  return mark(
    userId,
    (g) => Boolean(g.openedAt) && !g.endedAt,
    () => ({ endedAt: at }),
  );
}

/** Close an account nobody opened, before it is removed. False when somebody got in first. */
export async function closeUnopened(
  userId: string,
  at: string,
): Promise<boolean> {
  return mark(
    userId,
    (g) => !g.openedAt,
    () => ({ endedAt: at }),
  );
}

export async function giveBack(userId: string): Promise<boolean> {
  return mark(
    userId,
    (g) => Boolean(g.openedAt && g.endedAt),
    () => ({ endedAt: null }),
  );
}
