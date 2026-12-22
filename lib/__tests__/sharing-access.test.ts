// A shared project, end to end over the store: who can read it, who can write
// it, and that access ends the moment it is taken back. Every read and write is
// tried as the owner, an editor, a viewer, somebody who was removed and a
// stranger.
//
// It only goes through the repositories, so the same file holds the database to
// the same rules: DATA_SOURCE=mongodb with a throwaway MONGODB_URI runs it there,
// with each account's text sealed under its own key.
import { beforeEach, describe, expect, it } from "vitest";
import { deleteAllUserData } from "@/lib/db/account";
import { insertGoal } from "@/lib/db/goals";
import * as rawNotes from "@/lib/db/notes";
import * as rawProjects from "@/lib/db/projects";
import {
  insertInvite,
  listInvites,
  listMemberships,
  listPeopleOf,
} from "@/lib/db/sharing";
import * as rawTags from "@/lib/db/tags";
import * as rawTasks from "@/lib/db/tasks";
import type { Project, Tag, Task } from "@/lib/schemas";
import * as access from "@/lib/sharing/access";
import { sharedMark } from "@/lib/sharing/mark-server";
import {
  cancelInvite,
  joinProject,
  leaveProject,
  lookAtInvite,
  makeInvite,
  removePerson,
  setJoinedSide,
  setNotesShared,
  setPersonRole,
} from "@/lib/sharing/people-server";
import {
  account,
  letIn,
  linkTagOf,
  projectOf,
  tagOf,
  taskOf,
  type Account,
} from "./sharing-fixture";

let olga: Account;
let ana: Account;
let leo: Account;
let eva: Account;
let zoe: Account;
let shared: Project;
let hidden: Project;
let flag: Tag;
let bugs: Tag;
let label: Tag;
let fix: Task;
let secret: Task;
let loose: Task;

beforeEach(async () => {
  [olga, ana, leo, eva, zoe] = await Promise.all(
    ["Olga", "Ana", "Leo", "Eva", "Zoe"].map((n) => account(n)),
  );
  shared = await projectOf(olga, "Game Dev Ops");
  hidden = await projectOf(olga, "Divorce");
  flag = await tagOf(olga, "game-dev-ops", shared.id, true);
  bugs = await tagOf(olga, "bugs", shared.id);
  label = await tagOf(olga, "private-label", null);
  fix = await rawTasks.insertTask(
    taskOf(olga, {
      title: "Fix the sprinkler",
      description: "It leaks",
      subtasks: [{ id: "s1", title: "Find it", done: false }],
      projectId: shared.id,
      tagIds: [olga.tags.personal, flag.id, label.id],
      due: "2026-12-24",
    }),
  );
  secret = await rawTasks.insertTask(
    taskOf(olga, { title: "Call the lawyer", projectId: hidden.id }),
  );
  loose = await rawTasks.insertTask(taskOf(olga, { title: "Buy milk" }));
  await letIn(olga, shared, ana, "editor");
  await letIn(olga, shared, leo, "viewer");
  await letIn(olga, shared, eva, "editor");
  const evas = (await listPeopleOf(olga.id)).find((m) => m.userId === eva.id);
  expect(await removePerson(olga.id, evas!.id)).toBe(true);
});

const linkOf = (who: Account) => linkTagOf(who, shared);
const stored = async (id = fix.id) => rawTasks.getTask(olga.id, id);

