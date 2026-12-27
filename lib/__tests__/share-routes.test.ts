// What a phone can do with its code: add things, tag what was shared, and
// nothing else. The rules for links and words are held in their own files.
import { beforeEach, describe, expect, it, vi } from "vitest";

const plan = vi.hoisted(() => ({ access: "subscribed" }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
}));
vi.mock("@/lib/billing/access", () => ({
  getAccessLevel: async () => plan.access,
}));

import { POST as place } from "@/app/api/share/place/route";
import { POST as share } from "@/app/api/share/route";
import { deleteAllUserData, exportUserData } from "@/lib/db/memory/account";
import * as notes from "@/lib/db/notes";
import { updateSettings } from "@/lib/db/settings";
import * as tags from "@/lib/db/tags";
import * as tasks from "@/lib/db/tasks";
import { newLinkToken } from "@/lib/link-token";
import { SHARE_TEXT_MAX } from "@/lib/share/link";
import { IDEA_ROW, LEAVE_ROW, WHY_ROW } from "@/lib/share/menu";
import { addPhone, listPhones, removePhone } from "@/lib/share/phone-server";
import { getStore, resetStore } from "@/lib/store/memory";
import {
  account,
  letIn,
  linkTagOf,
  projectOf,
  tagOf,
  taskOf,
  type Account,
} from "./sharing-fixture";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X)";
const REEL = "https://www.instagram.com/reel/AbC123/?igsh=MWx5==";
let me: Account;
let code = "";
let address = 0;

const send = async (
  to: typeof share,
  body: unknown,
  headers: Record<string, string> = {},
) => {
  const res = await to(
    new Request("https://pumma.test/api/share", {
      method: "POST",
      body: typeof body === "string" ? body : JSON.stringify(body),
      headers: { host: "pumma.test", "x-forwarded-for": `10.0.0.${address}`, ...headers },
    }),
  );
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toBe("no-store");
  return (await res.json()) as {
    ok: boolean;
    state: string;
    say: string;
    id: string;
    rows: string[];
    all: string[];
  };
};
const shared = (text: string) => send(share, { code, text });
const placed = (body: { id: string; pick?: string; words?: string }) =>
  send(place, { code, ...body });
const mine = async () =>
  (await tasks.listTasks(me.id)).filter((t) => t.sourceAt);
const myNotes = async () =>
  (await notes.listNotes(me.id)).filter((n) => n.sourceAt);
const tagNames = async (ids: string[]) => {
  const all = await tags.listTags(me.id);
  return ids.map((id) => all.find((t) => t.id === id)?.name).sort();
};

beforeEach(async () => {
  resetStore();
  plan.access = "subscribed";
  address += 1;
  me = await account("Ana");
  code = `https://pumma.test#${(await addPhone(me.id, IPHONE))!.token}`;
});

