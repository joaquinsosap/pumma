// What the screens call, in a project with other people in it, as its owner,
// an editor, a viewer and somebody who is not in it. The rules themselves are
// held in sharing-access.test.ts; this holds that every action goes through
// them, and says the reason it was refused.
import { beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ userId: "" }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(),
}));
vi.mock("@/lib/auth/session", () => ({
  requireUserId: async () => session.userId,
  getSessionUserId: async () => session.userId,
}));

import {
  applyChangesetAction,
  previewChangesetAction,
  undoChangesetAction,
} from "@/lib/actions/changeset";
import {
  convertNoteToTask,
  deleteNoteAction,
  setNoteHidden,
  toggleNotePin,
  updateNoteAction,
} from "@/lib/actions/notes";
import {
  attachTagToProjectAction,
  deleteProjectAction,
  detachTagFromProjectAction,
  reorderProjectsAction,
  updateProjectDetail,
} from "@/lib/actions/projects";
import {
  cancelInviteAction,
  joinProjectAction,
  leaveProjectAction,
  makeInviteAction,
  removePersonAction,
  setJoinedSideAction,
  setPersonRoleAction,
  shareNotesAction,
} from "@/lib/actions/sharing";
import {
  bulkToggleEntityTag,
  cleanUnusedTagsAction,
  deleteTagAction,
  renameProjectTagAction,
  toggleEntityTag,
  updateTagAction,
} from "@/lib/actions/tags";
import {
  addTask,
  bulkDeleteTasks,
  bulkUpdateTasks,
  changeTaskSubtask,
  createFromOmni,
  deleteTaskAction,
  moveTaskOnBoard,
  moveTaskStatus,
  renameTask,
  saveTaskWords,
  setTaskProject,
  toggleTask,
  undoCreate,
  undoDeleteTask,
  undoDeleteTasks,
  updateTaskDetail,
} from "@/lib/actions/tasks";
import type { ChangeOp } from "@/lib/ai/changeset-schema";
import { insertGoal, listGoals } from "@/lib/db/goals";
import * as rawNotes from "@/lib/db/notes";
import * as rawProjects from "@/lib/db/projects";
import * as rawTags from "@/lib/db/tags";
import { listProjectPeople } from "@/lib/db/sharing";
import * as rawTasks from "@/lib/db/tasks";
import type { Note, Project, Tag, Task } from "@/lib/schemas";
import * as access from "@/lib/sharing/access";
import { setNotesShared } from "@/lib/sharing/people-server";
import { GONE, VIEW_ONLY } from "@/lib/sharing/rules";
import type { ActionResult } from "@/lib/types";
import { getStore, newId } from "@/lib/store/memory";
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
let zoe: Account;
let shared: Project;
let flag: Tag;
let fix: Task;
let paint: Task;

beforeEach(async () => {
  [olga, ana, leo, zoe] = await Promise.all(
    ["Olga", "Ana", "Leo", "Zoe"].map((n) => account(n)),
  );
  shared = await projectOf(olga, "Game Dev Ops");
  flag = await tagOf(olga, "game-dev-ops", shared.id, true);
  await tagOf(olga, "bugs", shared.id);
  const inShared = { projectId: shared.id, tagIds: [olga.tags.personal, flag.id] };
  fix = await rawTasks.insertTask(
    taskOf(olga, {
      title: "Fix the sprinkler",
      subtasks: [{ id: "s1", title: "Find it", done: false }],
      order: 1,
      ...inShared,
    }),
  );
  paint = await rawTasks.insertTask(
    taskOf(olga, { title: "Paint the gate", order: 2, ...inShared }),
  );
  await letIn(olga, shared, ana, "editor");
  await letIn(olga, shared, leo, "viewer");
});

/** Runs a click as this person. */
function as<T>(who: Account, click: () => Promise<T>): Promise<T> {
  session.userId = who.id;
  return click();
}

/** The line a refused click shows. */
const said = <T>(res: ActionResult<T>) => (res.ok ? null : res.error);

/** What a click that worked handed back. */
function got<T>(res: ActionResult<T>): T {
  if (!res.ok) throw new Error(res.error);
  return res.data as T;
}

const stored = (id: string) => rawTasks.getTask(olga.id, id);
const inProject = async () =>
  (await rawTasks.listProjectTasks(olga.id, shared.id))
    .map((t) => t.title)
    .sort();

/** Everything stored, to see that a refusal left it alone. */
const everything = () => {
  const { tasks, notes, projects, projectMembers, projectInvites, tags, goals } =
    getStore();
  return JSON.stringify({
    tasks,
    notes,
    projects,
    projectMembers,
    projectInvites,
    tags,
    goals,
  });
};

