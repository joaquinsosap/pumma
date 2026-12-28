// "Every task needs a project", once it is switched on: no way of making or moving a task leaves it without one.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(),
}));

import { applyChangesetAction, previewChangesetAction } from "@/lib/actions/changeset";
import { convertNoteToTask } from "@/lib/actions/notes";
import { toggleEntityTag } from "@/lib/actions/tags";
import { bulkUpdateTasks, createFromOmni, setTaskProject } from "@/lib/actions/tasks";
import type { Changeset } from "@/lib/ai/changeset-schema";
import { insertNote } from "@/lib/db/memory/notes";
import { insertProject } from "@/lib/db/memory/projects";
import { updateSettings } from "@/lib/db/memory/settings";
import { ensureLifeTags, insertTag, listTags } from "@/lib/db/memory/tags";
import { insertTask } from "@/lib/db/memory/tasks";
import type { McpCaller } from "@/lib/mcp/context";
import { createTask } from "@/lib/mcp/tools/write";
import {
  needsProject,
  NEEDS_PROJECT,
  needsProjectSaid,
  projectNamed,
  takingTasks,
} from "@/lib/project-needed";
import { getCurrentUserId, getStore, resetStore } from "@/lib/store/memory";

const userId = getCurrentUserId();
const DAY = "2026-12-01";
let garden: string;
let gardenTag: string;

async function project(title: string) {
  const made = await insertProject({
    userId,
    title,
    description: "",
    color: "oklch(0.6 0.13 155)",
    progress: 0,
    label: "0/0",
    goalId: null,
    tagIds: [],
    lifeArea: "personal",
    createdAt: DAY,
  });
  // Personal and Work are their side's own tag, so they get none.
  const tag = await insertTag(userId, title.toLowerCase(), {
    projectId: made.id,
    isProjectPrimary: true,
  });
  return [made.id, tag?.id ?? ""];
}

const filedTask = () =>
  insertTask({
    userId,
    title: "Water the beds",
    description: "",
    tagIds: [gardenTag],
    priority: "med",
    status: "todo",
    due: null,
    projectId: garden,
    goalId: null,
    lifeArea: "personal",
    order: 1,
    createdAt: DAY,
    completedAt: null,
  });

const taskCount = () => getStore().tasks.length;
const placeOf = (id: string) => getStore().tasks.find((t) => t._id === id)!.projectId;
const switchOn = () => updateSettings(userId, { taskNeedsProject: true });
const typed = (text: string, projectId?: string) =>
  createFromOmni({ text, type: "task", projectId, lifeView: "personal" });

beforeEach(async () => {
  resetStore();
  getStore().projects.length = 0;
  getStore().tasks.length = 0;
  await ensureLifeTags(userId);
  [garden, gardenTag] = await project("Garden");
});

describe("with the switch off", () => {
  it("a task with no project goes in as ever", async () => {
    expect((await typed("buy seeds")).ok).toBe(true);
  });
});