describe("sharing something", () => {
  it("keeps the link as it came, marked, with no project and no day", async () => {
    const res = await shared(REEL);
    expect(res).toMatchObject({ ok: true, state: "choose" });
    const [task] = await mine();
    expect(task).toMatchObject({
      id: res.id,
      description: "",
      sourceUrl: REEL,
      sourceFrom: "iPhone",
      projectId: null,
      due: null,
      status: "todo",
      lifeArea: "both",
    });
    expect(task.title).toMatch(/^Instagram reel, [A-Z][a-z]{2} \d+, \d\d:\d\d$/);
    expect(task.guestText).toBeFalsy();
    expect(await tagNames(task.tagIds)).toEqual(["personal", "shared", "work"]);
  });

  it("names two of a kind apart when they come in the same minute", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-27T11:49:26Z"), toFake: ["Date"] });
    try {
      await shared("https://www.instagram.com/share/AbC12dEfG");
      await shared("https://www.instagram.com/share/HiJ34kLmN");
    } finally {
      vi.useRealTimers();
    }
    const names = (await mine()).map((t) => t.title).sort();
    expect(names[1]).toBe(`${names[0]} (2)`);
  });

  it("takes an app's words as words: no tag, no day, and a stranger's", async () => {
    await shared(`Buy #now by friday !high https://example.com/a#b`);
    const [task] = await mine();
    expect(task).toMatchObject({
      title: "Buy #now by friday !high",
      sourceUrl: "https://example.com/a#b",
      due: null,
      priority: "med",
      guestText: true,
    });
    expect(await tagNames(task.tagIds)).toEqual(["personal", "shared", "work"]);
  });

  it("keeps words that came with no link", async () => {
    await shared("A thought worth keeping");
    expect(await mine()).toMatchObject([
      { title: "A thought worth keeping", sourceUrl: null },
    ]);
    expect((await shared("A thought worth keeping")).say).toMatch(/already have/);
    expect(await mine()).toHaveLength(1);
  });

  it("offers the tags used last, one per project, then the idea and the words", async () => {
    const project = await projectOf(me, "Trains");
    const trains = await tagOf(me, "trains", project.id, true);
    await tagOf(me, "music", null);
    await tasks.insertTask(taskOf(me, { title: "Rails", tagIds: [trains.id] }));
    const { rows } = await shared(REEL);
    expect(rows).toEqual(["#trains (project)", "#music", IDEA_ROW, WHY_ROW]);
  });

  it("leaves #shared off when that tag files things in a project of theirs", async () => {
    const project = await projectOf(me, "Shared");
    await tagOf(me, "shared", project.id, true);
    await shared(REEL);
    const [task] = await mine();
    expect(task.projectId).toBeNull();
    expect(await tagNames(task.tagIds)).toEqual(["personal", "work"]);
  });

  it("answers the try-it page without keeping it", async () => {
    const res = await shared("https://pumma.test/settings");
    expect(res).toMatchObject({ state: "done" });
    expect(await mine()).toHaveLength(0);
    expect((await listPhones(me.id))[0].lastUsedAt).not.toBeNull();
  });

  it("keeps nothing out of an empty share, and says so for one too long", async () => {
    expect(await shared("  ")).toMatchObject({ ok: false, state: "no" });
    expect(await shared("a".repeat(SHARE_TEXT_MAX + 1))).toMatchObject({
      ok: false,
      state: "no",
      say: expect.stringMatching(/too long/),
    });
    expect((await send(share, "not json")).ok).toBe(false);
    expect(await mine()).toHaveLength(0);
  });
});

describe("sharing it twice", () => {
  it("makes no second one and says where the first is and what became of it", async () => {
    const project = await projectOf(me, "Trains");
    await tagOf(me, "trains", project.id, true);
    const { id } = await shared(REEL);
    await placed({ id, pick: "#trains (project)" });
    await tasks.updateTask(me.id, id, {
      description: "Checked Dec 27. A lens trick.\nNot taken: you use it already",
    });
    const again = await shared("https://instagram.com/p/AbC123/?igsh=other");
    expect(again.id).toBe(id);
    expect(again.say).toBe(
      "You already have this one, since today, in Trains. Not taken: you use it already",
    );
    expect(again.rows[0]).toBe(LEAVE_ROW);
    expect(await mine()).toHaveLength(1);
  });

  it("makes one out of two that arrive at the same moment", async () => {
    const [a, b] = await Promise.all([shared(REEL), shared(REEL)]);
    expect(a.id).toBe(b.id);
    expect(await mine()).toHaveLength(1);
  });

  it("makes it again once the first was deleted", async () => {
    const { id } = await shared(REEL);
    await tasks.deleteTask(me.id, id);
    expect((await shared(REEL)).say).toMatch(/^Saved/);
    expect(await mine()).toHaveLength(1);
  });

  it("does not count a task that only has the link in its text", async () => {
    await tasks.insertTask(taskOf(me, { title: REEL, description: REEL }));
    expect((await shared(REEL)).say).toMatch(/^Saved/);
  });
});