describe("the capture bar", () => {
  const capture = (text: string, projectId?: string) =>
    createFromOmni({ text, type: "task", projectId });

  it("files into the shared project by its tag, and says who will see it", async () => {
    const res = await as(ana, () => capture("Oil the hinges #game-dev-ops #bugs"));
    expect(got(res)).toMatchObject({
      label: "Task added, Olga and Leo will see it",
    });
    expect(await inProject()).toContain("Oil the hinges");
    // The owner reads it under their own tags, and nothing of it is in Ana's account.
    const made = (await stored(got(res).id))!;
    const names = (await rawTags.listTags(olga.id))
      .filter((t) => made.tagIds.includes(t.id))
      .map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["game-dev-ops", "bugs"]));
    expect(await rawTasks.listTasks(ana.id)).toEqual([]);

    if (!res.ok || !res.undo) throw new Error("no undo");
    const undo = res.undo;
    got(await as(ana, () => undoCreate("task", String(undo.snapshot))));
    expect(await inProject()).toEqual(["Fix the sprinkler", "Paint the gate"]);
  });

  it("says so when somebody's own tags don't go along", async () => {
    const res = await as(ana, () => capture("Oil the hinges #urgent", shared.id));
    expect(got(res).label).toBe(
      "Task added, Olga and Leo will see it without your own tags",
    );
    const mine = await as(olga, () => capture("Sweep #urgent", shared.id));
    expect(got(mine).label).toBe("Task added, Ana and Leo will see it");
  });

  it("says nothing about other people when nobody else sees it", async () => {
    expect(got(await as(ana, () => capture("Buy milk"))).label).toBe("Task added");
  });

  it("makes nothing where somebody can only look, not even the tag they typed", async () => {
    await as(leo, () => access.ensureTags(leo.id, ["home"]));
    const before = everything();
    for (const text of ["Hello #game-dev-ops", "Hello #bugs #brand-new"]) {
      expect(said(await as(leo, () => capture(text)))).toBe(
        "You can view Game Dev Ops, not add to it.",
      );
    }
    expect(said(await as(leo, () => capture("Hello", shared.id)))).toMatch(/view/);
    expect(
      said(await as(leo, () => addTask({ text: "Hello", projectId: shared.id }))),
    ).toMatch(/view/);
    expect(everything()).toBe(before);
  });

  it("makes neither of two tasks when one of them can't go in", async () => {
    const own = await projectOf(leo, "House");
    await tagOf(leo, "house", own.id, true);
    const before = everything();
    const res = await as(leo, () => capture("Clean #house #game-dev-ops"));
    expect(said(res)).toMatch(/not add to it/);
    expect(everything()).toBe(before);
  });

  it("keeps a note in its writer's account whichever of the project's tags it names", async () => {
    const res = await as(ana, () =>
      createFromOmni({ text: "Hinges squeak #bugs", type: "note" }),
    );
    const note = (await rawNotes.getNote(ana.id, got(res).id))!;
    expect(note.tagIds).toContain(await linkTagOf(ana, shared));
    expect(await rawNotes.listNotes(olga.id)).toEqual([]);
  });

  it("says who will read a note, once its writer shares notes there", async () => {
    const write = async () =>
      got(
        await as(olga, () =>
          createFromOmni({ text: "Opening day #game-dev-ops", type: "note" }),
        ),
      ).label;
    expect(await write()).toBe("Note saved");
    got(await as(olga, () => shareNotesAction({ projectId: shared.id, on: true })));
    expect(await write()).toBe("Note saved, Ana and Leo will see it");
  });
});

describe("working on a shared task", () => {
  /** Every click that changes a task without moving or deleting it. */
  const clicks: [string, (id: string) => Promise<ActionResult<unknown>>][] = [
    ["ticking", (id) => toggleTask(id, true)],
    ["moving its status", (id) => moveTaskStatus(id, "doing")],
    ["renaming", (id) => renameTask(id, "Renamed")],
    ["writing in it", (id) => updateTaskDetail({ id, description: "It leaks" })],
    ["dating it", (id) => updateTaskDetail({ id, due: "2026-12-30" })],
    ["ticking a step", (id) => changeTaskSubtask({ id, change: { kind: "setDone", id: "s1", done: true } })],
    ["adding a step", (id) => changeTaskSubtask({ id, change: { kind: "add", id: "s2", title: "Next" } })],
    ["dragging it", (id) => moveTaskOnBoard({ id, status: "doing", columnIds: [id] })],
  ];

  it.each(clicks)("%s works for an editor and is refused to the others", async (_, click) => {
    const before = everything();
    expect(said(await as(leo, () => click(fix.id)))).toBe(VIEW_ONLY);
    expect(said(await as(zoe, () => click(fix.id)))).toBe("Not found");
    expect(everything()).toBe(before);

    got(await as(ana, () => click(fix.id)));
    expect(await stored(fix.id)).not.toEqual(fix);
    expect(await rawTasks.listTasks(ana.id)).toEqual([]);
  });

  it("moves the owner's goal when somebody else finishes a task", async () => {
    const goal = await insertGoal({
      userId: olga.id,
      title: "Ship",
      category: "personal",
      metricLabel: "",
      progress: 0,
      targetDate: null,
      trackTagIds: [],
      tagIds: [],
      lifeArea: "personal",
      order: 0,
      createdAt: "2026-12-01",
    });
    await rawProjects.updateProject(olga.id, shared.id, { goalId: goal.id });
    got(await as(ana, () => toggleTask(fix.id, true)));
    expect((await listGoals(olga.id))[0].progress).toBe(50);
  });

  it("drags a card between the cards of two owners' boards without touching a private one", async () => {
    const own = await rawTasks.insertTask(taskOf(ana, { title: "Mine", order: 7 }));
    const secret = await rawTasks.insertTask(
      taskOf(olga, { title: "Call the lawyer", order: 9 }),
    );
    const res = await as(ana, () =>
      moveTaskOnBoard({
        id: paint.id,
        status: "todo",
        columnIds: [paint.id, own.id, fix.id, secret.id],
      }),
    );
    got(res);
    expect((await stored(paint.id))!.order).toBe(0);
    expect((await rawTasks.getTask(ana.id, own.id))!.order).toBe(1);
    expect((await stored(fix.id))!.order).toBe(2);
    expect((await stored(secret.id))!.order).toBe(9);
  });

  it("leaves a task that follows a ticket to its owner", async () => {
    await rawTasks.updateTask(olga.id, fix.id, {
      ticketUrl: "https://jira.example.com/browse/A-1",
    });
    for (const click of [
      () => toggleTask(fix.id, true),
      () => moveTaskStatus(fix.id, "done"),
      () => moveTaskOnBoard({ id: fix.id, status: "done", columnIds: [fix.id] }),
    ]) {
      expect(said(await as(ana, click))).toBe(
        "This task follows a ticket of Olga, so only they can move it.",
      );
    }
    expect(
      said(await as(ana, () => updateTaskDetail({ id: fix.id, ticketUrl: null }))),
    ).toBe("Only Olga can link this task to a ticket.");
    // Its words are still anybody's to fix.
    got(await as(ana, () => renameTask(fix.id, "Fix both sprinklers")));
    expect(await stored(fix.id)).toMatchObject({
      status: "todo",
      title: "Fix both sprinklers",
      ticketUrl: "https://jira.example.com/browse/A-1",
    });
  });
});