describe("with the switch on", () => {
  beforeEach(async () => {
    await switchOn();
  });

  it("the bar saves nothing without one, not even a new tag", async () => {
    const tags = (await listTags(userId)).length;
    expect(await typed("buy seeds #brandnew")).toEqual({ ok: false, error: NEEDS_PROJECT });
    expect(taskCount()).toBe(0);
    expect((await listTags(userId)).length).toBe(tags);
  });

  it("the page's project, a project's tag, or a typed #personal with its project are enough", async () => {
    expect((await typed("buy seeds", garden)).ok).toBe(true);
    expect((await typed("buy seeds #garden")).ok).toBe(true);
    expect((await typed("call mum #personal")).ok).toBe(false);
    const [personal] = await project("Personal");
    const res = await typed("call mum #personal");
    expect(res.ok && res.data && placeOf(res.data.id)).toBe(personal);
  });

  it("a project that is gone is not one", async () => {
    expect((await typed("buy seeds", "f".repeat(24))).ok).toBe(false);
  });

  it("asks for nothing while there is no project at all", async () => {
    getStore().projects.length = 0;
    expect((await typed("buy seeds")).ok).toBe(true);
  });

  it("notes, habits and goals need none", async () => {
    for (const type of ["note", "habit", "goal"] as const) {
      expect((await createFromOmni({ text: "seeds", type, lifeView: "personal" })).ok).toBe(true);
    }
  });

  it("a task stays in its project when it is dragged out, loses its tag, or is one of many", async () => {
    const task = await filedTask();
    expect(await setTaskProject({ id: task.id, projectId: null })).toEqual({ ok: false, error: NEEDS_PROJECT });
    expect((await toggleEntityTag("task", task.id, gardenTag, false)).ok).toBe(false);
    const many = await bulkUpdateTasks({ ids: [task.id], projectId: null });
    expect(many.ok && many.data).toMatchObject({ refused: 1, why: NEEDS_PROJECT });
    expect(placeOf(task.id)).toBe(garden);
  });

  it("a task that never had one can still be changed", async () => {
    const task = await insertTask({ ...(await filedTask()), userId, projectId: null, tagIds: [] } as never);
    const ideas = (await insertTag(userId, "ideas"))!.id;
    expect((await toggleEntityTag("task", task.id, ideas, true)).ok).toBe(true);
    const many = await bulkUpdateTasks({ ids: [task.id], priority: "high" });
    expect(many.ok && many.data?.refused).toBe(0);
  });

  it("a note becomes a task only with a project's tag, and stays a note until then", async () => {
    const note = await insertNote({
      userId, title: "Seeds", body: "", tagIds: [], pinned: false,
      lifeArea: "personal", createdAt: DAY, updatedAt: DAY,
    });
    expect((await convertNoteToTask(note.id)).ok).toBe(false);
    expect(getStore().notes.some((n) => n._id === note.id)).toBe(true);
    await toggleEntityTag("note", note.id, gardenTag, true);
    expect((await convertNoteToTask(note.id)).ok).toBe(true);
  });

  it("a connected app is told the projects it can choose from", async () => {
    const caller = { userId, today: DAY } as unknown as McpCaller;
    const res = await createTask.handler({ title: "Buy seeds" } as never, caller);
    expect(res.text).toContain(`Garden (${garden})`);
    expect(taskCount()).toBe(0);
    const put = await createTask.handler({ title: "Buy seeds", projectId: garden } as never, caller);
    expect(put.data).toMatchObject({ ok: true });
  });

  it("the assistant's draft says so on the row, and leaves that row out", async () => {
    const draft = {
      summary: "Two tasks",
      ops: [
        { op: "create", entity: "task", refId: "a", fields: { title: "Loose" } },
        { op: "create", entity: "task", refId: "b", fields: { title: "Filed", projectId: garden } },
      ],
    } as unknown as Changeset;
    const seen = await previewChangesetAction(draft);
    expect(seen.ok && seen.data?.problems).toEqual([{ index: 0, message: NEEDS_PROJECT }]);
    const done = await applyChangesetAction(draft);
    expect(done.ok && done.data).toMatchObject({ applied: 1, skipped: [{ label: "Loose" }] });
  });
});

describe("whether a line names its project", () => {
  const tags = [
    { id: "g", name: "garden", projectId: "1", isProjectPrimary: true },
    { id: "s", name: "seeds", projectId: null, isProjectPrimary: false },
    { id: "w", name: "work", projectId: null, isProjectPrimary: false },
  ];
  const projects = [
    { id: "1", title: "Garden" },
    { id: "2", title: "Work" },
  ];
  const named = (page: string | null, picked: string[], typedIds: string[]) =>
    projectNamed({ page, picked, typed: typedIds }, tags, projects);

  it("goes by the page, a picked or typed project tag, and a typed #work", () => {
    expect(named("1", [], [])).toBe("1");
    expect(named(null, ["g"], [])).toBe("1");
    expect(named(null, [], ["s", "g"])).toBe("1");
    expect(named(null, [], ["w"])).toBe("2");
  });

  it("does not go by any other tag, nor by a picked #work", () => {
    expect(named(null, ["s"], ["s"])).toBeNull();
    expect(named(null, ["w"], [])).toBeNull();
  });
});

describe("the projects to pick from", () => {
  const mine = { id: "1", title: "Mine" };
  const looked = { id: "2", title: "Theirs", sharing: { role: "viewer" } } as never;

  it("leaves out one that is only to look at", () => {
    expect(takingTasks([mine, looked])).toEqual([mine]);
    expect(needsProject(true, [looked])).toBe(false);
    expect(needsProjectSaid([mine, looked])).not.toContain("Theirs");
  });

  it("names thirty at most and says how many more", () => {
    const many = Array.from({ length: 34 }, (_, i) => ({ id: `${i}`, title: `P${i}` }));
    expect(needsProjectSaid(many)).toContain("and 4 more in list_projects");
  });
});
