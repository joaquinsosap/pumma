// "#personal" or "#work" typed in the capture bar files into the Personal or Work project; the view's own life tag never does.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(),
}));

import { createFromOmni } from "@/lib/actions/tasks";
import { insertProject } from "@/lib/db/memory/projects";
import { ensureLifeTags, insertTag } from "@/lib/db/memory/tags";
import { getCurrentUserId, getStore, resetStore } from "@/lib/store/memory";

const userId = getCurrentUserId();
const COLOR = "oklch(0.6 0.13 155)";

const project = (title: string, lifeArea: "personal" | "work") =>
  insertProject({
    userId,
    title,
    description: "",
    color: COLOR,
    progress: 0,
    label: "0/0",
    goalId: null,
    tagIds: [],
    lifeArea,
    createdAt: "2026-11-26",
  });

const taskNamed = (title: string) =>
  getStore().tasks.find((t) => t.title === title)!;

describe("Personal and Work projects in the capture bar", () => {
  beforeEach(async () => {
    resetStore();
    await ensureLifeTags(userId);
  });

  it("#personal typed files the task into the Personal project", async () => {
    const personal = await project("Personal", "personal");
    await project("Work", "work");

    await createFromOmni({
      text: "call the bank #personal",
      type: "task",
      lifeView: "work",
    });

    const task = taskNamed("call the bank");
    expect(task.projectId).toBe(personal.id);
    expect(task.lifeArea).toBe("personal");
  });

  it("the view's own life tag files nothing", async () => {
    await project("Personal", "personal");

    await createFromOmni({
      text: "buy milk",
      type: "task",
      lifeView: "personal",
    });

    expect(taskNamed("buy milk").projectId).toBeNull();
  });

  it("a project tag typed with it wins", async () => {
    await project("Personal", "personal");
    const web = await project("Website", "personal");
    await insertTag(userId, "website", {
      projectId: web.id,
      isProjectPrimary: true,
      color: COLOR,
    });

    await createFromOmni({
      text: "fix the footer #personal #website",
      type: "task",
    });

    expect(taskNamed("fix the footer").projectId).toBe(web.id);
  });

  it("with no Personal project, #personal only tags", async () => {
    await createFromOmni({ text: "stretch #personal", type: "task" });

    expect(taskNamed("stretch").projectId).toBeNull();
  });
});
