// What a drag on a project's page writes, that an undo puts it back, and what joining two tags reaches.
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
  saveCardsAction,
  setProjectCategoriesAction,
  setProjectLayoutAction,
  type CardPatch,
} from "@/lib/actions/project-map";
import { joinTagsAction } from "@/lib/actions/tags";
import { insertGoal, listGoals } from "@/lib/db/goals";
import { insertNote, listNotes } from "@/lib/db/notes";
import { getProject, updateProject } from "@/lib/db/projects";
import { listTags } from "@/lib/db/tags";
import { getTask, insertTask } from "@/lib/db/tasks";
import type { Project, ProjectCategory, Tag, Task } from "@/lib/schemas";
import * as access from "@/lib/sharing/access";
import { userToday } from "@/lib/timezone-server";
import { resetStore } from "@/lib/store/memory";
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
let project: Project;
let own: Tag;
let bug: Tag;
let idea: Tag;

const taskIn = (over: Partial<Task> & { title: string }) =>
  insertTask({
    ...taskOf(olga, over),
    projectId: project.id,
    tagIds: over.tagIds ?? [olga.tags.personal, own.id, bug.id],
  });

const save = (cards: CardPatch[], newTag?: string) =>
  saveCardsAction({ projectId: project.id, cards, newTag });

const category = (
  n: number,
  over: Partial<ProjectCategory> = {},
): ProjectCategory => ({
  id: `${n}`.repeat(24),
  name: `Category ${n}`,
  color: "oklch(0.58 0.14 245)",
  x: 0.3,
  y: 0.4,
  tagIds: [],
  ...over,
});
const sortInto = (categories: ProjectCategory[]) =>
  setProjectCategoriesAction({ projectId: project.id, categories });

const today = async () => (await userToday()).today;

const read = async (task: Task) => (await getTask(olga.id, task.id))!;

beforeEach(async () => {
  resetStore();
  olga = await account("Olga");
  session.userId = olga.id;
  project = await projectOf(olga, "Game");
  own = await tagOf(olga, "game", project.id, true);
  bug = await tagOf(olga, "bug", null);
  idea = await tagOf(olga, "idea", null);
});

describe("moving cards", () => {
  it("trades the tag and the place, and nothing else", async () => {
    const task = await taskIn({ title: "Fix it", order: 4 });
    const res = await save([{ id: task.id, labels: [idea.id], order: 1.5 }]);
    expect(res).toMatchObject({ ok: true, data: { saved: 1, refused: 0 } });
    expect(await read(task)).toEqual({
      ...task,
      tagIds: [olga.tags.personal, own.id, idea.id],
      order: 1.5,
      updatedAt: expect.any(String),
    });
  });

  it("goes back whole when the same cards are sent as they were", async () => {
    const a = await taskIn({ title: "A", due: "2026-12-24T09:30" });
    const b = await taskIn({ title: "B", tagIds: [own.id, idea.id, bug.id] });
    await save([
      { id: a.id, labels: [], due: null, priority: "high" },
      { id: b.id, labels: [bug.id], status: "doing" },
    ]);
    expect((await read(b)).tagIds).toEqual([own.id, bug.id]);
    const none = { start: null, end: null };
    expect((await read(b)).start).toBe(await today());
    await save([
      { id: a.id, labels: [bug.id], due: a.due, priority: a.priority },
      { id: b.id, labels: [idea.id, bug.id], status: b.status, ...none },
    ]);
    expect(await read(a)).toEqual({ ...a, updatedAt: expect.any(String) });
    expect(await read(b)).toEqual({
      ...b,
      ...none,
      updatedAt: expect.any(String),
    });
  });

  it("dates a card finished, and takes the date off again", async () => {
    const task = await taskIn({ title: "A" });
    await save([{ id: task.id, status: "done" }]);
    expect(await read(task)).toMatchObject({
      status: "done",
      completedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}/),
    });
    await save([{ id: task.id, status: "todo" }]);
    expect((await read(task)).completedAt).toBeNull();
  });

  it("keeps the day it had been finished when an undo finishes it again", async () => {
    const task = await taskIn({
      title: "Fix it",
      status: "done",
      completedAt: "2026-11-02",
    });
    await save([{ id: task.id, status: "todo" }]);
    await save([{ id: task.id, status: "done", completedAt: "2026-11-02" }]);
    expect((await read(task)).completedAt).toBe("2026-11-02");
  });

  it("never dates a card that is not finished", async () => {
    const task = await taskIn({ title: "Fix it" });
    await save([{ id: task.id, status: "doing", completedAt: "2026-11-02" }]);
    await save([{ id: task.id, priority: "high", completedAt: "2026-11-02" }]);
    expect((await read(task)).completedAt).toBeNull();
  });

  it("skips a card that left the project meanwhile and saves the rest", async () => {
    const here = await taskIn({ title: "Here" });
    const gone = await insertTask(taskOf(olga, { title: "Elsewhere" }));
    const res = await save([
      { id: here.id, priority: "low" },
      { id: gone.id, priority: "low" },
    ]);
    expect(res).toMatchObject({ ok: true, data: { saved: 1, refused: 1 } });
    expect((await read(gone)).priority).toBe("med");
    expect(await save([{ id: gone.id, priority: "low" }])).toMatchObject({
      ok: false,
    });
  });

  it("refuses a day that does not exist", async () => {
    const task = await taskIn({ title: "A" });
    const res = await save([{ id: task.id, due: "2026-99-99" }]);
    expect(res.ok).toBe(false);
    expect((await read(task)).due).toBeNull();
  });
});

