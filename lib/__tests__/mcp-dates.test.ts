// Dates through the MCP: one task, a project, and many old tasks at once.
import { beforeEach, describe, expect, it } from "vitest";
import type * as z from "zod/v4";
import { getSettings } from "@/lib/db/memory/settings";
import { getProject } from "@/lib/db/projects";
import { getTask, insertTask } from "@/lib/db/tasks";
import { MCP_SCOPE } from "@/lib/mcp/config";
import { runTool, type McpToolDef } from "@/lib/mcp/registry";
import { listTasksTool } from "@/lib/mcp/tools/read";
import {
  createProject,
  createTask,
  setTaskDates,
  updateProject,
  updateTask,
} from "@/lib/mcp/tools/write";
import type { Project, Task } from "@/lib/schemas";
import { getCurrentUserId } from "@/lib/store/memory";
import {
  account,
  letIn,
  projectOf,
  taskOf,
  type Account,
} from "./sharing-fixture";

let me: Account;
let project: Project;

async function run<S extends z.ZodType>(
  tool: McpToolDef<S>,
  input: z.input<S>,
  who = me,
) {
  const settings = (await getSettings(getCurrentUserId()))!;
  const res = await runTool(tool, {
    userId: who.id,
    clientId: "test-client",
    scopes: new Set([MCP_SCOPE.read, MCP_SCOPE.write]),
    settings: {
      ...settings,
      userId: who.id,
      mcp: { ...settings.mcp, enabled: true, allowDelete: false },
    },
    timeZone: "UTC",
  })(tool.inputSchema.parse(input));
  if ("isError" in res) throw new Error(res.content[0].text);
  return res.structuredContent!.result as Record<string, unknown>;
}

const put = (over: Partial<Task> & { title: string }) =>
  insertTask(taskOf(me, over));
const datesOf = async (id: string) => {
  const { start, end, due, completedAt } = (await getTask(me.id, id))!;
  return { start: start ?? null, end: end ?? null, due, completedAt };
};

beforeEach(async () => {
  me = await account("Joa");
  project = await projectOf(me, "Side app");
});

describe("one task", () => {
  it("is made with the three of them, hours and all", async () => {
    const made = await run(createTask, {
      title: "Login",
      start: "2026-12-28T09:00",
      end: "2026-12-30",
      due: "2027-01-05",
    });
    const id = String(
      (made.entity as { id: string } | undefined)?.id ?? made.id,
    );
    expect(await datesOf(id)).toMatchObject({
      start: "2026-12-28T09:00",
      end: "2026-12-30",
      due: "2027-01-05",
    });
  });

  it("gets one changed, or taken off, and keeps the others", async () => {
    const { id } = await put({
      title: "Login",
      start: "2026-12-28",
      end: "2026-12-30",
      due: "2027-01-05",
    });
    await run(updateTask, { id, end: "2026-12-31" });
    expect(await datesOf(id)).toMatchObject({
      start: "2026-12-28",
      end: "2026-12-31",
      due: "2027-01-05",
    });
    await run(updateTask, { id, due: null });
    expect(await datesOf(id)).toMatchObject({
      start: "2026-12-28",
      end: "2026-12-31",
      due: null,
    });
  });

  it("is refused with an end before its start", async () => {
    const task = await put({ title: "Login", due: "2027-01-05" });
    await run(updateTask, {
      id: task.id,
      start: "2026-12-30",
      end: "2026-12-28",
    }).catch(() => {});
    expect(await datesOf(task.id)).toMatchObject({ start: null, end: null });
  });

  it("is listed on each day it is worked on", async () => {
    await put({ title: "Login", start: "2026-12-28", end: "2026-12-30" });
    const on = async (day: string) =>
      ((await run(listTasksTool, { on: day })).tasks as Task[]).map(
        (t) => t.title,
      );
    expect(await on("2026-12-29")).toContain("Login");
    expect(await on("2026-12-31")).not.toContain("Login");
  });
});

describe("a project", () => {
  it("takes a start and a due date, and gives them back up", async () => {
    await run(updateProject, {
      id: project.id,
      start: "2026-12-01",
      due: "2027-01-15",
    });
    expect(await getProject(me.id, project.id)).toMatchObject({
      start: "2026-12-01",
      due: "2027-01-15",
    });
    await run(updateProject, { id: project.id, due: null });
    expect(await getProject(me.id, project.id)).toMatchObject({
      start: "2026-12-01",
      due: null,
    });
  });

  it("can be made with them", async () => {
    const made = await run(createProject, { title: "Shop", due: "2027-02-01" });
    const id = String(
      (made.entity as { id: string } | undefined)?.id ?? made.id,
    );
    expect((await getProject(me.id, id))?.due).toBe("2027-02-01");
  });
});

describe("many tasks at once", () => {
  it("says what each had, so the same call can put it back", async () => {
    const done = await put({
      title: "Old one",
      status: "done",
      completedAt: "2026-10-20",
      due: "2026-10-10",
    });
    const res = await run(setTaskDates, {
      tasks: [
        {
          id: done.id,
          start: "2026-10-02",
          end: "2026-10-04",
          finished: "2026-10-04",
        },
      ],
    });
    expect(await datesOf(done.id)).toEqual({
      start: "2026-10-02",
      end: "2026-10-04",
      due: "2026-10-10",
      completedAt: "2026-10-04",
    });
    const [{ id, before }] = res.saved as { id: string; before: object }[];
    await run(setTaskDates, { tasks: [{ id, ...before }] });
    expect(await datesOf(done.id)).toEqual({
      start: null,
      end: null,
      due: "2026-10-10",
      completedAt: "2026-10-20",
    });
  });

  it("saves the good ones and says why it left the others", async () => {
    const open = await put({ title: "Open" });
    const fine = await put({ title: "Fine" });
    const res = await run(setTaskDates, {
      tasks: [
        { id: open.id, finished: "2026-10-04" },
        { id: "f".repeat(24), start: "2026-10-04" },
        { id: fine.id, start: "2026-10-04" },
      ],
    });
    expect((res.saved as { id: string }[]).map((s) => s.id)).toEqual([fine.id]);
    expect((res.left as { id: string }[]).map((l) => l.id)).toEqual([
      open.id,
      "f".repeat(24),
    ]);
    expect((await datesOf(open.id)).completedAt).toBeNull();
  });

  it("leaves a shared task alone for somebody who can only look", async () => {
    const ana = await account("Ana");
    await letIn(me, project, ana, "viewer");
    const task = await insertTask({
      ...taskOf(me, { title: "Shared" }),
      projectId: project.id,
    });
    const res = await run(
      setTaskDates,
      { tasks: [{ id: task.id, start: "2026-10-04" }] },
      ana,
    );
    expect(res.saved).toEqual([]);
    expect((await datesOf(task.id)).start).toBeNull();
  });
});
