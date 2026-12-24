// Dates saved from the task window, the bulk panel and the project's panel.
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

import { updateProjectDetail } from "@/lib/actions/projects";
import {
  bulkUpdateTasks,
  createFromOmni,
  moveTaskStatus,
  updateTaskDetail,
} from "@/lib/actions/tasks";
import { getProject } from "@/lib/db/projects";
import { getTask, insertTask, listTasks } from "@/lib/db/tasks";
import type { Task } from "@/lib/schemas";
import { userToday } from "@/lib/timezone-server";
import { account, projectOf, taskOf, type Account } from "./sharing-fixture";

let me: Account;
beforeEach(async () => {
  me = await account("Joa");
  session.userId = me.id;
});

const put = (over: Partial<Task> = {}) =>
  insertTask(taskOf(me, { title: "Login", ...over }));
const datesOf = async (id: string) => {
  const { start, end, due } = (await getTask(me.id, id))!;
  return [start ?? null, end ?? null, due];
};

describe("the task window", () => {
  it("saves each date alone, and an hour onto its day", async () => {
    const { id } = await put({ due: "2027-01-05" });
    await updateTaskDetail({ id, startDate: "2026-12-28" });
    await updateTaskDetail({ id, startTime: "09:30" });
    await updateTaskDetail({ id, endDate: "2026-12-30" });
    expect(await datesOf(id)).toEqual([
      "2026-12-28T09:30",
      "2026-12-30",
      "2027-01-05",
    ]);
    await updateTaskDetail({ id, due: null });
    expect(await datesOf(id)).toEqual(["2026-12-28T09:30", "2026-12-30", null]);
  });

  it("moves the days of work together and leaves the due date", async () => {
    const { id } = await put({
      start: "2026-12-28",
      end: "2026-12-30",
      due: "2027-01-05",
    });
    await updateTaskDetail({ id, day: "2026-12-31" });
    expect(await datesOf(id)).toEqual([
      "2026-12-31",
      "2027-01-02",
      "2027-01-05",
    ]);
  });
});

describe("a task on its way", () => {
  it("starts the day it goes to Doing, once", async () => {
    const { today } = await userToday();
    const { id } = await put();
    await moveTaskStatus(id, "doing");
    expect((await datesOf(id))[0]?.slice(0, 10)).toBe(today);
    const early = await put({ start: "2026-12-01" });
    await moveTaskStatus(early.id, "doing");
    expect((await datesOf(early.id))[0]).toBe("2026-12-01");
  });
});

describe("many tasks at once", () => {
  it("changes only the date that was set", async () => {
    const a = await put({ due: "2027-01-05" });
    const b = await put({ start: "2026-12-01", due: null });
    await bulkUpdateTasks({ ids: [a.id, b.id], start: "2026-12-28" });
    expect(await datesOf(a.id)).toEqual(["2026-12-28", null, "2027-01-05"]);
    expect(await datesOf(b.id)).toEqual(["2026-12-28", null, null]);
  });
});

describe("the bar", () => {
  it("gives a task its days of work and no due date nobody typed", async () => {
    await createFromOmni({
      type: "task",
      text: "Paint the wall from 2027-01-04 to 2027-01-08",
    });
    const made = (await listTasks(me.id)).find((t) =>
      t.title.startsWith("Paint"),
    )!;
    expect(await datesOf(made.id)).toEqual(["2027-01-04", "2027-01-08", null]);
  });
});

describe("a project", () => {
  it("keeps the date just picked when the two cross", async () => {
    const { id } = await projectOf(me, "Side app");
    await updateProjectDetail({ id, start: "2026-12-10", due: "2027-01-10" });
    await updateProjectDetail({ id, due: "2026-12-05" });
    expect(await getProject(me.id, id)).toMatchObject({
      start: "2026-12-05",
      due: "2026-12-05",
    });
    await updateProjectDetail({ id, start: null });
    expect(await getProject(me.id, id)).toMatchObject({
      start: null,
      due: "2026-12-05",
    });
  });
});