describe("reading", () => {
  it("shows the project and its tasks to the people in it, and nothing else of the owner's", async () => {
    for (const who of [ana, leo]) {
      const tasks = await access.listTasks(who.id);
      expect(tasks.map((t) => t.title)).toEqual(["Fix the sprinkler"]);
      expect(tasks[0]).toMatchObject({
        description: "It leaks",
        userId: who.id,
        projectId: shared.id,
        shared: { owner: "Olga" },
      });
      expect((await access.listProjects(who.id)).map((p) => p.title)).toEqual([
        "Game Dev Ops",
      ]);
      expect(await access.getTask(who.id, fix.id)).toMatchObject({
        title: "Fix the sprinkler",
      });
      expect(await access.getProject(who.id, shared.id)).not.toBeNull();
      for (const id of [secret.id, loose.id]) {
        expect(await access.getTask(who.id, id)).toBeNull();
        expect(await access.getTasksByIds(who.id, [id])).toEqual([]);
      }
      expect(await access.getProject(who.id, hidden.id)).toBeNull();
      const names = (await access.listTags(who.id)).map((t) => t.name);
      expect(names).toContain("game-dev-ops");
      expect(names).toContain("bugs");
      expect(names).not.toContain("private-label");
    }
  });

  it("shows nothing to somebody who was removed, or to a stranger", async () => {
    for (const who of [eva, zoe]) {
      expect(await access.listTasks(who.id)).toEqual([]);
      expect(await access.listProjects(who.id)).toEqual([]);
      expect(await access.getTask(who.id, fix.id)).toBeNull();
      expect(await access.getTasksByIds(who.id, [fix.id])).toEqual([]);
      expect(await access.getProject(who.id, shared.id)).toBeNull();
      expect(await access.listNotes(who.id)).toEqual([]);
      expect(
        await access.listTasksForPlanning(who.id, "2026-12-01", "2026-12-31"),
      ).toEqual([]);
      expect(
        (await access.listTags(who.id)).map((t) => t.name).sort(),
      ).toEqual(["personal", "work"]);
      expect(await sharedMark(who.id)).toBeNull();
    }
  });

  it("never sends another account's id, or an address to anybody but the owner", async () => {
    const seen = JSON.stringify([
      await access.listTasks(ana.id),
      await access.listProjects(ana.id),
      await access.listTags(ana.id),
    ]);
    for (const id of [olga.id, leo.id]) expect(seen).not.toContain(id);
    expect(seen).not.toContain("@example.com");

    await access.insertTask(
      taskOf(ana, { title: "From Ana", projectId: shared.id }),
    );
    const own = JSON.stringify([
      await access.listTasks(olga.id),
      await access.listProjects(olga.id),
    ]);
    expect(own).not.toContain(ana.id);
    expect(own).toContain("ana@example.com");
  });

  it("reminds the people who can work on it, not the one who only looks", async () => {
    const due = async (who: Account) =>
      (
        await access.listTasksForPlanning(who.id, "2026-12-01", "2026-12-31")
      ).map((t) => t.title);
    expect(await due(olga)).toEqual(["Fix the sprinkler"]);
    expect(await due(ana)).toEqual(["Fix the sprinkler"]);
    expect(await due(leo)).toEqual([]);
  });
});

