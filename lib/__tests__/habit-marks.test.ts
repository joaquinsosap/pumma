import { describe, expect, it } from "vitest";
import { lastSevenDays, withHabitMark, type HabitMark } from "@/lib/habit-marks";
import type { HabitEntry } from "@/lib/schemas";

const entry: HabitEntry = {
  id: "e1",
  userId: "u1",
  habitId: "read",
  date: "2026-08-12",
  done: true,
};
const day: HabitMark = {
  habitId: "read",
  start: "2026-08-11",
  end: "2026-08-11",
  markDate: "2026-08-11",
  done: true,
};
const dates = (entries: HabitEntry[]) => entries.map((e) => `${e.habitId} ${e.date}`).sort();

describe("withHabitMark", () => {
  it("ticks a past day and leaves the other days alone", () => {
    expect(dates(withHabitMark([entry], day))).toEqual(["read 2026-08-11", "read 2026-08-12"]);
  });

  it("unticks only that day of that habit", () => {
    const entries = [
      entry,
      { ...entry, id: "e2", date: "2026-08-11" },
      { ...entry, id: "e3", habitId: "run", date: "2026-08-11" },
    ];
    expect(dates(withHabitMark(entries, { ...day, done: false }))).toEqual([
      "read 2026-08-12",
      "run 2026-08-11",
    ]);
  });

  it("adds nothing to a period that is done already", () => {
    const week = { ...day, start: "2026-08-10", end: "2026-08-16", markDate: "2026-08-14" };
    expect(withHabitMark([entry], week)).toEqual([entry]);
  });

  it("clears a whole week, whichever day of it was marked", () => {
    const entries = [entry, { ...entry, id: "e2", date: "2026-08-15" }];
    const week = { ...day, start: "2026-08-10", end: "2026-08-16", done: false };
    expect(withHabitMark(entries, week)).toEqual([]);
  });

  it("keeps two presses made one after the other", () => {
    const next = { ...day, start: "2026-08-10", end: "2026-08-10", markDate: "2026-08-10" };
    expect(dates(withHabitMark(withHabitMark([entry], day), next))).toEqual([
      "read 2026-08-10",
      "read 2026-08-11",
      "read 2026-08-12",
    ]);
  });
});

describe("lastSevenDays", () => {
  it("ends on today, whatever day the week starts on", () => {
    // 2026-08-12 is a Wednesday.
    const days = lastSevenDays("2026-08-12", "America/Montevideo");
    expect(days.map((d) => d.date)).toEqual([
      "2026-08-06",
      "2026-08-07",
      "2026-08-08",
      "2026-08-09",
      "2026-08-10",
      "2026-08-11",
      "2026-08-12",
    ]);
    expect(days.map((d) => d.letter).join("")).toBe("TFSSMTW");
    expect(days[6]!.weekday).toBe("Wednesday");
  });

  it("goes back over the end of a month and a year", () => {
    expect(lastSevenDays("2027-01-02", "Asia/Tokyo")[0]!.date).toBe("2026-12-27");
  });

  it("skips no day when the clocks change", () => {
    // Clocks went forward on 2026-03-29 in Madrid.
    const days = lastSevenDays("2026-04-01", "Europe/Madrid").map((d) => d.date);
    expect(new Set(days).size).toBe(7);
    expect(days[3]).toBe("2026-03-29");
  });
});
