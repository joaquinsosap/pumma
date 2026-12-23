// A note turned into a task is filed the way a task with those tags would be.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(),
}));

import { convertNoteToTask } from "@/lib/actions/notes";
import { insertNote } from "@/lib/db/memory/notes";
import { insertProject } from "@/lib/db/memory/projects";
import { ensureLifeTags, insertTag } from "@/lib/db/memory/tags";
import { getCurrentUserId, getStore, resetStore } from "@/lib/store/memory";

const userId = getCurrentUserId();
const COLOR = "oklch(0.6 0.13 155)";
const DAY = "2026-12-01";

async function projectWithTag(title: string, lifeArea: "personal" | "work" = "personal") {
  const project = await insertProject({
    userId,
    title,
    description: "",
    color: COLOR,
    progress: 0,
    label: "0/0",
    goalId: null,
    tagIds: [],
    lifeArea,
    createdAt: DAY,
  });
  const tag = (await insertTag(userId, title.toLowerCase(), {
    projectId: project.id,
    isProjectPrimary: true,
    color: COLOR,
  }))!;
  return { project, tag };
}

const label = async (name: string) =>
  (await insertTag(userId, name, { projectId: null, isProjectPrimary: false, color: COLOR }))!;

const lifeTag = (name: string) =>
  getStore().tags.find((t) => t.userId === userId && t.name === name)!._id;

/** The task the note became. */
async function turned(tagIds: string[]) {
  const note = await insertNote({
    userId,
    title: "Order the seeds",
    body: "Two kinds of tomato",
    tagIds,
    pinned: false,
    lifeArea: "personal",
    createdAt: DAY,
    updatedAt: DAY,
  });
  const before = new Set(getStore().tasks.map((t) => t._id));
  expect(await convertNoteToTask(note.id)).toMatchObject({ ok: true });
  const made = getStore().tasks.filter((t) => !before.has(t._id));
  expect(made).toHaveLength(1);
  return made[0];
}

describe("a note turned into a task", () => {
  beforeEach(async () => {
    resetStore();
    await ensureLifeTags(userId);
  });

  it("lands in the project its tag belongs to, with the note's words and labels", async () => {
    const { project, tag } = await projectWithTag("Garden");
    const spring = await label("spring");

    const task = await turned([lifeTag("personal"), tag.id, spring.id]);

    expect(task.projectId).toBe(project.id);
    expect(task.title).toBe("Order the seeds");
    expect(task.description).toBe("Two kinds of tomato");
    expect(new Set(task.tagIds)).toEqual(
      new Set([lifeTag("personal"), tag.id, spring.id]),
    );
  });

  it("takes the project's side of life", async () => {
    const { tag } = await projectWithTag("Office", "work");

    const task = await turned([lifeTag("personal"), tag.id]);

    expect(task.lifeArea).toBe("work");
    expect(task.tagIds).toContain(lifeTag("work"));
    expect(task.tagIds).not.toContain(lifeTag("personal"));
  });

  it("wears one project's tag when the note wore two: the newest, as everywhere else", async () => {
    const garden = await projectWithTag("Garden");
    const kitchen = await projectWithTag("Kitchen");

    const task = await turned([garden.tag.id, kitchen.tag.id]);

    expect(task.projectId).toBe(kitchen.project.id);
    expect(task.tagIds).toContain(kitchen.tag.id);
    expect(task.tagIds).not.toContain(garden.tag.id);
  });

  it("stays outside every project when the note has no project's tag", async () => {
    await projectWithTag("Garden");
    const spring = await label("spring");

    const task = await turned([spring.id]);

    expect(task.projectId).toBeNull();
    expect(task.tagIds).toContain(spring.id);
  });
});