describe("changing a task", () => {
  it("lets an editor change it, in the owner's row, once and for everybody", async () => {
    const saved = await access.updateTask(ana.id, fix.id, {
      title: "Fix both sprinklers",
      status: "doing",
    });
    expect(saved).toMatchObject({
      title: "Fix both sprinklers",
      userId: ana.id,
    });
    expect(await stored()).toMatchObject({
      title: "Fix both sprinklers",
      status: "doing",
      guestText: true,
      userId: olga.id,
      tagIds: [olga.tags.personal, flag.id, label.id],
    });
    expect(await access.getTask(leo.id, fix.id)).toMatchObject({
      title: "Fix both sprinklers",
    });
  });

  it("lets nobody else write a thing", async () => {
    const before = await stored();
    for (const who of [leo, eva, zoe]) {
      expect(
        await access.updateTask(who.id, fix.id, { title: "mine now" }),
      ).toBeNull();
      expect(
        await access.updateTasks(who.id, [
          { id: fix.id, patch: { status: "done" } },
        ]),
      ).toBe(0);
      expect(
        await access.changeSubtask(who.id, fix.id, {
          kind: "setDone",
          id: "s1",
          done: true,
        }),
      ).toBeNull();
      expect(await access.rewriteSubtasks(who.id, fix.id, () => [])).toBeNull();
      expect(await access.deleteTask(who.id, fix.id)).toBe(false);
      expect(await access.deleteTasks(who.id, [fix.id])).toBe(0);
      expect(
        await access.insertTask(
          taskOf(who, { title: "slipped in", projectId: shared.id }),
        ).then((t) => t?.userId ?? null),
      ).not.toBe(olga.id);
      // Nor take it for themselves.
      expect(
        await access.updateTask(who.id, fix.id, { projectId: null }),
      ).toBeNull();
    }
    expect(await stored()).toEqual(before);
    expect(
      (await rawTasks.listProjectTasks(olga.id, shared.id)).map(
        (t) => t.title,
      ),
    ).toEqual(["Fix the sprinkler"]);
  });

  it("reaches no other task of the owner's, whatever is asked", async () => {
    for (const id of [secret.id, loose.id]) {
      const before = await stored(id);
      expect(await access.updateTask(ana.id, id, { title: "x" })).toBeNull();
      expect(
        await access.updateTask(ana.id, id, { projectId: shared.id }),
      ).toBeNull();
      expect(await access.deleteTask(ana.id, id)).toBe(false);
      expect(await stored(id)).toEqual(before);
    }
  });

  it("holds a write made from an old read, for the owner and for a member", async () => {
    const before = (await access.getTask(ana.id, fix.id))!;
    await new Promise((done) => setTimeout(done, 2));
    await access.updateTask(olga.id, fix.id, { description: "his" });
    for (const who of [ana, olga]) {
      expect(
        await access.updateTask(who.id, fix.id, { description: "old" }, before),
      ).toBeNull();
    }
    const [now] = await access.getTasksByIds(ana.id, [fix.id]);
    expect(now.description).toBe("his");
    expect(
      await access.updateTask(ana.id, fix.id, { description: "hers" }, now),
    ).toMatchObject({ description: "hers" });
  });

  it("ticks and writes the checklist, and marks the words as a guest's", async () => {
    await access.changeSubtask(ana.id, fix.id, {
      kind: "setDone",
      id: "s1",
      done: true,
    });
    expect(await stored()).toMatchObject({ subtasks: [{ done: true }] });
    expect((await stored())?.guestText).toBeFalsy();
    const saved = await access.changeSubtask(ana.id, fix.id, {
      kind: "add",
      id: "s2",
      title: "Buy tape",
    });
    expect(saved?.subtasks.map((s) => s.title)).toEqual(["Find it", "Buy tape"]);
    expect(await stored()).toMatchObject({ guestText: true });
  });

  it("puts a card anywhere in the column, for everybody", async () => {
    const other = await rawTasks.insertTask(
      taskOf(olga, { title: "Second", projectId: shared.id }),
    );
    expect(
      await access.updateTasks(ana.id, [
        { id: other.id, patch: { order: 0 } },
        { id: fix.id, patch: { order: 1 } },
      ]),
    ).toBe(2);
    expect((await stored())?.order).toBe(1);
  });

  it("leaves the status of a task that follows a ticket to its owner", async () => {
    await rawTasks.updateTask(olga.id, fix.id, {
      ticketUrl: "https://jira.example/browse/A-1",
    });
    expect(
      await access.updateTask(ana.id, fix.id, { status: "done" }),
    ).toBeNull();
    expect(
      await access.updateTask(ana.id, fix.id, { priority: "high" }),
    ).not.toBeNull();
    expect(await stored()).toMatchObject({ status: "todo", priority: "high" });
    expect((await access.getTask(ana.id, fix.id))?.ticketUrl).toBeNull();
  });
});