describe("saying where it goes", () => {
  it("files it in the project of the tag pressed, still marked", async () => {
    const project = await projectOf(me, "Trains");
    await tagOf(me, "trains", project.id, true);
    const { id } = await shared(REEL);
    expect(await placed({ id, pick: "#trains (project)" })).toMatchObject({
      ok: true,
      state: "done",
      say: "Saved in Trains",
    });
    const [task] = await mine();
    expect(task).toMatchObject({ projectId: project.id, lifeArea: "personal" });
    expect(await tagNames(task.tagIds)).toEqual(["personal", "shared", "trains"]);
  });

  it("takes why they kept it, with a #tag in it", async () => {
    await tagOf(me, "music", null);
    const { id } = await shared(REEL);
    const res = await placed({ id, pick: WHY_ROW, words: "for the intro #music #slow" });
    expect(res.say).toBe("Tagged #music, #slow: for the intro");
    const [task] = await mine();
    expect(task.title).toBe("for the intro");
    expect(await tagNames(task.tagIds)).toEqual(["music", "personal", "shared", "slow", "work"]);
  });

  it("puts their words on top of what the app sent", async () => {
    const { id } = await shared(`How to light a scene ${REEL}`);
    await placed({ id, words: "for the night map" });
    expect((await mine())[0]).toMatchObject({
      title: "How to light a scene",
      description: "for the night map",
    });
  });

  it("makes an idea a note in the Ideas folder, link and mark with it", async () => {
    const { id } = await shared(REEL);
    expect((await placed({ id, pick: IDEA_ROW })).say).toBe("Saved as an idea in Notes");
    expect(await mine()).toHaveLength(0);
    const [note] = await myNotes();
    expect(note).toMatchObject({ sourceUrl: REEL, sourceFrom: "iPhone", lifeArea: "both" });
    expect(await tagNames(note.tagIds)).toEqual(["idea", "personal", "shared", "work"]);
    const idea = (await tags.listTags(me.id)).find((t) => t.name === "idea");
    expect(idea?.folder).toBe("Ideas");
    expect((await shared(REEL)).say).toBe("You already have this one, since today, in Notes.");
    // The words come after the press, and find the note.
    await placed({ id: note.id, words: "a train game" });
    expect((await myNotes())[0].title).toBe("a train game");
  });

  it("keeps a task somebody worked on: an idea is then only its tag", async () => {
    const { id } = await shared(REEL);
    await tasks.updateTask(me.id, id, {
      subtasks: [{ id: "s1", title: "Try it", done: false }],
    });
    await placed({ id, pick: IDEA_ROW });
    expect(await myNotes()).toHaveLength(0);
    expect(await tagNames((await mine())[0].tagIds)).toContain("idea");
  });

  it("changes nothing on a row that means nothing", async () => {
    const { id } = await shared(REEL);
    const before = await mine();
    for (const pick of [LEAVE_ROW, "#gone", undefined]) {
      expect((await placed({ id, pick })).ok).toBe(true);
    }
    expect(await mine()).toEqual(before);
  });

  it("reaches nothing that was not shared, and nobody else's", async () => {
    const other = await account("Leo");
    const plain = await tasks.insertTask(taskOf(me, { title: "Mine" }));
    const theirs = await tasks.insertTask({
      ...taskOf(other, { title: "Theirs" }),
      sourceAt: "2026-12-20T10:00:00.000Z",
    });
    for (const id of [plain.id, theirs.id, "nope", "0".repeat(24)]) {
      expect((await placed({ id, words: "changed" })).ok, id).toBe(false);
    }
    expect((await tasks.getTask(me.id, plain.id))?.title).toBe("Mine");
    expect((await tasks.getTask(other.id, theirs.id))?.title).toBe("Theirs");
  });
});

