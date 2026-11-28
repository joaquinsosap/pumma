import { describe, it, expect } from "vitest";
import { dayHabitSummary, dayTaskSummary, pendingTasks } from "@/lib/home-lists";
import type { Habit, HabitEntry, Project, Task } from "@/lib/schemas";

function task(over: Partial<Task> & { id: string }): Task {
  return {
    userId: "u",
    title: over.id,
    description: "",
    subtasks: [],
    tagIds: [],
    priority: "med",
    status: "todo",
    due: null,
    projectId: null,
    goalId: null,
    lifeArea: "personal",
    order: 0,
    createdAt: "2026-11-01T10:00:00.000Z",
    completedAt: null,
    timeSpentSec: 0,
    timerStartedAt: null,
    updatedAt: null,
    ticketUrl: null,
    ...over,
  };
}

function project(over: Partial<Project> & { id: string; title: string }): Project {
  return {
    userId: "u",
    description: "",
    color: "oklch(0.6 0.1 200)",
    progress: 0,
    label: "",
    goalId: null,
    tagIds: [],
    lifeArea: "personal",
    order: 0,
    createdAt: "2026-01-01",
    updatedAt: null,
    ticketUrl: null,
    ...over,
  };
}

function habit(over: Partial<Habit> & { id: string }): Habit {
  return {
    userId: "u",
    name: over.id,
    color: "#000",
    frequency: { type: "daily", target: 1 },
    order: 0,
    archived: false,
    goalIds: [],
    goalTargetStreak: null,
    tagIds: [],
    lifeArea: "personal",
    createdAt: "2026-01-01",
    ...over,
  };
}

const entry = (habitId: string, date: string, done = true): HabitEntry => ({
  id: `${habitId}-${date}`,
  userId: "u",
  habitId,
  date,
  done,
});

const projects = [
  project({ id: "game", title: "Farmer to Warlord" }),
  project({ id: "personal", title: "Personal" }),
  project({ id: "work", title: "Work" }),
];

describe("pendingTasks", () => {
  it("puts what you are on first, from any project and with any date", () => {
    const list = pendingTasks(
      [
        task({ id: "jotted" }),
        task({ id: "on-it", status: "doing", projectId: "game", due: "2026-12-01" }),
      ],
      projects,
    );
    expect(list.map((t) => t.id)).toEqual(["on-it", "jotted"]);
  });

  it("keeps loose undated tasks, including Personal and Work, newest first", () => {
    const list = pendingTasks(
      [
        task({ id: "old", createdAt: "2026-11-01T08:00:00.000Z" }),
        task({ id: "in-personal", projectId: "personal", createdAt: "2026-11-20T08:00:00.000Z" }),
        task({ id: "in-work", projectId: "work", createdAt: "2026-11-10T08:00:00.000Z" }),
      ],
      projects,
    );
    expect(list.map((t) => t.id)).toEqual(["in-personal", "in-work", "old"]);
  });

  it("puts the later of two tasks jotted the same day first", () => {
    const list = pendingTasks(
      [
        task({ id: "morning", createdAt: "2026-11-28", order: -100 }),
        task({ id: "evening", createdAt: "2026-11-28", order: -200 }),
      ],
      projects,
    );
    expect(list.map((t) => t.id)).toEqual(["evening", "morning"]);
  });

  it("leaves a real project's backlog on its board", () => {
    const list = pendingTasks([task({ id: "backlog", projectId: "game" })], projects);
    expect(list).toEqual([]);
  });

  it("treats a task whose project is gone as loose", () => {
    const list = pendingTasks([task({ id: "orphan", projectId: "deleted" })], projects);
    expect(list.map((t) => t.id)).toEqual(["orphan"]);
  });

  it("keeps a task in a project the view hides on that project's board", () => {
    const inView = [project({ id: "personal", title: "Personal" })];
    const list = pendingTasks(
      [task({ id: "hidden-board", projectId: "game" })],
      inView,
      ["personal", "game"],
    );
    expect(list).toEqual([]);
  });

  it("leaves out dated and finished tasks", () => {
    const list = pendingTasks(
      [
        task({ id: "dated", due: "2026-11-30" }),
        task({ id: "finished", status: "done" }),
      ],
      projects,
    );
    expect(list).toEqual([]);
  });
});

describe("dayTaskSummary and dayHabitSummary", () => {
  const day = "2026-11-27"; // a Friday

  it("counts what was finished that day, whatever it was due", () => {
    const s = dayTaskSummary(
      [
        task({ id: "early", status: "done", completedAt: day, due: "2026-11-30" }),
        task({ id: "late", status: "done", completedAt: day, due: "2026-11-20" }),
        task({ id: "undated", status: "done", completedAt: day }),
        task({ id: "other-day", status: "done", completedAt: "2026-11-28" }),
      ],
      day,
    );
    expect(s.done.map((t) => t.id).sort()).toEqual(["early", "late", "undated"]);
  });

  it("lists what was due that day and is still open", () => {
    const s = dayTaskSummary(
      [
        task({ id: "open", due: day }),
        task({ id: "doing", status: "doing", due: `${day}T15:00` }),
        task({ id: "closed", status: "done", due: day, completedAt: day }),
      ],
      day,
    );
    expect(s.leftOpen.map((t) => t.id).sort()).toEqual(["doing", "open"]);
  });

  it("counts a daily habit kept only by a done entry on that day", () => {
    const s = dayHabitSummary(
      [habit({ id: "read" }), habit({ id: "run" }), habit({ id: "stretch" })],
      [entry("read", day), entry("run", day, false), entry("stretch", "2026-11-26")],
      day,
    );
    expect([s.kept, s.due]).toEqual([1, 3]);
  });

  it("counts a habit made later when it was ticked for that day anyway", () => {
    const s = dayHabitSummary(
      [habit({ id: "backfilled", createdAt: "2026-11-28" })],
      [entry("backfilled", day)],
      day,
    );
    expect([s.kept, s.due]).toEqual([1, 1]);
  });

  it("does not hold a habit against a day it was not due", () => {
    const s = dayHabitSummary(
      [
        habit({ id: "weekly", frequency: { type: "weekly", target: 1 } }),
        habit({ id: "weekends", frequency: { type: "daily", target: 1, days: [0, 6] } }),
        habit({ id: "newer", createdAt: "2026-11-28" }),
        habit({ id: "archived", archived: true }),
        habit({ id: "weekdays", frequency: { type: "daily", target: 1, days: [1, 2, 3, 4, 5] } }),
      ],
      [],
      day,
    );
    expect(s.due).toBe(1);
  });
});