describe("two people writing in one box", () => {
  const writes = (who: Account, value: string, over: string[]) =>
    as(who, () =>
      saveTaskWords({ id: fix.id, field: "description", value, over }),
    );
  const text = async () => (await stored(fix.id))!.description;

  it("saves like any edit while nobody else writes", async () => {
    expect(got(await writes(olga, "Valve", [""]))).toEqual({
      merged: false,
    });
    expect(got(await writes(olga, "Valve two", ["", "Valve"]))).toEqual({
      merged: false,
    });
    expect(await text()).toBe("Valve two");
  });

  it("keeps both when the second one had not seen the first", async () => {
    got(await writes(olga, "Look at the valve\nThen the hose", [""]));
    // Ana's page still shows the empty box the moment she starts typing.
    expect(got(await writes(ana, "I have a spare part", [""]))).toEqual({
      merged: true,
    });
    expect(await text()).toBe(
      "Look at the valve\nThen the hose\nI have a spare part",
    );
    // She goes on from her own line, his are still there.
    const mine = "I have a spare part, blue";
    got(await writes(ana, mine, ["I have a spare part"]));
    expect(await text()).toBe(
      "Look at the valve\nThen the hose\nI have a spare part, blue",
    );
  });

  it("loses nothing when they save at the same moment", async () => {
    const over = ["Start"];
    got(await writes(olga, "Start", [""]));
    const both = await Promise.all([
      writes(olga, "Start\nhis line", over),
      writes(ana, "Start\nher line", over),
    ]);
    expect(both.filter((res) => res.ok && res.data?.merged)).toHaveLength(1);
    const lines = (await text()).split("\n");
    expect(lines[0]).toBe("Start");
    expect(lines.slice(1).sort()).toEqual(["her line", "his line"]);
  });

  it("tells the second one a title was changed, and leaves it", async () => {
    const rename = (who: Account, value: string) =>
      as(who, () =>
        saveTaskWords({
          id: fix.id,
          field: "title",
          value,
          over: ["Fix the sprinkler"],
        }),
      );
    got(await rename(ana, "Fix the valve"));
    expect(said(await rename(olga, "Fix the hose"))).toBe(
      'This was renamed to "Fix the valve" while you were typing. Yours is not saved.',
    );
    expect((await stored(fix.id))!.title).toBe("Fix the valve");
    // The same name twice is no disagreement.
    expect((await rename(olga, "Fix the valve")).ok).toBe(true);
  });

  it("is for the people who can change the task", async () => {
    const before = everything();
    expect(said(await writes(leo, "Hello", [""]))).toBe(VIEW_ONLY);
    expect(said(await writes(zoe, "Hello", [""]))).toBe(GONE);
    expect(everything()).toBe(before);
  });

  it("keeps the first text when both together are too long", async () => {
    const long = "a ".repeat(15_000).trim();
    got(await writes(olga, long, [""]));
    const res = await writes(ana, "b ".repeat(15_000).trim(), [""]);
    expect(said(res)).toContain("too long");
    expect(await text()).toBe(long);
  });
});

