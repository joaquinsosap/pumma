// Accounts an owner gives: made, opened with a link that works once, ended,
// given back and removed. Without a database a stand-in keeps the sign-in
// library's rows here; with one (DATA_SOURCE=mongodb) the library itself runs.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const REAL = process.env.DATA_SOURCE === "mongodb";

const session = vi.hoisted(() => ({
  user: null as { id: string; email: string | null } | null,
}));
const plans = vi.hoisted(() => new Map<string, string>());
const jar = vi.hoisted(() => new Map<string, string>());
const library = vi.hoisted(() => ({
  rows: [] as {
    id: string;
    email: string;
    hash: string | null;
    signedIn: number;
  }[],
  down: false,
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: () => undefined,
    set: (name: string, value: string) => jar.set(name, value),
  }),
}));
vi.mock("@/lib/auth/session", () => ({
  getSessionUser: async () => session.user,
  getSessionUserNow: async () => session.user,
}));
vi.mock("@/lib/db/subscriptions", () => ({
  getSubscriptionByUserId: async (userId: string) =>
    plans.has(userId) ? { userId, status: plans.get(userId) } : null,
}));
vi.mock("@/lib/auth/sign-ins", async (original) => {
  if (process.env.DATA_SOURCE === "mongodb") return original();
  const { bootstrapNewUser } = await import("@/lib/auth/bootstrap");
  const { rows } = library;
  const byId = (id: string) => rows.find((r) => r.id === id);
  const seen = (row: (typeof rows)[number] | undefined) =>
    row
      ? { id: row.id, email: row.email, hasPassword: row.hash !== null }
      : null;
  return {
    findSignIn: async (email: string) =>
      seen(rows.find((r) => r.email === email)),
    getSignIn: async (id: string) => seen(byId(id)),
    createSignIn: async (user: { id: string; name: string; email: string }) => {
      if (library.down) throw new Error("no database");
      rows.push({ id: user.id, email: user.email, hash: null, signedIn: 0 });
      await bootstrapNewUser(user);
    },
    hashPassword: async (password: string) => `hash of ${password}`,
    setPassword: async (id: string, hash: string) => {
      byId(id)!.hash = hash;
    },
    endSessions: async (id: string) => {
      byId(id)!.signedIn = 0;
    },
    signInHere: async (email: string, password: string) => {
      const row = rows.find((r) => r.email === email);
      if (row?.hash !== `hash of ${password}`) throw new Error("no");
      row.signedIn += 1;
      jar.set("session", email);
    },
  };
});

import { POST as askAboutLink } from "@/app/api/account/link/route";
import {
  endAccessAction,
  giveAccountAction,
  giveBackAction,
  newAccountLinkAction,
  removeUnopenedAction,
  switchOnAction,
} from "@/lib/actions/given";
import { openAccountAction } from "@/lib/actions/welcome";
import {
  createSignIn,
  findSignIn,
  hashPassword,
  setPassword,
  signInHere,
} from "@/lib/auth/sign-ins";
import { getAccessLevel } from "@/lib/billing/access";
import { exportUserData } from "@/lib/db/account";
import { closeUnopened, getUser, insertUser } from "@/lib/db/users";
import {
  endAccess,
  giveAccount,
  listGivenAccounts,
  lookAtAccountLink,
  newAccountLink,
  openAccount,
  openAgain,
  removeUnopened,
  switchOn,
} from "@/lib/given/give-server";
import { newLinkToken } from "@/lib/link-token";
import { newId } from "@/lib/store/memory";
import { call, junkIn } from "./junk";

const PASSWORD = "a long enough one";
const DEAD = {
  ok: false,
  error: "This link does not work any more. Ask for a new one.",
};
const NOT_YOURS = {
  ok: false,
  error: "Only the owner of this PUMMA can do that.",
};

const olga = { id: newId(), email: "olga@example.com" };

const somebody = (name: string) => ({
  name,
  email: `${name.toLowerCase()}-${newId()}@example.com`,
});