describe("days and arrows", () => {
  it("moves the days of work, and never the due date", async () => {
    const task = await taskIn({ title: "A", due: "2027-01-05T17:00" });
    await save([{ id: task.id, start: "2026-12-28", end: "2026-12-30" }]);
    expect(await read(task)).toMatchObject({
      start: "2026-12-28",
      end: "2026-12-30",
      due: "2027-01-05T17:00",
    });
    await save([{ id: task.id, start: "2027-01-02" }]);
    expect(await read(task)).toMatchObject({
      start: "2027-01-02",
      end: "2027-01-02",
      due: "2027-01-05T17:00",
    });
    await save([{ id: task.id, due: "2027-01-09" }]);
    expect(await read(task)).toMatchObject({
      start: "2027-01-02",
      due: "2027-01-09",
    });
  });

  it("writes out the old way of keeping a length when its days change", async () => {
    const task = await taskIn({ title: "A", due: "2026-12-29", days: 4 });
    await save([{ id: task.id, end: "2026-12-30" }]);
    expect(await read(task)).toMatchObject({
      start: "2026-12-26",
      end: "2026-12-30",
      due: "2026-12-29",
      days: 1,
    });
  });

  it("refuses a day that is none", async () => {
    const task = await taskIn({ title: "A" });
    for (const start of ["soon", "2026-13-45", ""]) {
      expect((await save([{ id: task.id, start }])).ok, start).toBe(false);
    }
    expect(await read(task)).toEqual(task);
  });

  it("keeps how long a card takes and what it comes after", async () => {
    const first = await taskIn({ title: "First", due: "2026-12-24" });
    const then = await taskIn({ title: "Then" });
    await save([
      { id: then.id, due: "2026-12-29", days: 3, after: [first.id] },
    ]);
    expect(await read(then)).toMatchObject({
      due: "2026-12-29",
      days: 3,
      after: [first.id],
    });
    await save([{ id: then.id, due: null, days: 1, after: [] }]);
    expect(await read(then)).toMatchObject({ due: null, days: 1, after: [] });
  });

  it("joins only two cards of this project, and none to itself", async () => {
    const task = await taskIn({ title: "A" });
    const other = await insertTask(taskOf(olga, { title: "Elsewhere" }));
    const gone = "f".repeat(24);
    const after = [other.id, gone, task.id];
    expect((await save([{ id: task.id, after }])).ok).toBe(true);
    expect((await read(task)).after).toEqual([]);
  });

  it("refuses a length no task has", async () => {
    const task = await taskIn({ title: "A", due: "2026-12-24" });
    for (const days of [0, -2, 1.5, 9000]) {
      expect((await save([{ id: task.id, days }])).ok, `${days}`).toBe(false);
    }
    expect(await read(task)).toEqual(task);
  });
});

describe("a new tag", () => {
  it("is made with the cards already in it", async () => {
    const task = await taskIn({
      title: "A",
      tagIds: [own.id, bug.id, idea.id],
    });
    const res = await save([{ id: task.id }], "Sound");
    const made = (await listTags(olga.id)).find((t) => t.name === "sound")!;
    expect(res).toMatchObject({ ok: true, data: { tagId: made.id } });
    expect((await read(task)).tagIds).toEqual([own.id, made.id, idea.id]);
  });

  it("is refused when the name files things somewhere else", async () => {
    const other = await projectOf(olga, "Garden");
    await tagOf(olga, "garden", other.id, true);
    const task = await taskIn({ title: "A" });
    for (const name of ["garden", "personal", "game"]) {
      expect((await save([{ id: task.id }], name)).ok, name).toBe(false);
    }
    expect((await read(task)).projectId).toBe(project.id);
    expect((await read(task)).tagIds).toEqual(task.tagIds);
  });
});