describe("deleting", () => {
  it("takes away only what the person added, and brings it back", async () => {
    expect(said(await as(ana, () => deleteTaskAction(fix.id)))).toBe(
      "Only Olga can delete a task you did not add.",
    );
    expect(said(await as(leo, () => deleteTaskAction(fix.id)))).toBe(VIEW_ONLY);
    expect(said(await as(zoe, () => deleteTaskAction(fix.id)))).toBe("Not found");

    const made = got(
      await as(ana, () => addTask({ text: "Oil the hinges", projectId: shared.id })),
    );
    const res = await as(ana, () => deleteTaskAction(made.id));
    if (!res.ok || !res.undo) throw new Error("no undo");
    expect(await stored(made.id)).toBeNull();
    const snapshot = JSON.stringify(res.undo.snapshot);
    got(await as(ana, () => undoDeleteTask(snapshot)));
    expect(await stored(made.id)).toMatchObject({
      title: "Oil the hinges",
      projectId: shared.id,
      addedBy: ana.id,
    });
  });

  it("deletes what it may of a selection, and says what it left and why", async () => {
    const own = await rawTasks.insertTask(taskOf(ana, { title: "Mine" }));
    const res = await as(ana, () => bulkDeleteTasks({ ids: [own.id, fix.id, paint.id] }));
    expect(got(res)).toEqual({
      deleted: 1,
      refused: 2,
      why: "Only Olga can delete a task you did not add.",
    });
    expect(await inProject()).toEqual(["Fix the sprinkler", "Paint the gate"]);
    if (!res.ok) return;
    got(await as(ana, () => undoDeleteTasks(JSON.stringify(res.undo!.snapshot))));
    expect((await rawTasks.listTasks(ana.id)).map((t) => t.title)).toEqual(["Mine"]);

    const none = await as(ana, () => bulkDeleteTasks({ ids: [fix.id] }));
    expect(said(none)).toMatch(/Only Olga/);
  });

  it("puts nothing into a project by way of a made-up undo", async () => {
    const fake = JSON.stringify({ ...fix, id: newId(), title: "Planted" });
    for (const who of [leo, zoe]) await as(who, () => undoDeleteTask(fake));
    expect(await inProject()).toEqual(["Fix the sprinkler", "Paint the gate"]);
    // Nor over a task that is there: the store holds each id once.
    const over = JSON.stringify({ ...fix, title: "Planted" });
    await expect(as(ana, () => undoDeleteTask(over))).rejects.toThrow(/duplicate/);
    expect((await stored(fix.id))!.title).toBe("Fix the sprinkler");
  });
});

describe("editing a selection", () => {
  it("changes what it may, and says what it left and why", async () => {
    const own = await rawTasks.insertTask(taskOf(leo, { title: "Mine" }));
    const res = await as(leo, () =>
      bulkUpdateTasks({ ids: [own.id, fix.id], priority: "high" }),
    );
    expect(got(res)).toMatchObject({ updated: 1, refused: 1, why: VIEW_ONLY });
    expect((await stored(fix.id))!.priority).toBe("med");
  });

  it("says who can see the tasks it moved in", async () => {
    const own = await Promise.all(
      ["One", "Two"].map((title) => rawTasks.insertTask(taskOf(ana, { title }))),
    );
    const res = await as(ana, () =>
      bulkUpdateTasks({ ids: own.map((t) => t.id), projectId: shared.id }),
    );
    expect(got(res)).toMatchObject({
      updated: 2,
      refused: 0,
      said: "Olga and Leo can see them now.",
    });
    expect(await rawTasks.listTasks(ana.id)).toEqual([]);
    expect(await inProject()).toEqual(["Fix the sprinkler", "One", "Paint the gate", "Two"]);
  });

  it("takes nobody else's tasks out", async () => {
    const res = await as(ana, () =>
      bulkUpdateTasks({ ids: [fix.id, paint.id], projectId: null }),
    );
    expect(got(res)).toMatchObject({ updated: 0, refused: 2 });
    expect(await inProject()).toEqual(["Fix the sprinkler", "Paint the gate"]);
  });
});

describe("moving a task to another project", () => {
  it("says who can see it from then on", async () => {
    const label = await tagOf(ana, "urgent", null);
    const own = await rawTasks.insertTask(
      taskOf(ana, { title: "Mine", tagIds: [ana.tags.personal, label.id] }),
    );
    const res = await as(ana, () => setTaskProject({ id: own.id, projectId: shared.id }));
    expect(got(res).said).toBe(
      "Olga and Leo can see it now. Your own tags came off it.",
    );
    expect(await rawTasks.getTask(ana.id, own.id)).toBeNull();
    expect(await stored(own.id)).toMatchObject({ title: "Mine", addedBy: ana.id });

    // Back out again: it is hers, and private again.
    const back = await as(ana, () => setTaskProject({ id: own.id, projectId: null }));
    expect(got(back).said).toBeUndefined();
    expect(await stored(own.id)).toBeNull();
    expect(await rawTasks.getTask(ana.id, own.id)).toMatchObject({ title: "Mine" });
  });

  it("says why it can't", async () => {
    const own = await rawTasks.insertTask(taskOf(leo, { title: "Mine" }));
    const move = (who: Account, id: string, projectId: string | null) =>
      as(who, () => setTaskProject({ id, projectId })).then(said);
    expect(await move(leo, own.id, shared.id)).toBe(
      "You can view Game Dev Ops, not add to it.",
    );
    expect(await move(ana, fix.id, null)).toBe(
      "Only Olga can take out a task you did not add.",
    );
    expect(await move(zoe, fix.id, null)).toBe("Not found");
    expect(await rawTasks.getTask(leo.id, own.id)).not.toBeNull();
  });
});

