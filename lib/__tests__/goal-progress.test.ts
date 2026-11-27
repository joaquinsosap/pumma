// Goal progress is the number on every goal card and the "roll up" the app
// promises: projects and habits underneath a goal become one percentage.
// These pin the arithmetic — averages of averages, the archived exclusion,
// and the streak-to-target conversion with its cap and floor.
import { describe, expect, it } from "vitest";
import {
  computeGoalProgress,
  goalHasLinks,
  habitStreakProgress,
  tagGoalProgress,
} from "@/lib/goal-sync";
import type { Habit, HabitEntry, Project, Task } from "@/lib/schemas";
import { addDays, iso } from "@/lib/date";

// Complete literals spread with overrides, matching the house style in
// task-filters.test.ts: a partial cast keeps compiling until someone adds a
// required field, and then fails everywhere at once for no real reason.
const project = (id: string, goalId: string | null): Project =>
  ({
    id,
    userId: "u",
    title: id,
    description: "",
    color: "#000",
    progress: 0,
    label: "",
    goalId,
    tagIds: [],
    lifeArea: "personal",
    order: 0,
    createdAt: "2026-01-01",
    updatedAt: null,
    ticketUrl: null,
  }) as Project;

let seq = 0;
const task = (projectId: string, status: "todo" | "done"): Task =>
  ({
    id: `t${seq++}`,
    userId: "u",
    title: "t",
    description: "",
    subtasks: [],
    tagIds: [],
    priority: "med",
    status,
    due: null,
    projectId,
    goalId: null,
    lifeArea: "personal",
    order: 0,
    createdAt: "2026-01-01",
    completedAt: null,
    timeSpentSec: 0,
    timerStartedAt: null,
    updatedAt: null,
    ticketUrl: null,
  }) as Task;

const habit = (
  id: string,
  goalIds: string[],
  over: Partial<Habit> = {},
): Habit =>
  ({
    id,
    userId: "u",
    name: id,
    color: "#000",
    frequency: { type: "daily", target: 1 },
    order: 0,
    archived: false,
    goalIds,
    goalTargetStreak: null,
    tagIds: [],
    lifeArea: "personal",
    createdAt: "2026-01-01",
    ...over,
  }) as Habit;

/** N consecutive days of entries ending today, so streakOf sees a live run. */
// Dated with the app's own helper, not toISOString().
//
// toISOString() is the UTC date. The code under test counts streaks from
// iso(), which is the user's date. Those disagree for the hours between one
// midnight and the other, so a helper built on UTC seeded a "tomorrow" entry
// that the streak correctly refused to count, and the suite failed every
// evening from 21:00 in a UTC-3 zone. The test was wrong, not the streak.
const run = (habitId: string, days: number): HabitEntry[] =>
  Array.from(
    { length: days },
    (_, i) =>
      ({
        id: `${habitId}-${i}`,
        habitId,
        date: iso(addDays(-i)),
      }) as HabitEntry,
  );

describe("computeGoalProgress", () => {
  it("is null with nothing linked — no links means no number, not zero", () => {
    expect(computeGoalProgress("g", [], [], [], [])).toBeNull();
  });

  it("averages linked projects by their task completion", () => {
    const projects = [project("p1", "g"), project("p2", "g")];
    const tasks = [
      task("p1", "done"),
      task("p1", "done"), // p1: 100%
      task("p2", "done"),
      task("p2", "todo"), // p2: 50%
    ];
    expect(computeGoalProgress("g", projects, [], [], tasks)).toBe(75);
  });

  it("ignores archived habits entirely", () => {
    const habits = [
      habit("h1", ["g"], { goalTargetStreak: 10 }),
      habit("h2", ["g"], { archived: true, goalTargetStreak: 10 }),
    ];
    // h1 has a 5-day streak toward 10 → 50. h2 (archived, no entries) would
    // drag the average to 25 if it were counted.
    expect(computeGoalProgress("g", [], habits, run("h1", 5), [])).toBe(50);
  });

  it("weighs the project half and the habit half equally", () => {
    const projects = [project("p1", "g")];
    const tasks = [task("p1", "done")]; // projects half: 100
    const habits = [habit("h1", ["g"], { goalTargetStreak: 10 })];
    // habits half: 5/10 → 50. (100 + 50) / 2 = 75.
    expect(
      computeGoalProgress("g", projects, habits, run("h1", 5), tasks),
    ).toBe(75);
  });
});

describe("habitStreakProgress", () => {
  it("caps at 100 once the streak passes the target", () => {
    const { progress } = habitStreakProgress("h", run("h", 15), 10);
    expect(progress).toBe(100);
  });

  it("survives a zero target by flooring it to one", () => {
    const { target, progress } = habitStreakProgress("h", run("h", 3), 0);
    // 0 falls back to the default target rather than dividing by zero.
    expect(target).toBeGreaterThan(0);
    expect(Number.isFinite(progress)).toBe(true);
  });
});

describe("a goal that follows tags", () => {
  const tagged = (tagIds: string[], status: "todo" | "done") => ({
    ...task("", status),
    projectId: null,
    tagIds,
  });

  it("is the share of tasks with one of its tags that are done", () => {
    const tasks = [
      tagged(["war"], "done"),
      tagged(["war"], "todo"),
      tagged(["war", "rob"], "done"),
      tagged(["rob"], "todo"),
      tagged(["other"], "done"),
    ];
    expect(tagGoalProgress(["war"], tasks)).toEqual({
      done: 2,
      total: 3,
      progress: 67,
    });
    // A task carrying two followed tags counts once.
    expect(tagGoalProgress(["war", "rob"], tasks)).toEqual({
      done: 2,
      total: 4,
      progress: 50,
    });
  });

  it("is 0% while nothing carries the tag, not empty", () => {
    expect(tagGoalProgress(["war"], [])).toEqual({ done: 0, total: 0, progress: 0 });
    expect(computeGoalProgress("g", [], [], [], [], ["war"])).toBe(0);
  });

  it("averages with the goal's projects like any other part", () => {
    const p = project("p1", "g");
    const tasks = [
      task("p1", "done"),
      task("p1", "done"),
      tagged(["war"], "done"),
      tagged(["war"], "todo"),
    ];
    // Project 100%, tag 50%.
    expect(computeGoalProgress("g", [p], [], [], tasks, ["war"])).toBe(75);
  });

  it("counts as a link, so the goal's progress is computed, not typed", () => {
    expect(goalHasLinks("g", [], [], ["war"])).toBe(true);
    expect(goalHasLinks("g", [], [])).toBe(false);
  });
});