describe("a project of somebody else's", () => {
  it("takes it with its link and mark, and says who will see it", async () => {
    const leo = await account("Leo");
    const project = await projectOf(leo, "Films");
    await tagOf(leo, "films", project.id, true);
    await letIn(leo, project, me, "editor");
    const name = (await tags.listTags(me.id)).find((t) => t.projectId === project.id)!.name;
    const { id } = await shared(REEL);
    expect((await placed({ id, pick: `#${name} (project)` })).say).toBe(
      "Saved in Films. Leo will see it",
    );
    const [theirs] = await tasks.listTasks(leo.id);
    expect(theirs).toMatchObject({ sourceUrl: REEL, projectId: project.id });
    expect(theirs.sourceAt).toBeTruthy();
    // Which phone it was is nobody else's.
    expect(theirs.sourceFrom).toBeUndefined();
    expect((await shared(REEL)).say).toMatch(/already have this one, since today, in Films/);
  });

  it("is not offered to somebody who can only look at it", async () => {
    const leo = await account("Leo");
    const project = await projectOf(leo, "Films");
    await tagOf(leo, "films", project.id, true);
    await letIn(leo, project, me, "viewer");
    const link = await linkTagOf(me, project);
    const { all, id } = await shared(REEL);
    const name = (await tags.listTags(me.id)).find((t) => t.id === link)!.name;
    expect(all.join()).not.toContain(name);
    expect((await placed({ id, words: `#${name}` })).ok).toBe(false);
  });
});

describe("the code", () => {
  it("opens nothing when it is wrong, cut, or was switched off", async () => {
    for (const bad of [undefined, "", "https://pumma.test#", `x#${newLinkToken()}`]) {
      const res = await send(share, { code: bad, text: REEL });
      expect(res).toMatchObject({ ok: false, state: "no" });
      expect(res.say).toMatch(/not connected/);
    }
    await removePhone(me.id, (await listPhones(me.id))[0].id);
    expect(await shared(REEL)).toMatchObject({ ok: false, state: "no" });
    expect(await mine()).toHaveLength(0);
  });

  it("stops with the plan, and never works for a demo", async () => {
    for (const access of ["none", "demo"]) {
      plan.access = access;
      expect(await shared(REEL)).toMatchObject({ ok: false, state: "no" });
    }
    expect(await mine()).toHaveLength(0);
  });

  it("is switched off by its own account only", async () => {
    const other = await account("Leo");
    const [phone] = await listPhones(me.id);
    expect(await removePhone(other.id, phone.id)).toBe(false);
    expect(await listPhones(me.id)).toHaveLength(1);
  });

  it("is slowed down when it is used too often", async () => {
    const said = [];
    for (let i = 0; i < 32; i++) {
      said.push(await send(share, { code, text: "" }, { "x-forwarded-for": `10.1.${i}.1` }));
    }
    expect(said[29].say).not.toMatch(/Too many/);
    expect(said[31]).toMatchObject({ state: "no", say: expect.stringMatching(/Too many/) });
  });

  it("is slowed down for an address that guesses", async () => {
    let last = await send(share, { code: "x", text: REEL });
    for (let i = 0; i < 61; i++) last = await send(share, { code: "x", text: REEL });
    expect(last.say).toMatch(/Too many/);
  });

  it("is stored as a fingerprint, out of an export, and gone with the account", async () => {
    const token = code.split("#")[1];
    expect(JSON.stringify(getStore().shareKeys)).not.toContain(token);
    expect(JSON.stringify(await exportUserData(me.id))).not.toContain("tokenHash");
    await deleteAllUserData(me.id);
    expect(getStore().shareKeys).toHaveLength(0);
  });
});

describe("the day it is", () => {
  it("is the person's own, not the server's", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-27T02:10:00Z"), toFake: ["Date"] });
    try {
      getStore().settings.push({ ...getStore().settings[0], _id: "s2", userId: me.id });
      await updateSettings(me.id, { timezone: "America/Montevideo" });
      await shared(REEL);
      expect((await mine())[0]).toMatchObject({
        title: "Instagram reel, Dec 26, 23:10",
        createdAt: "2026-12-26",
      });
    } finally {
      vi.useRealTimers();
    }
  });
});