describe("tags", () => {
  it("moves a task in by the project's tag, and says who can see it", async () => {
    const own = await rawTasks.insertTask(taskOf(ana, { title: "Mine" }));
    const link = await linkTagOf(ana, shared);
    const res = await as(ana, () => toggleEntityTag("task", own.id, link, true));
    expect(got(res)).toEqual({
      applied: true,
      said: "Olga and Leo can see it now.",
    });
    expect(await stored(own.id)).toMatchObject({ title: "Mine" });
  });

  it("says it once for a whole selection", async () => {
    const own = await Promise.all(
      ["One", "Two"].map((title) => rawTasks.insertTask(taskOf(ana, { title }))),
    );
    const res = await as(ana, async () =>
      bulkToggleEntityTag({
        entity: "task",
        ids: own.map((t) => t.id),
        tagId: await linkTagOf(ana, shared),
        apply: true,
      }),
    );
    expect(got(res)).toMatchObject({
      changed: 2,
      failed: 0,
      said: "Olga and Leo can see them now.",
    });
  });

  it("keeps somebody's own tags off a shared task", async () => {
    const label = await tagOf(ana, "urgent", null);
    const before = everything();
    const put = (id: string) => as(ana, () => toggleEntityTag("task", fix.id, id));
    expect(said(await put(label.id))).toMatch(/Your own tags stay off/);
    expect(said(await put(ana.tags.work))).toMatch(/shows up/);
    // Nor the owner's flagship by its real id: that is not one of hers.
    expect(said(await put(flag.id))).toBe("Tag no longer exists");
    expect(everything()).toBe(before);
  });

  it("keeps the project's tags in its owner's hands", async () => {
    const bugs = (await access.listTags(ana.id)).find((t) => t.name === "bugs")!;
    const before = everything();
    expect(
      said(await as(ana, () => updateTagAction({ id: bugs.id, name: "defects" }))),
    ).toBe("Only the project's owner can change that tag");
    expect(said(await as(ana, () => deleteTagAction(bugs.id)))).toBe("Not found");
    expect(
      said(await as(ana, () => detachTagFromProjectAction(bugs.id))),
    ).not.toBeNull();
    const own = await tagOf(ana, "urgent", null);
    expect(
      said(await as(ana, () => attachTagToProjectAction({ projectId: shared.id, tagId: own.id }))),
    ).not.toBeNull();
    await rawTags.deleteTag(ana.id, own.id);
    expect(everything()).toBe(before);
  });

  it("lets somebody rename their own tag for it, but not onto one that holds private tasks", async () => {
    const link = await linkTagOf(ana, shared);
    const label = await tagOf(ana, "garden", null);
    await rawTasks.insertTask(
      taskOf(ana, { title: "Private", tagIds: [ana.tags.personal, label.id] }),
    );
    const rename = (name: string, confirmMerge?: boolean) =>
      as(ana, () => renameProjectTagAction({ id: link, name, confirmMerge }));
    expect(said(await rename("garden"))).toBe('You already use "garden" for something else');
    expect(said(await rename("garden", true))).toBe('You already use "garden" for something else');
    expect(await inProject()).not.toContain("Private");

    expect(got(await rename("gdo"))).toEqual({ status: "renamed", filed: 0 });
    expect(got(await as(ana, () => createFromOmni({ text: "Hi #gdo", type: "task" }))).label)
      .toMatch(/Olga and Leo/);
  });

  it("never sweeps away the tag of a joined project", async () => {
    const link = await linkTagOf(ana, shared);
    expect(said(await as(ana, () => deleteTagAction(link)))).toMatch(/shared project/);
    await as(ana, () => cleanUnusedTagsAction());
    expect((await rawTags.listTags(ana.id)).map((t) => t.id)).toContain(link);
  });

  it("asks the owner before a tag brings tasks in front of the others", async () => {
    const label = await tagOf(olga, "garden", null);
    const secret = await rawTasks.insertTask(
      taskOf(olga, { title: "Private", tagIds: [olga.tags.personal, label.id] }),
    );
    const attach = (confirmShare?: boolean) =>
      as(olga, () =>
        attachTagToProjectAction({ projectId: shared.id, tagId: label.id, confirmShare }),
      );
    expect(got(await attach())).toEqual({
      status: "needs-confirm",
      tagName: "garden",
      filed: 1,
      seenBy: "Ana and Leo",
    });
    expect(await access.getTask(ana.id, secret.id)).toBeNull();
    expect(got(await attach(true))).toEqual({ status: "attached", filed: 1 });
    expect(await access.getTask(ana.id, secret.id)).not.toBeNull();
  });

  it("asks the owner before a rename shows tasks and notes to the others", async () => {
    const label = await tagOf(olga, "garden", null);
    const wearing = { tagIds: [olga.tags.personal, label.id] };
    await rawTasks.insertTask(taskOf(olga, { title: "Private", ...wearing }));
    await rawNotes.insertNote(noteBy(olga, "Seeds", wearing.tagIds));
    await rawNotes.insertNote({
      ...noteBy(olga, "Hidden", wearing.tagIds),
      hidden: true,
    });
    const rename = (confirmMerge?: boolean) =>
      as(olga, () => renameProjectTagAction({ id: flag.id, name: "garden", confirmMerge }));
    expect(got(await rename())).toMatchObject({
      status: "needs-confirm",
      willFile: 1,
      willShow: 0,
      seenBy: "Ana and Leo",
    });
    await setNotesShared(olga.id, shared.id, true);
    expect(got(await rename())).toMatchObject({ willShow: 1 });
    expect((await access.listNotes(ana.id)).map((n) => n.title)).toEqual([]);

    expect(got(await rename(true))).toEqual({ status: "renamed", filed: 1 });
    expect((await access.listNotes(ana.id)).map((n) => n.title)).toEqual(["Seeds"]);
  });
});