/** An account Olga made, with the link she would send. */
async function made(name = "Ana") {
  const who = somebody(name);
  const res = await giveAccount(olga, who);
  if (!res.ok || res.exists) throw new Error("It was not made");
  const { id } = (await findSignIn(who.email))!;
  return { ...who, id, token: res.link.token };
}

/** The same, and its person got in. */
async function opened(name = "Leo") {
  const who = await made(name);
  const res = await openAccount(who.token, PASSWORD);
  if (!res.ok) throw new Error(res.error);
  return who;
}

/** An account its person made themselves. */
async function signedUp(name = "Max") {
  const who = { ...somebody(name), id: newId() };
  await createSignIn(who);
  await setPassword(who.id, await hashPassword(PASSWORD));
  return who;
}

const inList = async (id: string) =>
  (await listGivenAccounts("UTC")).find((a) => a.id === id);
const stateOf = async (id: string) => (await inList(id))?.state;
const getsIn = (email: string, password: string) =>
  signInHere(email, password).then(
    () => true,
    () => false,
  );

beforeAll(async () => {
  await insertUser({
    _id: olga.id,
    name: "Olga",
    email: olga.email,
    createdAt: "2026-01-01",
  });
});
beforeEach(() => {
  process.env.BILLING_ENABLED = "1";
  process.env.OWNER_EMAILS = `${olga.email}, second-owner@example.com`;
  session.user = olga;
  jar.clear();
});
afterEach(() => {
  delete process.env.BILLING_ENABLED;
  delete process.env.OWNER_EMAILS;
  library.down = false;
  vi.useRealTimers();
});