describe("in somebody else's project", () => {
  let ana: Account;
  let sound: Tag;
  let art: Tag;
  let task: Task;

  beforeEach(async () => {
    ana = await account("Ana");
    sound = await tagOf(olga, "sound", project.id);
    art = await tagOf(olga, "art", project.id);
    task = await taskIn({
      title: "A",
      tagIds: [own.id, bug.id, sound.id, art.id],
    });
  });

  it("an editor moves a card, and the owner's own label stays on it", async () => {
    await letIn(olga, project, ana, "editor");
    session.userId = ana.id;
    const res = await save([{ id: task.id, labels: [art.id, sound.id] }]);
    expect(res).toMatchObject({ ok: true, data: { saved: 1 } });
    expect((await read(task)).tagIds).toEqual([
      own.id,
      bug.id,
      art.id,
      sound.id,
    ]);
    const seen = (await access.getTask(ana.id, task.id))!;
    expect(seen.tagIds.slice(0, 3)).toEqual([
      await linkTagOf(ana, project),
      art.id,
      sound.id,
    ]);
  });

  it("an editor's days and arrows are there for the owner, and the other way round", async () => {
    await letIn(olga, project, ana, "editor");
    const first = await taskIn({ title: "First" });
    session.userId = ana.id;
    await save([
      { id: task.id, due: "2026-12-29", days: 4, after: [first.id] },
    ]);
    const plan = { due: "2026-12-29", days: 4, after: [first.id] };
    expect(await read(task)).toMatchObject(plan);
    expect(await access.getTask(ana.id, task.id)).toMatchObject(plan);
  });

  it("nobody who only looks changes anything", async () => {
    await letIn(olga, project, ana, "viewer");
    session.userId = ana.id;
    const some = { labels: [art.id], days: 2, after: [] };
    expect((await save([{ id: task.id, ...some }])).ok).toBe(false);
    expect(await read(task)).toEqual(task);
  });

  it("only the owner makes a tag", async () => {
    await letIn(olga, project, ana, "editor");
    session.userId = ana.id;
    const res = await save([{ id: task.id }], "level");
    expect(res.ok).toBe(false);
    const names = (await listTags(ana.id)).map((t) => t.name);
    expect(names).not.toContain("level");
  });

  it("only the owner sorts the tags, and the others see the ones that have a tag of theirs", async () => {
    await letIn(olga, project, ana, "editor");
    // In a project that follows a ticket, the tags of the project are the boxes for everybody.
    await updateProject(olga.id, project.id, {
      ticketUrl: "https://jira.example.com/browse/COOR-1",
    });
    const mixed = category(1, { tagIds: [bug.id, sound.id] });
    expect(await sortInto([mixed, category(2, { tagIds: [bug.id] })])).toEqual({
      ok: true,
    });

    session.userId = ana.id;
    const seen = (await access.getProject(ana.id, project.id))!.categories;
    expect(seen).toEqual([{ ...mixed, tagIds: [sound.id] }]);
    expect((await sortInto([])).ok).toBe(false);
    const kept = (await getProject(olga.id, project.id))!.categories;
    expect(kept).toHaveLength(2);
  });

  it("each person arranges the page for themselves", async () => {
    await letIn(olga, project, ana, "viewer");
    const arrange = (who: Account, order: string[]) => {
      session.userId = who.id;
      return setProjectLayoutAction({
        projectId: project.id,
        order,
        folded: [],
      });
    };
    await arrange(olga, [idea.id, bug.id]);
    await arrange(ana, [art.id, sound.id]);
    const layoutFor = async (who: Account) =>
      (await access.getProject(who.id, project.id))?.layout?.order;
    expect(await layoutFor(olga)).toEqual([idea.id, bug.id]);
    expect(await layoutFor(ana)).toEqual([art.id, sound.id]);
  });
});

describe("the arrangement of the page", () => {
  it("keeps only tags that make a box here, and is no edit of the project", async () => {
    const stamp = "2026-01-01T00:00:00.000Z";
    await updateProject(olga.id, project.id, { updatedAt: stamp });
    const res = await setProjectLayoutAction({
      projectId: project.id,
      order: [idea.id, "f".repeat(24), "", own.id, bug.id, idea.id],
      folded: [`tag:${bug.id}`, `tag:${"f".repeat(24)}`, "step:done"],
    });
    expect(res.ok).toBe(true);
    expect(await getProject(olga.id, project.id)).toMatchObject({
      layout: {
        order: [idea.id, "", bug.id],
        folded: [`tag:${bug.id}`, "step:done"],
      },
      updatedAt: stamp,
    });
  });
});