describe("adding and taking away", () => {
  const add = (who: Account, title = "Order parts") =>
    access.insertTask(taskOf(who, { title, projectId: shared.id }));

  it("puts an editor's task in the owner's account, under the owner's tags", async () => {
    const link = await linkOf(ana);
    const made = await access.insertTask(
      taskOf(ana, {
        title: "Order parts",
        projectId: shared.id,
        tagIds: [link, bugs.id, ana.tags.work],
      }),
    );
    expect(made?.tagIds).toEqual([link, bugs.id, ana.tags.work]);
    expect(await rawTasks.listTasks(ana.id)).toEqual([]);
    expect(await stored(made!.id)).toMatchObject({
      userId: olga.id,
      tagIds: [flag.id, bugs.id, olga.tags.personal],
      lifeArea: "personal",
      addedBy: ana.id,
      guestText: true,
    });
    expect(await access.getTask(olga.id, made!.id)).toMatchObject({
      shared: { owner: null, by: "Ana" },
    });
  });

  it("adds nothing for somebody who only looks", async () => {
    expect(await add(leo)).toBeNull();
    expect(await rawTasks.listTasks(leo.id)).toEqual([]);
  });

  it("lets an editor delete what they added and nothing else", async () => {
    const made = (await add(ana))!;
    expect(await access.deleteTask(ana.id, fix.id)).toBe(false);
    expect(await access.deleteTasks(ana.id, [fix.id, made.id])).toBe(1);
    expect(await stored()).not.toBeNull();
    expect(await stored(made.id)).toBeNull();
  });

  it("puts a deleted task back where it was, for either of them", async () => {
    const made = (await add(ana))!;
    await access.deleteTask(ana.id, made.id);
    await access.insertTask({ ...made, _id: made.id, userId: ana.id });
    expect(await stored(made.id)).toMatchObject({ addedBy: ana.id });

    // The owner's undo keeps who had added it, though their screen never had the id.
    const seen = (await access.getTask(olga.id, made.id))!;
    await access.deleteTask(olga.id, made.id);
    await access.insertTask({ ...seen, _id: seen.id, userId: olga.id });
    expect(await stored(made.id)).toMatchObject({ addedBy: ana.id });
    expect(await access.deleteTask(ana.id, made.id)).toBe(true);
  });

  it("ignores who a guest says added it", async () => {
    const made = await access.insertTask({
      ...taskOf(ana, { title: "Not me", projectId: shared.id }),
      addedBy: olga.id,
      guestText: false,
    });
    expect(await stored(made!.id)).toMatchObject({
      addedBy: ana.id,
      guestText: true,
    });
  });

  it("gives it an id of its own when a guest brings one the app can't use", async () => {
    const made = await access.insertTask({
      ...taskOf(ana, { title: "Odd one", projectId: shared.id }),
      _id: "garbage",
    });
    expect(made!.id).toMatch(/^[0-9a-f]{24}$/);
  });
});

describe("moving a task between accounts", () => {
  it("hands somebody's own task to the owner, in one place at a time", async () => {
    const own = await rawTasks.insertTask(
      taskOf(ana, { title: "From my list", timeSpentSec: 600 }),
    );
    const link = await linkOf(ana);
    const moved = await access.updateTask(ana.id, own.id, {
      projectId: shared.id,
      tagIds: [link, ana.tags.work],
      lifeArea: "work",
    });
    expect(moved).toMatchObject({ id: own.id, projectId: shared.id });
    expect(await rawTasks.getTask(ana.id, own.id)).toBeNull();
    expect(await stored(own.id)).toMatchObject({
      title: "From my list",
      addedBy: ana.id,
      timeSpentSec: 600,
    });

    const back = await access.updateTask(ana.id, own.id, {
      projectId: null,
      tagIds: [link, ana.tags.work],
      lifeArea: "work",
    });
    expect(back).toMatchObject({ projectId: null, tagIds: [ana.tags.work] });
    expect(await stored(own.id)).toBeNull();
    expect(await rawTasks.getTask(ana.id, own.id)).toMatchObject({
      title: "From my list",
      timeSpentSec: 600,
      addedBy: null,
    });
  });

  it("keeps a private task private when the project is not theirs to add to", async () => {
    const own = await rawTasks.insertTask(taskOf(leo, { title: "Mine" }));
    expect(
      await access.updateTask(leo.id, own.id, { projectId: shared.id }),
    ).toBeNull();
    expect(await rawTasks.getTask(leo.id, own.id)).toMatchObject({
      title: "Mine",
      projectId: null,
    });
  });

  it("keeps a task that follows a ticket where it is", async () => {
    const own = await rawTasks.insertTask(
      taskOf(ana, {
        title: "Ticketed",
        ticketUrl: "https://jira.example/browse/B-2",
      }),
    );
    expect(
      await access.updateTask(ana.id, own.id, { projectId: shared.id }),
    ).toBeNull();
    expect(await rawTasks.getTask(ana.id, own.id)).not.toBeNull();
  });

  it("moves between two shared projects only what the person added", async () => {
    const zoes = await projectOf(zoe, "House");
    await tagOf(zoe, "house", zoes.id, true);
    await letIn(zoe, zoes, ana, "editor");
    const made = (await access.insertTask(
      taskOf(ana, { title: "Paint", projectId: shared.id }),
    ))!;
    const moved = await access.updateTask(ana.id, made.id, {
      projectId: zoes.id,
      tagIds: [],
    });
    expect(moved).toMatchObject({ projectId: zoes.id });
    expect(await stored(made.id)).toBeNull();
    expect(await rawTasks.getTask(zoe.id, made.id)).toMatchObject({
      title: "Paint",
      addedBy: ana.id,
    });
    expect(
      await access.updateTask(ana.id, fix.id, { projectId: zoes.id }),
    ).toBeNull();
    expect(await stored()).not.toBeNull();
  });
});