describe("making an account for somebody", () => {
  it("makes one nobody can sign in to, and a link that says whose it is", async () => {
    const ana = await made("Ana");
    expect(await findSignIn(ana.email)).toEqual({
      id: ana.id,
      email: ana.email,
      hasPassword: false,
    });
    expect(await getsIn(ana.email, "")).toBe(false);
    expect(await lookAtAccountLink(ana.token)).toEqual({
      name: "Ana",
      email: ana.email,
      owner: "Olga",
      opened: false,
    });
    expect(await inList(ana.id)).toMatchObject({
      name: "Ana",
      email: ana.email,
      state: "waiting",
    });
  });

  it("starts it with what every new account has", async () => {
    const ana = await made("Ana");
    const all = await exportUserData(ana.id);
    expect(all.settings).toHaveLength(1);
    expect(all.projects.length).toBeGreaterThan(1);
  });

  it("makes one account out of two clicks at once", async () => {
    const ana = somebody("Ana");
    const both = await Promise.all([
      giveAccount(olga, ana),
      giveAccount(olga, ana),
    ]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    const listed = (await listGivenAccounts("UTC")).filter(
      (a) => a.email === ana.email,
    );
    expect(listed).toHaveLength(1);
    const link = both.find((r) => r.ok && !r.exists);
    const token = link && "link" in link ? link.link.token : "";
    expect(await openAccount(token, PASSWORD)).toMatchObject({ ok: true });
  });

  it("says why it can't be given, and changes nothing", async () => {
    const [waiting, inside, ended, payer] = [
      await made("Ana"),
      await opened("Leo"),
      await opened("Eddy"),
      await signedUp("Pam"),
    ];
    await endAccess(ended.id);
    plans.set(payer.id, "active");
    const demo = { ...somebody("Dee"), id: newId() };
    await createSignIn(demo);
    const second = { ...somebody("Sue"), id: newId() };
    await createSignIn(second);
    process.env.OWNER_EMAILS += `, ${second.email}`;

    const before = await listGivenAccounts("UTC");
    const refused = async (email: string) => {
      const res = await giveAccount(olga, { name: "X", email });
      expect(await switchOn(olga, email)).toMatchObject({ ok: false });
      return res.ok ? null : res.error;
    };
    expect(await refused(olga.email)).toMatch(/your own/);
    expect(await refused(waiting.email)).toMatch(/already.*in the list/);
    expect(await refused(inside.email)).toMatch(/already.*in the list/);
    expect(await refused(ended.email)).toMatch(/Give it back/);
    expect(await refused(payer.email)).toMatch(/subscription/);
    expect(await refused(second.email)).toMatch(/whole app already/);
    expect(await listGivenAccounts("UTC")).toEqual(before);
  });

  it("asks before it gives the app to an account somebody made themselves", async () => {
    const max = await signedUp("Max");
    expect(await getAccessLevel(max.id)).toBe("none");
    expect(await giveAccount(olga, { ...max, name: "Other" })).toEqual({
      ok: true,
      exists: true,
    });
    expect(await getAccessLevel(max.id)).toBe("none");
    expect(await inList(max.id)).toBeUndefined();

    expect(await switchOn(olga, max.email)).toEqual({ ok: true });
    expect(await getAccessLevel(max.id)).toBe("given");
    expect(await inList(max.id)).toMatchObject({ name: "Max", state: "in" });
    expect(await getsIn(max.email, PASSWORD)).toBe(true);
  });

  it("switches on nobody who has no account", async () => {
    const nobody = somebody("Nora");
    expect(await switchOn(olga, nobody.email)).toMatchObject({ ok: false });
    expect(await findSignIn(nobody.email)).toBeNull();
  });

  it("goes on from an account whose making stopped half way", async () => {
    const half = { ...somebody("Ana"), id: newId() };
    await createSignIn(half);
    const res = await giveAccount(olga, half);
    expect(res).toMatchObject({ ok: true, exists: false });
    expect(await stateOf(half.id)).toBe("waiting");
    const token = res.ok && !res.exists ? res.link.token : "";
    expect(await openAccount(token, PASSWORD)).toMatchObject({ ok: true });
    expect((await findSignIn(half.email))?.id).toBe(half.id);
  });

  it.skipIf(REAL)("can be tried again at once when it failed", async () => {
    const ana = somebody("Ana");
    library.down = true;
    await expect(giveAccount(olga, ana)).rejects.toThrow();
    library.down = false;
    expect(await giveAccount(olga, ana)).toMatchObject({ ok: true });
  });
});

describe("the link into it", () => {
  it("opens it once, with the password its person picked", async () => {
    const ana = await made("Ana");
    expect(await openAccount(ana.token, PASSWORD)).toEqual({
      ok: true,
      email: ana.email,
    });
    expect(await getsIn(ana.email, PASSWORD)).toBe(true);
    expect(await stateOf(ana.id)).toBe("in");
    expect(await getAccessLevel(ana.id)).toBe("given");

    expect(await lookAtAccountLink(ana.token)).toBeNull();
    expect(await openAccount(ana.token, "another long one")).toEqual(DEAD);
    expect(await getsIn(ana.email, PASSWORD)).toBe(true);
  });

  it("opens it for one of two people using it at once", async () => {
    const ana = await made("Ana");
    const words = ["the first password", "the second password"];
    const both = await Promise.all(words.map((w) => openAccount(ana.token, w)));
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    const won = both.findIndex((r) => r.ok);
    expect(await getsIn(ana.email, words[won])).toBe(true);
    expect(await getsIn(ana.email, words[1 - won])).toBe(false);
  });

  it("is still good after a password that is too short or too long", async () => {
    const ana = await made("Ana");
    for (const password of ["", "too short", "x".repeat(129)]) {
      expect(await openAccount(ana.token, password)).toMatchObject({
        ok: false,
        error: expect.stringContaining("characters"),
      });
    }
    expect(await openAccount(ana.token, PASSWORD)).toMatchObject({ ok: true });
  });

  it("runs out after a week", async () => {
    const [ana, leo] = [await made("Ana"), await made("Leo")];
    const start = Date.now();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(start + 7 * 86_400_000 - 60_000);
    expect(await openAccount(ana.token, PASSWORD)).toMatchObject({ ok: true });
    vi.setSystemTime(start + 7 * 86_400_000 + 60_000);
    expect(await lookAtAccountLink(leo.token)).toBeNull();
    expect(await openAccount(leo.token, PASSWORD)).toEqual(DEAD);

    const again = await newAccountLink(leo.id);
    const token = again.ok ? again.link.token : "";
    expect(await openAccount(token, PASSWORD)).toMatchObject({ ok: true });
  });

  it("stops working once there is a newer one", async () => {
    const ana = await made("Ana");
    const again = await newAccountLink(ana.id);
    if (!again.ok) throw new Error(again.error);
    expect(await openAccount(ana.token, PASSWORD)).toEqual(DEAD);
    expect(await openAccount(again.link.token, PASSWORD)).toMatchObject({
      ok: true,
    });
  });

  it("sets a new password for somebody who forgot theirs", async () => {
    const leo = await opened("Leo");
    const res = await newAccountLink(leo.id);
    if (!res.ok) throw new Error(res.error);
    // Until it is used, nothing about how they get in has changed.
    expect(await getsIn(leo.email, PASSWORD)).toBe(true);
    expect(await lookAtAccountLink(res.link.token)).toMatchObject({
      opened: true,
    });
    const since = await inList(leo.id);
    expect(await openAccount(res.link.token, "the new password")).toMatchObject(
      { ok: true },
    );
    expect(await getsIn(leo.email, PASSWORD)).toBe(false);
    expect(await getsIn(leo.email, "the new password")).toBe(true);
    expect(await inList(leo.id)).toEqual(since);
  });

  it("is never kept, only its fingerprint", async () => {
    const ana = await made("Ana");
    const { getStore } = await import("@/lib/store/memory");
    const kept = REAL
      ? await (await import("@/lib/mongodb"))
          .getDb()
          .then((db) => db.collection("accountLinks").find().toArray())
      : getStore().accountLinks;
    expect(kept.some((l) => l.userId === ana.id)).toBe(true);
    expect(JSON.stringify(kept)).not.toContain(ana.token);
    expect(JSON.stringify(kept)).not.toContain(ana.email);
  });
});

describe("ending it and giving it back", () => {
  it("shuts the account and keeps everything in it", async () => {
    const leo = await opened("Leo");
    const before = await exportUserData(leo.id);
    expect(await endAccess(leo.id)).toBe(true);
    expect(await getAccessLevel(leo.id)).toBe("none");
    expect(await stateOf(leo.id)).toBe("ended");
    expect(await exportUserData(leo.id)).toEqual(before);

    expect(await openAgain(leo.id)).toBe(true);
    expect(await getAccessLevel(leo.id)).toBe("given");
    expect(await stateOf(leo.id)).toBe("in");
    expect(await getsIn(leo.email, PASSWORD)).toBe(true);
  });

  it("leaves no way in through a link made before", async () => {
    const leo = await opened("Leo");
    const res = await newAccountLink(leo.id);
    const token = res.ok ? res.link.token : "";
    await endAccess(leo.id);
    expect(await lookAtAccountLink(token)).toBeNull();
    expect(await openAccount(token, "the new password")).toEqual(DEAD);
    expect(await newAccountLink(leo.id)).toMatchObject({ ok: false });
    // Not even once it is given back.
    await openAgain(leo.id);
    expect(await openAccount(token, "the new password")).toEqual(DEAD);
  });

  it("never takes away a plan somebody pays for", async () => {
    const leo = await opened("Leo");
    plans.set(leo.id, "active");
    await endAccess(leo.id);
    expect(await getAccessLevel(leo.id)).toBe("subscribed");
    plans.set(leo.id, "canceled");
    expect(await getAccessLevel(leo.id)).toBe("none");
  });

  it("does nothing twice, and nothing to somebody it was not given to", async () => {
    const [leo, max] = [await opened("Leo"), await signedUp("Max")];
    expect(await openAgain(leo.id)).toBe(false);
    expect(await endAccess(leo.id)).toBe(true);
    expect(await endAccess(leo.id)).toBe(false);
    for (const id of [max.id, olga.id, newId()]) {
      expect(await endAccess(id)).toBe(false);
      expect(await openAgain(id)).toBe(false);
      expect(await removeUnopened(id)).toBe(false);
      expect(await newAccountLink(id)).toMatchObject({ ok: false });
    }
    expect((await getUser(max.id))?.given).toBeUndefined();
  });
});

describe("removing one", () => {
  it("takes an account nobody opened, and its link, and leaves the address free", async () => {
    const ana = await made("Ana");
    expect(await removeUnopened(ana.id)).toBe(true);
    expect(await getUser(ana.id)).toBeNull();
    expect(await inList(ana.id)).toBeUndefined();
    expect(await openAccount(ana.token, PASSWORD)).toEqual(DEAD);
    expect(await giveAccount(olga, ana)).toMatchObject({ ok: true });
  });

  it("never takes one somebody got in to, in use or ended", async () => {
    const leo = await opened("Leo");
    const before = await exportUserData(leo.id);
    expect(await removeUnopened(leo.id)).toBe(false);
    await endAccess(leo.id);
    expect(await removeUnopened(leo.id)).toBe(false);
    expect(await exportUserData(leo.id)).toEqual(before);
  });

  it("leaves a whole account or none when its person opens it at that moment", async () => {
    for (let i = 0; i < 6; i++) {
      const ana = await made("Ana");
      const [open, removed] = await Promise.all([
        openAccount(ana.token, PASSWORD),
        removeUnopened(ana.id),
      ]);
      expect(open.ok).toBe(!removed);
      expect((await getUser(ana.id)) !== null).toBe(open.ok);
      if (open.ok) expect(await getsIn(ana.email, PASSWORD)).toBe(true);
    }
  });

  it("can be done again when it stopped half way, and lets nobody in meanwhile", async () => {
    const ana = await made("Ana");
    await closeUnopened(ana.id, new Date().toISOString());
    expect(await openAccount(ana.token, PASSWORD)).toEqual(DEAD);
    expect(await stateOf(ana.id)).toBe("waiting");
    expect(await removeUnopened(ana.id)).toBe(true);
    expect(await getUser(ana.id)).toBeNull();
  });
});

describe("what the screens call", () => {
  /** Every change an owner can make, asked for one account. */
  const changes = (id: string, email: string) => [
    call("giveAccountAction", giveAccountAction, somebody("Eve")),
    call("switchOnAction", switchOnAction, email),
    call("newAccountLinkAction", newAccountLinkAction, id),
    call("endAccessAction", endAccessAction, id),
    call("giveBackAction", giveBackAction, id),
    call("removeUnopenedAction", removeUnopenedAction, id),
  ];

  it("works for the owner, a link in the answer to each that makes one", async () => {
    const who = { name: " Ana ", email: ` Ana-${newId()}@Example.com ` };
    const res = await giveAccountAction(who);
    const token = res.ok ? res.data?.link?.token : "";
    const seen = await lookAtAccountLink(token ?? "");
    expect(seen).toMatchObject({
      name: "Ana",
      email: who.email.trim().toLowerCase(),
    });

    expect(await openAccountAction({ token: token!, password: PASSWORD })).toEqual(
      { ok: true },
    );
    // The real library writes its cookie past this file's stand-in for one.
    if (!REAL) expect(jar.size).toBeGreaterThan(0);
    const { id } = (await findSignIn(seen!.email))!;
    expect(await newAccountLinkAction(id)).toMatchObject({
      ok: true,
      data: { link: { token: expect.any(String) } },
    });
    expect(await endAccessAction(id)).toEqual({ ok: true });
    expect(await giveBackAction(id)).toEqual({ ok: true });
    expect(await removeUnopenedAction(id)).toMatchObject({ ok: false });

    const max = await signedUp("Max");
    expect(await giveAccountAction(max)).toEqual({
      ok: true,
      data: { link: null },
    });
    expect(await switchOnAction(max.email)).toEqual({ ok: true });
    expect(await getAccessLevel(max.id)).toBe("given");
  });

  it("refuses everybody else, and changes nothing", async () => {
    const [ana, leo] = [await made("Ana"), await opened("Leo")];
    const before = await listGivenAccounts("UTC");
    const refused = async () => {
      for (const target of [ana, leo]) {
        for (const { name, run, args } of changes(target.id, target.email)) {
          expect(await run(args), name).toEqual(NOT_YOURS);
        }
      }
    };
    for (const user of [
      null,
      { id: leo.id, email: leo.email },
      { id: leo.id, email: "olga@example.com.evil.org" },
      // Signed in under the owner's own id, with an address that is not on the list.
      { id: olga.id, email: "olga@example.org" },
      { id: olga.id, email: null },
    ]) {
      session.user = user;
      await refused();
    }
    session.user = olga;
    process.env.BILLING_ENABLED = "0";
    await refused();
    process.env.BILLING_ENABLED = "1";
    expect(await listGivenAccounts("UTC")).toEqual(before);
    expect(await lookAtAccountLink(ana.token)).not.toBeNull();
  });

  it("answers junk without breaking the list or touching anybody", async () => {
    const [ana, leo] = [await made("Ana"), await opened("Leo")];
    const others = async () =>
      (await listGivenAccounts("UTC")).filter((a) => a.id !== leo.id);
    const known = await others();
    for (const { name, run, args } of changes(leo.id, leo.email)) {
      for (const [how, junk] of junkIn(args)) {
        const res = (await run(junk)) as { ok: boolean };
        expect(typeof res.ok, `${name}, ${how}`).toBe("boolean");
        const now = await others();
        expect(now, `${name}, ${how}`).toEqual(
          expect.arrayContaining(known),
        );
      }
    }
    const open = call("openAccountAction", openAccountAction, {
      token: ana.token,
      password: "short",
    });
    for (const [how, junk] of junkIn(open.args)) {
      const { password } = (junk[0] ?? {}) as { password?: unknown };
      // Some of the junk is long enough to be a password.
      if (typeof password === "string" && password.length >= 10) continue;
      expect(await open.run(junk), how).toMatchObject({ ok: false });
    }
    expect(await stateOf(ana.id)).toBe("waiting");
  }, 60_000);

  it("says which part of what was typed is wrong", async () => {
    expect(
      await giveAccountAction({ name: "Ana", email: "ana at example" }),
    ).toEqual({ ok: false, error: "That is not an email address." });
    expect(
      await giveAccountAction({ ...somebody("Ana"), name: "x".repeat(65) }),
    ).toMatchObject({ ok: false, error: expect.stringContaining("64") });
  });
});

describe("what the page asks about a link", () => {
  const ask = (body: unknown, origin = "https://pumma.test") =>
    askAboutLink(
      new Request("https://pumma.test/api/account/link", {
        method: "POST",
        headers: { origin, host: "pumma.test" },
        body: typeof body === "string" ? body : JSON.stringify(body),
      }),
    );

  it("says whose account it is and no more, and nothing keeps the answer", async () => {
    const ana = await made("Ana");
    const res = await ask({ token: ana.token });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({
      account: { name: "Ana", email: ana.email, owner: "Olga", opened: false },
    });
  });

  it("answers every link that opens nothing the same", async () => {
    const ana = await made("Ana");
    await openAccount(ana.token, PASSWORD);
    for (const body of [
      { token: ana.token },
      { token: newLinkToken() },
      { token: "x".repeat(5_000) },
      { token: { $ne: null } },
      {},
      null,
      "not json",
    ]) {
      const res = await ask(body);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ account: null });
    }
  });

  it("answers no other site's page", async () => {
    const ana = await made("Ana");
    const res = await ask({ token: ana.token }, "https://evil.example.org");
    expect(res.status).toBe(403);
  });
});

it("keeps the mark of who gave it out of what its person can download", async () => {
  const leo = await opened("Leo");
  const { profile } = await exportUserData(leo.id);
  expect(profile).toHaveLength(1);
  expect(JSON.stringify(profile)).not.toContain(olga.id);
});
