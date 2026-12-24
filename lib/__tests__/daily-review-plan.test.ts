import { describe, expect, it } from "vitest";
import {
  countPlan,
  followPlan,
  startPlan,
  type PlanTask,
} from "@/lib/daily-review/plan";

const TZ = "America/Montevideo";
const DAY = "2026-12-21";
// 00:05 in Montevideo.
const MIDNIGHT = "2026-12-21T03:05:00.000Z";

const base: PlanTask = {
  id: "t",
  due: DAY,
  status: "todo",
  completedAt: null,
  updatedAt: "2026-12-18T15:00:00.000Z",
};
const task = (id: string, over: Partial<PlanTask> = {}): PlanTask => ({
  ...base,
  id,
  ...over,
});
const start = (tasks: PlanTask[], now = MIDNIGHT) =>
  startPlan(tasks, DAY, now, TZ);
const follow = (plan: ReturnType<typeof startPlan>, tasks: PlanTask[]) =>
  followPlan(plan, tasks, DAY, TZ);

describe("the plan a day begins with", () => {
  it("holds what is due that day, with its time, and nothing else", () => {
    const plan = start([
      task("today"),
      task("timed", { due: `${DAY}T14:00` }),
      task("late", { due: "2026-12-20" }),
      task("next", { due: "2026-12-22" }),
      task("undated", { due: null }),
    ]);
    expect(plan.tasks.map((t) => [t.taskId, t.due])).toEqual([
      ["today", DAY],
      ["timed", `${DAY}T14:00`],
    ]);
  });

  it("holds what was being worked on that day", () => {
    const plan = start([
      task("running", { due: null, start: "2026-12-20", end: "2026-12-22" }),
      task("ahead", { due: null, start: "2026-12-22", end: "2026-12-23" }),
    ]);
    expect(plan.tasks.map((t) => t.taskId)).toEqual(["running"]);
  });

  it("leaves out what was already finished before the day", () => {
    const plan = start([
      task("early", { status: "done", completedAt: "2026-12-19" }),
    ]);
    expect(plan.tasks).toEqual([]);
  });

  it("is whole when nothing was written yet that day", () => {
    expect(start([task("a")]).whole).toBe(true);
  });

  it("is not whole once a task was written that day, by the clock on the wall", () => {
    // 23:30 the evening before in Montevideo, already the 21st in UTC.
    const before = task("a", { updatedAt: "2026-12-21T02:30:00.000Z" });
    const after = task("a", { updatedAt: "2026-12-21T03:01:00.000Z" });
    expect(start([before]).whole).toBe(true);
    expect(start([after]).whole).toBe(false);
  });

  it("is never whole when it is made after the day, as on the first day of use", () => {
    expect(start([task("a")], "2026-12-22T11:00:00.000Z").whole).toBe(false);
  });

  it("can be empty, and that is a plan too", () => {
    const plan = start([task("undated", { due: null })]);
    expect(plan.whole).toBe(true);
    expect(countPlan(plan)).toEqual({
      planned: 0,
      later: 0,
      done: 0,
      moved: 0,
      gone: 0,
      open: 0,
    });
  });
});

describe("the plan as the day goes", () => {
  const plan = start([task("a"), task("b"), task("c"), task("d")]);

  it("is the same plan while nothing happens, so nothing is written", () => {
    expect(follow(plan, [task("a"), task("b"), task("c"), task("d")])).toBe(
      plan,
    );
  });

  it("knows finished, moved, taken off the calendar and deleted apart", () => {
    const after = follow(plan, [
      task("a", { status: "done", completedAt: DAY }),
      task("b", { due: "2026-12-24T09:00" }),
      task("c", { due: null }),
    ]);
    expect(after.tasks.map((t) => [t.taskId, t.now, t.movedTo])).toEqual([
      ["a", "done", null],
      ["b", "moved", "2026-12-24T09:00"],
      ["c", "moved", null],
      ["d", "gone", null],
    ]);
  });

  it("keeps the date a moved task was planned with", () => {
    const after = follow(plan, [task("a", { due: "2026-12-30" })]);
    expect(after.tasks[0].due).toBe(DAY);
  });

  it("takes on what was added during the day, and says it came later", () => {
    const after = follow(plan, [
      task("a"),
      task("b"),
      task("c"),
      task("d"),
      task("late add"),
      task("added and done", { status: "done", completedAt: DAY }),
    ]);
    expect(countPlan(after)).toMatchObject({ planned: 4, later: 2, done: 1 });
  });

  it("counts a task finished late as done while its date is still that day", () => {
    const after = follow(plan, [
      task("a", { status: "done", completedAt: "2026-12-22" }),
    ]);
    expect(after.tasks[0].now).toBe("done");
  });

  it("counts a task moved first and finished on its new day as moved", () => {
    const after = follow(plan, [
      task("a", {
        due: "2026-12-22",
        status: "done",
        completedAt: "2026-12-22",
      }),
    ]);
    expect(after.tasks[0]).toMatchObject({
      now: "moved",
      movedTo: "2026-12-22",
    });
  });

  it("counts a finished task as finished after it is deleted", () => {
    const done = follow(plan, [
      task("a", { status: "done", completedAt: DAY }),
      task("b"),
      task("c"),
      task("d"),
    ]);
    expect(follow(done, [task("b"), task("c"), task("d")]).tasks[0].now).toBe(
      "done",
    );
  });

  it("opens a task again when it is unticked", () => {
    const done = follow(plan, [
      task("a", { status: "done", completedAt: DAY }),
    ]);
    expect(follow(done, [task("a")]).tasks[0].now).toBe("open");
  });

  it("stays whole or partial for good, whatever happens later", () => {
    const partial = start([task("a", { updatedAt: MIDNIGHT })]);
    expect(follow(partial, [task("a", { due: null })]).whole).toBe(false);
    expect(follow(plan, []).whole).toBe(true);
  });
});