const noteBy = (who: Account, title: string, tagIds: string[]) => ({
  userId: who.id,
  title,
  body: title,
  tagIds,
  pinned: false,
  lifeArea: "personal" as const,
  createdAt: "2026-12-10",
  updatedAt: "2026-12-10",
});

describe("notes", () => {
  let theirs: Note;
  beforeEach(async () => {
    theirs = await rawNotes.insertNote(noteBy(olga, "Seeds", [flag.id]));
    await setNotesShared(olga.id, shared.id, true);
  });

  it("are changed by nobody but their writer", async () => {
    expect((await access.listNotes(ana.id)).map((n) => n.title)).toEqual(["Seeds"]);
    const before = everything();
    for (const click of [
      () => updateNoteAction(theirs.id, "body", "x"),
      () => toggleNotePin(theirs.id, true),
      () => setNoteHidden(theirs.id, true),
      () => deleteNoteAction(theirs.id),
      () => convertNoteToTask(theirs.id),
      () => toggleEntityTag("note", theirs.id, ana.tags.work),
    ] as (() => Promise<ActionResult<unknown>>)[]) {
      expect(said(await as(ana, click))).not.toBeNull();
    }
    expect(everything()).toBe(before);
  });

  it("become a private task, whatever project's tag they wore", async () => {
    const link = await linkTagOf(ana, shared);
    const own = await rawNotes.insertNote(noteBy(ana, "Hinges", [link]));
    got(await as(ana, () => convertNoteToTask(own.id)));
    expect(await inProject()).toEqual(["Fix the sprinkler", "Paint the gate"]);
    expect((await rawTasks.listTasks(ana.id)).map((t) => t.title)).toEqual(["Hinges"]);
    expect(await rawNotes.listNotes(ana.id)).toEqual([]);
  });

  it("stay for the others when their writer makes a task of one", async () => {
    expect(got(await as(olga, () => convertNoteToTask(theirs.id)))).toEqual({
      staysIn: shared.title,
    });
    expect((await access.listNotes(ana.id)).map((n) => n.title)).toEqual(["Seeds"]);
    expect((await rawTasks.listTasks(olga.id)).map((t) => t.title)).toContain("Seeds");
  });

  it("leave when nobody else could read the one that became a task", async () => {
    await as(olga, () => setNoteHidden(theirs.id, true));
    expect(got(await as(olga, () => convertNoteToTask(theirs.id)))).toEqual({
      staysIn: null,
    });
    expect(await rawNotes.listNotes(olga.id)).toEqual([]);
  });
});