describe("links", () => {
  const open = async (role: "viewer" | "editor" = "editor") => {
    const link = await makeInvite(olga.id, shared.id, role);
    if (!link.ok) throw new Error(link.error);
    return link;
  };

  it("says what it opens, works once, and is not kept", async () => {
    const link = await open("viewer");
    expect(await lookAtInvite(link.token)).toEqual({
      expiresAt: link.invite.expiresAt,
      title: "Game Dev Ops",
      color: "oklch(0.6 0.1 20)",
      owner: "Olga",
      role: "viewer",
      tasks: 1,
    });
    const stored = await listInvites(olga.id, new Date().toISOString());
    expect(JSON.stringify(stored)).not.toContain(link.token);
    expect(await joinProject(zoe.id, link.token, "both")).toMatchObject({
      ok: true,
      tagName: "game-dev-ops",
    });
    expect(await lookAtInvite(link.token)).toBeNull();
    expect((await joinProject(eva.id, link.token, "work")).ok).toBe(false);
    expect((await access.getProject(zoe.id, shared.id))?.sharing?.role).toBe(
      "viewer",
    );
  });

  it("lets in one of two people who open it at the same moment", async () => {
    const link = await open();
    const both = await Promise.all([
      joinProject(zoe.id, link.token, "work"),
      joinProject(eva.id, link.token, "work"),
    ]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
  });

  it("puts nobody in twice, and does not spend the link on a person already in", async () => {
    const link = await open();
    expect((await joinProject(ana.id, link.token, "work")).ok).toBe(false);
    expect((await joinProject(olga.id, link.token, "work")).ok).toBe(false);
    expect(await lookAtInvite(link.token)).not.toBeNull();
    const twice = await Promise.all([
      joinProject(zoe.id, link.token, "work"),
      joinProject(zoe.id, (await open()).token, "work"),
    ]);
    expect(twice.filter((r) => r.ok)).toHaveLength(1);
    expect(await listMemberships(zoe.id)).toHaveLength(1);
    const links = (await rawTags.listTags(zoe.id)).filter((t) => t.projectId);
    expect(links).toHaveLength(1);
  });

  it("stops working when it is cancelled, or its week is over", async () => {
    const link = await open();
    expect(await cancelInvite(ana.id, link.invite.id)).toBe(false);
    expect(await cancelInvite(olga.id, link.invite.id)).toBe(true);
    expect((await joinProject(zoe.id, link.token, "work")).ok).toBe(false);

    const { createHash } = await import("node:crypto");
    const token = "A".repeat(43);
    await insertInvite({
      projectId: shared.id,
      userId: olga.id,
      role: "editor",
      tokenHash: createHash("sha256").update(token).digest("hex"),
      createdAt: "2026-01-01T00:00:00.000Z",
      expiresAt: "2026-01-08T00:00:00.000Z",
    });
    expect(await lookAtInvite(token)).toBeNull();
    expect((await joinProject(zoe.id, token, "work")).ok).toBe(false);
  });

  it("opens nothing for a text that is not one", async () => {
    for (const junk of ["", "x", "../../etc", "A".repeat(44), "A".repeat(43)]) {
      expect(await lookAtInvite(junk)).toBeNull();
    }
  });

  it("is the owner's to make, never a member's", async () => {
    for (const who of [ana, leo, eva, zoe]) {
      expect((await makeInvite(who.id, shared.id, "editor")).ok).toBe(false);
    }
  });

  it("is not for a demo, nor for a project that came from Jira", async () => {
    const demo = await account("Demo", true);
    const own = await projectOf(demo, "Trying");
    expect((await makeInvite(demo.id, own.id, "editor")).ok).toBe(false);
    const link = await open();
    expect((await joinProject(demo.id, link.token, "work")).ok).toBe(false);
    expect(await lookAtInvite(link.token)).not.toBeNull();

    await rawProjects.updateProject(olga.id, hidden.id, {
      ticketUrl: "https://jira.example/browse/C-3",
    });
    expect((await makeInvite(olga.id, hidden.id, "editor")).ok).toBe(false);
  });

  it("never takes over a tag they already had", async () => {
    const own = await tagOf(zoe, "game-dev-ops", null);
    const joined = await letIn(olga, shared, zoe, "editor");
    expect(joined.tagName).toBe("game-dev-ops2");
    const after = (await rawTags.listTags(zoe.id)).find((t) => t.id === own.id);
    expect(after?.projectId).toBeNull();
  });

  it("tells somebody's own tag for the project from its owner's", async () => {
    const marks = async (who: Account) =>
      (await access.listTags(who.id))
        .filter((t) => t.projectId === shared.id)
        .map(({ name, joined, shared }) => ({
          name,
          joined: Boolean(joined),
          shared: Boolean(shared),
        }));
    expect(await marks(ana)).toEqual([
      { name: "game-dev-ops", joined: true, shared: false },
      { name: "bugs", joined: false, shared: true },
    ]);
    // Neither files a task for somebody who only looks.
    const looking = (await access.listTags(leo.id)).filter((t) => t.viewOnly);
    expect(looking.map((t) => t.name)).toEqual(["game-dev-ops", "bugs"]);
    expect((await access.listTags(ana.id)).some((t) => t.viewOnly)).toBe(false);
    // For the owner they are tags like any other.
    expect(await marks(olga)).toEqual([
      { name: "game-dev-ops", joined: false, shared: false },
      { name: "bugs", joined: false, shared: false },
    ]);
  });
});

describe("who is in", () => {
  const rowOf = async (who: Account) =>
    (await listPeopleOf(olga.id)).find((m) => m.userId === who.id)!;

  it("is for the owner to change, and counts from the next click", async () => {
    const leos = await rowOf(leo);
    for (const who of [ana, leo, zoe]) {
      expect(await setPersonRole(who.id, leos.id, "editor")).toBe(false);
    }
    expect(await removePerson(ana.id, leos.id)).toBe(false);
    expect(await setPersonRole(olga.id, leos.id, "editor")).toBe(true);
    expect(
      await access.updateTask(leo.id, fix.id, { priority: "high" }),
    ).not.toBeNull();
    expect(await removePerson(olga.id, leos.id)).toBe(true);
    expect(
      await access.updateTask(leo.id, fix.id, { priority: "low" }),
    ).toBeNull();
    expect(await access.listProjects(leo.id)).toEqual([]);
  });

  it("lets anybody leave, and keeps what they added", async () => {
    const made = (await access.insertTask(
      taskOf(ana, { title: "Stays", projectId: shared.id }),
    ))!;
    const link = await linkOf(ana);
    expect(await leaveProject(ana.id, shared.id)).toBe(true);
    expect(await access.listTasks(ana.id)).toEqual([]);
    expect((await rawTags.listTags(ana.id)).some((t) => t.id === link)).toBe(
      false,
    );
    expect(await stored(made.id)).toMatchObject({ title: "Stays" });
    expect((await access.getTask(olga.id, made.id))?.shared).toBeUndefined();
  });

  it("leaves the tag behind as an ordinary one when their own notes wear it", async () => {
    const link = await linkOf(ana);
    await rawNotes.insertNote({
      userId: ana.id,
      title: "Mine",
      body: "",
      tagIds: [link, ana.tags.work],
      pinned: false,
      lifeArea: "work",
      createdAt: "2026-12-20",
      updatedAt: "2026-12-20",
    });
    await leaveProject(ana.id, shared.id);
    expect(
      (await rawTags.listTags(ana.id)).find((t) => t.id === link),
    ).toMatchObject({ projectId: null, isProjectPrimary: false });
  });

  it("keeps the project on the side of life each person picked", async () => {
    await setJoinedSide(ana.id, shared.id, "both");
    expect(await access.getProject(ana.id, shared.id)).toMatchObject({
      lifeArea: "both",
      tagIds: expect.arrayContaining([ana.tags.personal, ana.tags.work]),
    });
    expect((await access.getProject(leo.id, shared.id))?.lifeArea).toBe("work");
    expect((await rawProjects.getProject(olga.id, shared.id))?.lifeArea).toBe(
      "personal",
    );
  });
});

describe("the end of it", () => {
  it("is over for everybody when the project is deleted, tasks kept or not", async () => {
    await makeInvite(olga.id, shared.id, "editor");
    await rawProjects.deleteProject(olga.id, shared.id, {
      deleteTasks: false,
    });
    for (const who of [ana, leo]) {
      expect(await access.listTasks(who.id)).toEqual([]);
      expect(await access.listProjects(who.id)).toEqual([]);
      expect(await access.getTask(who.id, fix.id)).toBeNull();
      expect(await listMemberships(who.id)).toEqual([]);
      expect(
        (await rawTags.listTags(who.id)).filter((t) => t.projectId),
      ).toEqual([]);
    }
    expect(await stored()).toMatchObject({ projectId: null });
    expect(await listInvites(olga.id, "2026-01-01")).toEqual([]);
  });

  it("cannot be brought about by a member asking to delete the project", async () => {
    expect(
      await rawProjects.deleteProject(ana.id, shared.id, { deleteTasks: true }),
    ).toBe(false);
    expect(await access.listTasks(leo.id)).toHaveLength(1);
    expect(await stored()).not.toBeNull();
  });

  it("comes when the owner closes their account, and leaves a member's own things alone", async () => {
    const own = await rawTasks.insertTask(taskOf(ana, { title: "Ana's own" }));
    await deleteAllUserData(olga.id);
    expect(await listMemberships(ana.id)).toEqual([]);
    expect((await access.listTasks(ana.id)).map((t) => t.id)).toEqual([own.id]);
  });

  it("takes only their place when a member closes their account", async () => {
    await deleteAllUserData(ana.id);
    expect((await listPeopleOf(olga.id)).map((m) => m.userId)).toEqual([
      leo.id,
    ]);
    expect(await stored()).not.toBeNull();
  });
});

describe("notes", () => {
  const note = (who: Account, title: string, tagIds: string[], hide = false) =>
    access.insertNote({
      userId: who.id,
      title,
      body: `${title}, in full`,
      tagIds,
      pinned: false,
      hidden: hide,
      lifeArea: "personal",
      createdAt: "2026-12-20",
      updatedAt: "2026-12-20",
    });
  const titles = async (who: Account) =>
    (await access.listNotes(who.id)).map((n) => n.title).sort();

  it("stay with whoever wrote them until that person turns their own switch on", async () => {
    await note(olga, "Plan", [flag.id]);
    await note(olga, "Diary", [olga.tags.personal]);
    await note(olga, "Hidden", [flag.id], true);
    await note(ana, "Ana on it", [await linkOf(ana)]);
    expect(await titles(ana)).toEqual(["Ana on it"]);
    expect(await titles(leo)).toEqual([]);

    await setNotesShared(olga.id, shared.id, true);
    expect(await titles(ana)).toEqual(["Ana on it", "Plan"]);
    expect(await titles(leo)).toEqual(["Plan"]);
    expect(await titles(olga)).toEqual(["Diary", "Hidden", "Plan"]);

    await setNotesShared(ana.id, shared.id, true);
    expect(await titles(olga)).toEqual([
      "Ana on it",
      "Diary",
      "Hidden",
      "Plan",
    ]);
    expect(await titles(leo)).toEqual(["Ana on it", "Plan"]);

    await setNotesShared(olga.id, shared.id, false);
    expect(await titles(leo)).toEqual(["Ana on it"]);
  });

  it("are read by the others and changed only by their writer", async () => {
    const plan = await note(olga, "Plan", [flag.id]);
    await setNotesShared(olga.id, shared.id, true);
    const seen = (await access.listNotes(ana.id)).find((n) => n.id === plan.id);
    expect(seen).toMatchObject({
      body: "Plan, in full",
      userId: ana.id,
      tagIds: [await linkOf(ana), ana.tags.work],
      shared: { by: "Olga", project: "Game Dev Ops" },
    });
    expect(await access.updateNote(ana.id, plan.id, { body: "x" })).toBeNull();
    expect(await access.deleteNote(ana.id, plan.id)).toBe(false);
    expect((await rawNotes.getNote(olga.id, plan.id))?.body).toBe(
      "Plan, in full",
    );
    // Their own list says which of their notes others read.
    const own = (await access.listNotes(olga.id)).find(
      (n) => n.id === plan.id,
    );
    expect(own?.shared).toEqual({ by: null, project: "Game Dev Ops" });
  });

  it("are gone for somebody who is out", async () => {
    await note(olga, "Plan", [flag.id]);
    await setNotesShared(olga.id, shared.id, true);
    await leaveProject(leo.id, shared.id);
    expect(await titles(leo)).toEqual([]);
    expect(await titles(eva)).toEqual([]);
  });
});

describe("the mark the page watches", () => {
  const changes = async (who: Account, what: () => Promise<unknown>) => {
    const before = await sharedMark(who.id);
    // Stamps are to the millisecond, and a store in memory is faster than that.
    const start = Date.now();
    while (Date.now() === start);
    await what();
    return (await sharedMark(who.id)) !== before;
  };

  it("stays the same while nothing happens, or something private does", async () => {
    expect(await changes(ana, async () => {})).toBe(false);
    expect(
      await changes(ana, () =>
        rawTasks.updateTask(olga.id, secret.id, { title: "Other" }),
      ),
    ).toBe(false);
  });

  it("changes for everybody in it when anything shared does", async () => {
    const cases: [string, () => Promise<unknown>][] = [
      [
        "an edit",
        () => access.updateTask(olga.id, fix.id, { title: "Other" }),
      ],
      [
        "a new task",
        () =>
          access.insertTask(taskOf(ana, { title: "New", projectId: shared.id })),
      ],
      [
        "the project renamed",
        () =>
          rawProjects.updateProject(olga.id, shared.id, { title: "Ops" }),
      ],
      [
        "a tag renamed",
        () => rawTags.updateTag(olga.id, bugs.id, { name: "defects" }),
      ],
      [
        "somebody new",
        () => letIn(olga, shared, zoe, "viewer"),
      ],
      [
        "notes switched on",
        () => setNotesShared(olga.id, shared.id, true),
      ],
      [
        "a shared note",
        () =>
          access.insertNote({
            userId: olga.id,
            title: "Plan",
            body: "",
            tagIds: [flag.id],
            pinned: false,
            lifeArea: "personal",
            createdAt: "2026-12-20",
            updatedAt: "2026-12-20",
          }),
      ],
      [
        "a task deleted",
        () => access.deleteTask(olga.id, fix.id),
      ],
    ];
    for (const [name, what] of cases) {
      let forLeo = false;
      const forAna = await changes(ana, async () => {
        forLeo = await changes(leo, what);
      });
      expect(forAna, `${name}, for Ana`).toBe(true);
      expect(forLeo, `${name}, for Leo`).toBe(true);
    }
  });

  it("tells the owner when a link is used, and somebody that they are out", async () => {
    const link = await makeInvite(olga.id, shared.id, "editor");
    if (!link.ok) throw new Error(link.error);
    expect(
      await changes(olga, () => joinProject(zoe.id, link.token, "work")),
    ).toBe(true);
    const anas = (await listPeopleOf(olga.id)).find(
      (m) => m.userId === ana.id,
    )!;
    expect(await changes(ana, () => removePerson(olga.id, anas.id))).toBe(
      true,
    );
    expect(await sharedMark(ana.id)).toBeNull();
  });
});

describe("the owner's own view", () => {
  it("is what it was, with who is in it added", async () => {
    const [seen] = (await access.listProjects(olga.id)).filter(
      (p) => p.id === shared.id,
    );
    expect(seen.sharing?.people.map((p) => [p.name, p.email, p.role])).toEqual([
      ["Olga", "olga@example.com", "owner"],
      ["Ana", "ana@example.com", "editor"],
      ["Leo", "leo@example.com", "viewer"],
    ]);
    const quiet = await access.getProject(olga.id, hidden.id);
    expect(quiet?.sharing).toBeUndefined();
    expect(quiet).toEqual(await rawProjects.getProject(olga.id, hidden.id));
    expect((await access.listTasks(olga.id)).map((t) => t.id).sort()).toEqual(
      [fix.id, secret.id, loose.id].sort(),
    );
  });

  it("still links the project to a goal nobody else sees", async () => {
    const goal = await insertGoal({
      userId: olga.id,
      title: "Launch",
      category: "personal",
      metricLabel: "",
      progress: 0,
      targetDate: null,
      trackTagIds: [],
      tagIds: [olga.tags.personal],
      lifeArea: "personal",
      order: 0,
      createdAt: "2026-12-01",
    });
    await rawProjects.updateProject(olga.id, shared.id, { goalId: goal.id });
    expect((await access.getProject(olga.id, shared.id))?.goalId).toBe(
      goal.id,
    );
    expect((await access.getProject(ana.id, shared.id))?.goalId).toBeNull();
  });
});
