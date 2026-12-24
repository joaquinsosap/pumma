import { describe, it, expect } from "vitest";
import { dailyReport, showEdition } from "@/lib/daily";
type Input = Parameters<typeof dailyReport>[0];
const today = "2026-12-17";
const task: Input["tasks"][number] = {
  id: "t",
  title: "Send invoice",
  status: "todo",
  due: today,
  priority: "high",
  completedAt: null,
  ticketUrl: null,
};
const habit: Input["habits"][number] = {
  id: "h",
  name: "Run",
  createdAt: "2026-10-01",
  archived: false,
  frequency: { type: "daily", target: 1 },
};
const memo: Input["notes"][number] = {
  id: "n",
  title: "Daily brief " + today,
  updatedAt: today,
  body: "First call",
  pinned: true,
};
const report = (over: Partial<Input>) =>
  dailyReport({
    today,
    timezone: "America/Montevideo",
    weekStart: "mon",
    tasks: [],
    habitEntries: [],
    habits: [],
    notes: [],
    ...over,
  });
describe("The Daily", () => {
  it("auto opens once, after onboarding, without intercepting deep links or disabled accounts", () => {
    expect(showEdition(today, undefined, { life: "work" }, true)).toBe(true);
    expect(showEdition(today, today, {}, true)).toBe(false);
    expect(showEdition(today, "off", {}, true)).toBe(false);
    expect(showEdition(today, "2026-12-16", { day: today }, true)).toBe(false);
    expect(showEdition(today, undefined, {}, false)).toBe(false);
  });
  it("separates today, overdue and undated tasks and leaves future work alone", () => {
    const r = report({
      tasks: [
        task,
        { ...task, id: "l", due: "2026-12-16T11:00" },
        { ...task, id: "later", due: "2026-12-19" },
        { ...task, id: "b", due: null },
      ],
    });
    expect(
      [r.plan, r.late, r.backlog].map((list) => list.map((t) => t.id)),
    ).toEqual([["t"], ["l"], ["b"]]);
  });
  it("puts work on every day it runs, and calls it late once its days are over", () => {
    const run = { ...task, due: null, start: "2026-12-15" };
    const r = report({
      tasks: [
        { ...run, id: "running", end: "2026-12-19" },
        { ...run, id: "over", end: "2026-12-16" },
        { ...run, id: "ahead", start: "2026-12-18", end: "2026-12-19" },
      ],
    });
    expect(
      [r.plan, r.late, r.backlog].map((list) => list.map((t) => t.id)),
    ).toEqual([["running"], ["over"], []]);
  });
  it("counts completions by local day, not deadline, excluding reopened tasks", () => {
    const t = { ...task, completedAt: "2026-12-17T00:30:00Z" };
    const r = report({
      tasks: [
        { ...t, status: "done", due: null },
        { ...t, id: "reopened" },
      ],
    });
    expect(r.completed).toHaveLength(1);
    expect(r.week.map((d) => d.count)).toEqual([0, 0, 0, 0, 0, 0, 1]);
  });
  it("excludes off days, new habits and archived habits from misses, and counts scheduled streaks", () => {
    const r = report({
      habits: [
        habit,
        { ...habit, id: "a", archived: true },
        { ...habit, id: "b", createdAt: today },
        {
          ...habit,
          id: "c",
          frequency: { type: "daily", target: 1, days: [4] },
        },
      ],
      habitEntries: [{ date: "2026-12-10", habitId: "c", done: true }],
    });
    expect(r.missed).toEqual(["Run"]);
    expect(r.habits.at(-1)?.streak).toBe(1);
  });
  it("weekly and monthly checks use the actual calendar period and count duplicate entries once", () => {
    const r = report({
      today: "2026-03-01",
      habits: ["weekly", "monthly"].map((type) => ({
        ...habit,
        createdAt: "2025-01-01",
        id: type,
        frequency: { type, target: 1 },
      })),
      habitEntries: ["2026-02-25", "2026-02-27"].map((date) => ({
        date,
        habitId: "weekly",
        done: true,
      })),
    });
    expect(r.habits[0]).toMatchObject({
      start: "2026-02-23",
      end: "2026-03-01",
      streak: 1,
      done: true,
    });
    expect(r.habits[1]).toMatchObject({
      start: "2026-03-01",
      end: "2026-03-31",
      done: false,
    });
  });
  it("never shows a hidden note even if pinned and named for this issue", () => {
    expect(report({ notes: [{ ...memo, hidden: true }] })).toMatchObject({
      brief: null,
      notes: [],
    });
    expect(report({ notes: [memo] }).brief?.text).toBe("First call");
  });
});