describe("letting people in and out", () => {
  const CHANGED = "That changed since this page was drawn. Try again.";
  const sharingOf = async (who: Account) =>
    (await access.getProject(who.id, shared.id))?.sharing;
  const seatOf = async (who: Account) =>
    (await listProjectPeople(olga.id, shared.id)).find(
      (m) => m.userId === who.id,
    )!.id;
  const invite = () =>
    as(olga, () =>
      makeInviteAction({ projectId: shared.id, role: "editor" }),
    );

  it("takes a link from the owner to the one person who uses it", async () => {
    const { token, expiresAt } = got(await invite());
    // What the owner's page keeps of it: enough to cancel it, never the link.
    const waiting = (await sharingOf(olga))!;
    expect(waiting.invites).toEqual([
      { id: expect.any(String), role: "editor", expiresAt },
    ]);
    expect(JSON.stringify(waiting)).not.toContain(token);

    const use = (who: Account) =>
      as(who, () => joinProjectAction({ token, lifeArea: "both" }));
    expect(got(await use(zoe))).toEqual({
      projectId: shared.id,
      tagName: "game-dev-ops",
    });
    const seen = (await access.getProject(zoe.id, shared.id))!;
    expect([seen.sharing!.role, seen.lifeArea]).toEqual(["editor", "both"]);
    expect((await sharingOf(olga))!.invites).toEqual([]);
    expect(said(await use(await account("Nina")))).toBe(
      "This link does not work any more. Ask for a new one.",
    );
  });

  it("is over for a link the owner cancelled", async () => {
    const { token } = got(await invite());
    const [{ id }] = (await sharingOf(olga))!.invites;
    got(await as(olga, () => cancelInviteAction(id)));
    expect(
      said(
        await as(zoe, () => joinProjectAction({ token, lifeArea: "work" })),
      ),
    ).toBe("This link does not work any more. Ask for a new one.");
    // The same click from a page drawn before that.
    expect(said(await as(olga, () => cancelInviteAction(id)))).toBe(CHANGED);
  });

  it("is up to the owner alone", async () => {
    got(await invite());
    const [{ id: link }] = (await sharingOf(olga))!.invites;
    const seat = await seatOf(leo);
    const before = everything();
    for (const who of [ana, leo, zoe]) {
      const tries = [
        await as(who, () =>
          makeInviteAction({ projectId: shared.id, role: "editor" }),
        ),
        await as(who, () => cancelInviteAction(link)),
        await as(who, () =>
          setPersonRoleAction({ memberId: seat, role: "editor" }),
        ),
      ];
      expect(tries.map((t) => t.ok)).toEqual([false, false, false]);
    }
    for (const who of [ana, zoe]) {
      expect(said(await as(who, () => removePersonAction(seat)))).toBe(CHANGED);
    }
    expect(everything()).toBe(before);
  });

  it("counts from the person's next click", async () => {
    const rename = (who: Account, title: string) =>
      as(who, () => renameTask(fix.id, title));
    const [anaSeat, leoSeat] = [await seatOf(ana), await seatOf(leo)];
    expect(said(await rename(leo, "Leo was here"))).toBe(VIEW_ONLY);
    got(
      await as(olga, () =>
        setPersonRoleAction({ memberId: leoSeat, role: "editor" }),
      ),
    );
    got(await rename(leo, "Leo was here"));

    got(await as(olga, () => removePersonAction(anaSeat)));
    expect(said(await rename(ana, "Ana was here"))).toBe("Not found");
    expect((await stored(fix.id))!.title).toBe("Leo was here");
    // The page still showed Ana when it was clicked again.
    expect(
      said(await as(olga, () => removePersonAction(anaSeat))),
    ).toBe(CHANGED);
  });

  it("lets somebody leave, and only from where they are", async () => {
    const leave = (who: Account) =>
      as(who, () => leaveProjectAction(shared.id));
    expect([said(await leave(zoe)), said(await leave(olga))]).toEqual([
      CHANGED,
      CHANGED,
    ]);
    got(await leave(ana));
    expect(await sharingOf(ana)).toBeUndefined();
    const left = (await sharingOf(olga))!.people.map((p) => p.name);
    expect(left).toEqual(["Olga", "Leo"]);
  });

  it("keeps the side of life each person picked their own", async () => {
    const move = (who: Account) =>
      as(who, () =>
        setJoinedSideAction({ projectId: shared.id, lifeArea: "personal" }),
      );
    got(await move(leo));
    const side = async (who: Account) =>
      (await access.getProject(who.id, shared.id))!.lifeArea;
    expect([await side(leo), await side(ana)]).toEqual(["personal", "work"]);
    expect(said(await move(zoe))).toBe(CHANGED);
  });

  it("shows nobody's notes but those of the person who asked for it", async () => {
    await rawNotes.insertNote(noteBy(olga, "Owner's plan", [flag.id]));
    await rawNotes.insertNote(
      noteBy(ana, "Ana's plan", [await linkTagOf(ana, shared)]),
    );
    const leoSees = async () =>
      (await access.listNotes(leo.id)).map((n) => n.title);
    const share = (who: Account, on: boolean) =>
      as(who, () => shareNotesAction({ projectId: shared.id, on }));

    got(await share(ana, true));
    expect(await leoSees()).toEqual(["Ana's plan"]);
    got(await share(olga, true));
    expect((await leoSees()).sort()).toEqual(["Ana's plan", "Owner's plan"]);
    got(await share(ana, false));
    expect(await leoSees()).toEqual(["Owner's plan"]);
    expect(said(await share(zoe, true))).toBe("Project not found");
  });

  it("takes nothing that is not what the page sends", async () => {
    got(await invite());
    const before = everything();
    const id = shared.id;
    const seat = await seatOf(ana);
    // A role nobody is offered, an id that is a query, a switch that is a text.
    const owner = "owner" as "editor";
    const query = { $ne: null } as unknown as string;
    const tries: (() => Promise<ActionResult<unknown>>)[] = [
      () => makeInviteAction({ projectId: id, role: owner }),
      () => makeInviteAction({ projectId: query, role: "viewer" }),
      () => cancelInviteAction(query),
      () => joinProjectAction({ token: query, lifeArea: "work" }),
      () => joinProjectAction({ token: "x".repeat(201), lifeArea: "work" }),
      () => setPersonRoleAction({ memberId: seat, role: owner }),
      () => setPersonRoleAction({ memberId: query, role: "viewer" }),
      () => removePersonAction(query),
      () => leaveProjectAction(query),
      () =>
        setJoinedSideAction({ projectId: id, lifeArea: "play" as "personal" }),
      () => shareNotesAction({ projectId: id, on: "yes" as unknown as boolean }),
    ];
    for (const attempt of tries) {
      expect(said(await as(olga, attempt))).toBe("Invalid input");
    }
    expect(everything()).toBe(before);
  });
});