describe("the categories of a project", () => {
  it("keeps them as they were sent, and is no edit of the project", async () => {
    const stamp = "2026-01-01T00:00:00.000Z";
    await updateProject(olga.id, project.id, { updatedAt: stamp });
    const all = [
      category(1, { tagIds: [bug.id, idea.id] }),
      category(2, { tagIds: [idea.id], x: 0, y: 1 }),
      category(3),
    ];
    expect(await sortInto(all)).toEqual({ ok: true });
    const saved = await getProject(olga.id, project.id);
    expect(saved).toMatchObject({ categories: all, updatedAt: stamp });

    // An undo is the same call with what there was.
    await sortInto([]);
    expect((await getProject(olga.id, project.id))!.categories).toEqual([]);
    await sortInto(all);
    expect((await getProject(olga.id, project.id))!.categories).toEqual(all);
  });

  it("holds each tag once, and only tags that make a box here", async () => {
    const gone = "f".repeat(24);
    await sortInto([
      category(1, { tagIds: [bug.id, gone, own.id, bug.id] }),
    ]);
    const [saved] = (await getProject(olga.id, project.id))!.categories!;
    expect(saved.tagIds).toEqual([bug.id]);
  });

  it("refuses a place off the page, a name of nothing, and two with one id", async () => {
    for (const bad of [
      [category(1, { x: 1.2 })],
      [category(1, { y: -0.1 })],
      [category(1, { name: "  " })],
      [category(1), category(1)],
    ]) {
      expect((await sortInto(bad)).ok).toBe(false);
    }
    expect((await getProject(olga.id, project.id))!.categories).toBeUndefined();
  });
});

describe("joining two tags", () => {
  /** A task here, one in no project, a note, and a goal that follows the tag. */
  async function spread(tagId: string) {
    const both = await taskIn({ title: "Both", tagIds: [bug.id, tagId] });
    const loose = await insertTask({
      ...taskOf(olga, { title: "Loose" }),
      tagIds: [tagId],
    });
    await insertNote({
      userId: olga.id,
      title: "Note",
      body: "",
      tagIds: [tagId],
      pinned: false,
      lifeArea: "personal",
      createdAt: "2026-12-01",
      updatedAt: "2026-12-01",
    });
    await insertGoal({
      userId: olga.id,
      title: "Goal",
      category: "personal",
      metricLabel: "",
      progress: 0,
      targetDate: null,
      trackTagIds: [tagId],
      tagIds: [],
      lifeArea: "personal",
      order: 0,
      createdAt: "2026-12-01",
    });
    return { both, loose };
  }

  it("says how far it reaches before it changes anything", async () => {
    const { both } = await spread(idea.id);
    expect(await joinTagsAction({ from: idea.id, into: bug.id })).toEqual({
      ok: true,
      data: {
        status: "needs-confirm",
        from: "idea",
        into: "bug",
        tasks: 2,
        projects: 2,
        notes: 1,
        goals: 1,
      },
    });
    expect((await read(both)).tagIds).toEqual([bug.id, idea.id]);
  });

  it("leaves nothing pointing at the tag that went", async () => {
    const { both, loose } = await spread(idea.id);
    const res = await joinTagsAction({
      from: idea.id,
      into: bug.id,
      confirm: true,
    });
    expect(res).toEqual({ ok: true, data: { status: "joined" } });
    expect((await read(both)).tagIds).toEqual([bug.id]);
    expect((await read(loose)).tagIds).toEqual([bug.id]);
    expect((await listNotes(olga.id))[0].tagIds).toEqual([bug.id]);
    expect((await listGoals(olga.id))[0].trackTagIds).toEqual([bug.id]);
    const names = (await listTags(olga.id)).map((t) => t.name);
    expect(names).not.toContain("idea");
    expect(names).toContain("bug");
  });

  it("never files tasks by the back door, and never takes a tag the app needs", async () => {
    const pairs = [
      [idea.id, own.id],
      [own.id, idea.id],
      [idea.id, olga.tags.personal],
      [olga.tags.personal, idea.id],
      [idea.id, idea.id],
      [idea.id, "f".repeat(24)],
    ];
    for (const [from, into] of pairs) {
      const res = await joinTagsAction({ from, into, confirm: true });
      expect(res.ok, `${from} into ${into}`).toBe(false);
    }
    expect((await listTags(olga.id)).length).toBe(5);
  });
});