describe("the project itself", () => {
  it("is renamed and deleted by its owner alone", async () => {
    const before = everything();
    for (const who of [ana, leo, zoe]) {
      expect(
        said(await as(who, () => updateProjectDetail({ id: shared.id, title: "Mine now" }))),
      ).toBe("Not found");
      expect(
        said(await as(who, () => deleteProjectAction(shared.id, { deleteTasks: true }))),
      ).toBe("Not found");
    }
    expect(everything()).toBe(before);

    got(await as(olga, () => deleteProjectAction(shared.id, { deleteTasks: true })));
    expect(await access.listProjects(ana.id)).toEqual([]);
    expect(said(await as(ana, () => renameTask(fix.id, "x")))).toBe("Not found");
  });

  it("takes a colour as its colour, and no other style", async () => {
    const color = "red;position:fixed;inset:0";
    expect(
      said(await as(olga, () => updateProjectDetail({ id: shared.id, color }))),
    ).not.toBeNull();
    expect((await access.getProject(olga.id, shared.id))!.color).toBe(
      shared.color,
    );
  });

  it("shows up on the side of life each person picks for themselves", async () => {
    const side = async (who: Account) =>
      (await access.getProject(who.id, shared.id))!.lifeArea;
    expect([await side(olga), await side(ana)]).toEqual(["personal", "work"]);
    got(await as(ana, () => toggleEntityTag("project", shared.id, ana.tags.personal, true)));
    expect([await side(olga), await side(ana)]).toEqual(["personal", "both"]);
    expect(
      said(await as(ana, async () => {
        const label = await tagOf(ana, "urgent", null);
        return toggleEntityTag("project", shared.id, label.id, true);
      })),
    ).toBe("Only the project's owner can tag it");
  });

  it("sits where each person drags it", async () => {
    const own = await projectOf(ana, "House");
    const order = async (who: Account) =>
      (await access.listProjects(who.id))
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
        .map((p) => p.title);
    for (const ids of [[shared.id, own.id], [own.id, shared.id]]) {
      await as(ana, () => reorderProjectsAction(ids));
      const titles = ids.map((id) => (id === own.id ? "House" : "Game Dev Ops"));
      expect(await order(ana)).toEqual(titles);
    }
    expect(await order(olga)).toEqual(["Game Dev Ops"]);
  });

  it("answers a click made after the task was taken away in plain words", async () => {
    // Moved out between the page and the click.
    await rawTasks.updateTask(olga.id, fix.id, { projectId: null });
    expect(said(await as(ana, () => renameTask(fix.id, "x")))).toBe("Not found");
    expect(GONE).toMatch(/no longer/);
  });
});

describe("the assistant's draft", () => {
  const draft = (...ops: ChangeOp[]) => ({ summary: "A draft", ops });
  const newTask = (title: string, ...tagNames: string[]): ChangeOp => ({
    op: "create",
    entity: "task",
    refId: title,
    fields: { title, tagNames },
  });

  it("says who will see a task before it goes in, and takes it out again on undo", async () => {
    const ops = draft(newTask("Oil the hinges", "game-dev-ops"));
    expect(got(await as(ana, () => previewChangesetAction(ops)))).toMatchObject({
      problems: [],
      notices: [
        {
          index: 0,
          message: "Goes in Game Dev Ops, where Olga and Leo will see it.",
        },
      ],
    });

    const { applied, undo } = got(await as(ana, () => applyChangesetAction(ops)));
    expect(applied).toBe(1);
    expect(await inProject()).toContain("Oil the hinges");
    expect(got(await as(ana, () => undoChangesetAction(undo)))).toEqual({
      reverted: 1,
    });
    expect(await inProject()).not.toContain("Oil the hinges");
  });

  it("stops at a project somebody can only look at, and says what it left out", async () => {
    const ops = draft(newTask("Oil the hinges", "game-dev-ops"), newTask("Buy oil"));
    expect(
      got(await as(leo, () => previewChangesetAction(ops))).problems,
    ).toEqual([
      { index: 0, message: "You can view Game Dev Ops, not add to it." },
    ]);

    // Closed to them between the draft and the click: the rest still applies.
    const { applied, skipped } = got(
      await as(leo, () => applyChangesetAction(ops)),
    );
    expect(applied).toBe(1);
    expect(skipped).toEqual([
      { label: "Oil the hinges", reason: "could not be added to its project" },
    ]);
    expect(await inProject()).toEqual(["Fix the sprinkler", "Paint the gate"]);
  });

  it("undoes words, never whose row it is", async () => {
    const own = await rawTasks.insertTask(taskOf(zoe, { title: "Mine" }));
    const forged = {
      created: [],
      updated: [
        {
          entity: "task" as const,
          id: own.id,
          before: { title: "Planted", userId: olga.id, _id: "x", id: "x" },
        },
      ],
    };
    got(await as(zoe, () => undoChangesetAction(forged)));
    expect(await rawTasks.getTask(zoe.id, own.id)).toMatchObject({
      title: "Planted",
    });
    expect(await rawTasks.getTask(olga.id, own.id)).toBeNull();
  });
});
