import { describe, expect, it } from "vitest";
import {
  barOf,
  dateOf,
  datesSaid,
  daysLate,
  hoursOn,
  inOrder,
  isLate,
  isOn,
  movedTo,
  planOf,
  projectSaid,
  setDate,
  statusDates,
  type DatedTask,
} from "@/lib/task-dates";

const today = "2026-12-24";
const task = (over: Partial<DatedTask> = {}): DatedTask => ({
  status: "todo",
  due: null,
  start: null,
  end: null,
  completedAt: null,
  ...over,
});

describe("the days a task is planned for", () => {
  it("are its start and its end, and a due date alone is no plan", () => {
    expect(planOf(task({ due: "2026-12-30" }))).toEqual({
      start: null,
      end: null,
    });
    expect(planOf(task({ start: "2026-12-28", end: "2026-12-30" }))).toEqual({
      start: "2026-12-28",
      end: "2026-12-30",
    });
  });

  it("read the old way of keeping them, how many days up to the due date", () => {
    expect(planOf(task({ due: "2027-01-02T10:00", days: 4 }))).toEqual({
      start: "2026-12-30",
      end: "2027-01-02",
    });
    expect(planOf(task({ due: "2027-01-02", days: 1 })).start).toBeNull();
    expect(
      planOf(task({ due: "2027-01-02", days: 4, start: "2027-01-01" })),
    ).toEqual({ start: "2027-01-01", end: null });
  });
});

describe("late", () => {
  it("is past the due date, whatever the plan says", () => {
    expect(daysLate(task({ due: "2026-12-22" }), today)).toBe(2);
    expect(isLate(task({ due: today }), today)).toBe(false);
    expect(isLate(task({ end: "2026-12-20", due: "2026-12-30" }), today)).toBe(
      false,
    );
  });

  it("is past the end when nothing says it is due", () => {
    expect(daysLate(task({ end: "2026-12-23" }), today)).toBe(1);
  });

  it("is a start that passed only while nobody started", () => {
    const start = "2026-12-20";
    expect(isLate(task({ start }), today)).toBe(true);
    expect(isLate(task({ start, status: "doing" }), today)).toBe(false);
  });

  it("is over once it is done", () => {
    expect(isLate(task({ due: "2026-12-01", status: "done" }), today)).toBe(
      false,
    );
  });
});

describe("on a day", () => {
  it("is each day it is worked on and the day it is due", () => {
    const t = task({
      start: "2026-12-28",
      end: "2026-12-30",
      due: "2027-01-01",
    });
    const days = ["27", "28", "29", "30", "31"].filter((d) =>
      isOn(t, `2026-12-${d}`),
    );
    expect(days).toEqual(["28", "29", "30"]);
    expect(isOn(t, "2027-01-01")).toBe(true);
  });

  it("is one day for a start with no end", () => {
    const t = task({ start: "2026-08-15", status: "doing" });
    expect(isOn(t, "2026-08-15")).toBe(true);
    expect(isOn(t, today)).toBe(false);
  });

  it("leaves out the days after it was finished", () => {
    const t = task({
      start: "2026-12-21",
      end: "2026-12-26",
      status: "done",
      completedAt: "2026-12-23",
    });
    expect(isOn(t, "2026-12-23")).toBe(true);
    expect(isOn(t, today)).toBe(false);
  });
});

describe("the hours on a day", () => {
  it("run from the start to an end the same day", () => {
    const t = task({ start: "2026-12-29T10:00", end: "2026-12-29T12:30" });
    expect(hoursOn(t, "2026-12-29")).toEqual({ from: "10:00", to: "12:30" });
    expect(hoursOn(t, "2026-12-30")).toBeNull();
  });

  it("are the one hour of a due date", () => {
    expect(hoursOn(task({ due: "2026-12-29T17:00" }), "2026-12-29")).toEqual({
      from: "17:00",
      to: null,
    });
  });
});

describe("a bar", () => {
  it("goes from start to end, and not to the due date", () => {
    expect(
      barOf(
        task({ start: "2026-12-28", end: "2026-12-30", due: "2027-01-05" }),
        today,
      ),
    ).toEqual({ first: "2026-12-28", last: "2026-12-30", kind: "plan" });
  });

  it("reaches today when it was started and has no end", () => {
    const t = task({ start: "2026-12-19", status: "doing" });
    expect(barOf(t, today)).toEqual({
      first: "2026-12-19",
      last: today,
      kind: "running",
    });
    expect(barOf({ ...t, start: "2026-12-29" }, today)?.kind).toBe("plan");
  });

  it("ends the day it was finished", () => {
    const t = task({
      status: "done",
      start: "2026-12-17",
      end: "2026-12-30",
      due: "2026-12-22",
      completedAt: "2026-12-20",
    });
    expect(barOf(t, today)).toEqual({
      first: "2026-12-17",
      last: "2026-12-20",
      kind: "done",
    });
    // Finished before the start it was planned for: one day, never backwards.
    expect(barOf({ ...t, start: "2026-12-25" }, today)?.first).toBe(
      "2026-12-20",
    );
  });

  it("is one day when all there is is a due date, and none without dates", () => {
    expect(barOf(task({ due: "2026-12-30" }), today)).toEqual({
      first: "2026-12-30",
      last: "2026-12-30",
      kind: "due",
    });
    expect(barOf(task(), today)).toBeNull();
  });
});

describe("setting a date", () => {
  it("takes the other end along when they would cross", () => {
    const t = task({ start: "2026-12-28", end: "2026-12-30T13:00" });
    expect(setDate(t, "start", "2027-01-04")).toEqual({
      start: "2027-01-04",
      end: "2027-01-04T13:00",
    });
    expect(setDate(t, "end", "2026-12-20")).toEqual({
      start: "2026-12-20",
      end: "2026-12-20",
    });
  });

  it("drops the hour that would make a day run backwards", () => {
    expect(
      inOrder({ start: "2026-12-28T15:00", end: "2026-12-28T13:00" }, "start"),
    ).toEqual({ start: "2026-12-28T15:00", end: "2026-12-28" });
  });

  it("leaves the plan alone when the due date moves, an old one too", () => {
    expect(setDate(task({ start: "2026-12-28" }), "due", "2027-01-09")).toEqual(
      { due: "2027-01-09" },
    );
    expect(
      setDate(task({ due: "2026-12-30", days: 3 }), "due", "2027-01-09"),
    ).toEqual({
      start: "2026-12-28",
      end: "2026-12-30",
      days: 1,
      due: "2027-01-09",
    });
  });
});

describe("moving to another day", () => {
  it("moves the plan with its length and hours, and leaves the due date", () => {
    const t = task({
      start: "2026-12-24T09:00",
      end: "2026-12-26",
      due: "2027-01-05",
    });
    expect(movedTo(t, "2026-12-28")).toEqual({
      start: "2026-12-28T09:00",
      end: "2026-12-30",
    });
  });

  it("ends started work on that day and keeps when it was started", () => {
    const t = task({ status: "doing", start: "2026-12-19", end: "2026-12-23" });
    expect(movedTo(t, "2026-12-26")).toEqual({
      start: "2026-12-19",
      end: "2026-12-26",
    });
  });

  it("never leaves it late", () => {
    const t = task({
      start: "2026-12-20",
      end: "2026-12-20",
      due: "2026-12-22",
    });
    const next = { ...t, ...movedTo(t, today) };
    expect(next.due).toBe(today);
    expect(isLate(next, today)).toBe(false);
  });

  it("moves the due date when that is all there is, and plans a day when there is nothing", () => {
    expect(movedTo(task({ due: "2026-12-20T17:00" }), today)).toEqual({
      due: `${today}T17:00`,
    });
    expect(movedTo(task(), today)).toEqual({ start: today, end: today });
  });
});

describe("starting work", () => {
  it("gives a task its start, once", () => {
    expect(statusDates(task(), "doing", today)).toEqual({
      start: today,
      end: null,
    });
    expect(
      statusDates(
        task({ start: "2026-12-28", end: "2026-12-30" }),
        "doing",
        today,
      ),
    ).toEqual({ start: today, end: "2026-12-30" });
    expect(statusDates(task({ start: "2026-12-20" }), "doing", today)).toEqual(
      {},
    );
    expect(statusDates(task(), "done", today)).toEqual({});
    expect(statusDates(task({ status: "doing" }), "doing", today)).toEqual({});
  });
});

describe("what the dates say", () => {
  const said = (over: Partial<DatedTask>) => {
    const line = datesSaid(task(over), today);
    return line && [line.lead, line.rest].filter(Boolean).join(", ");
  };
  it("is how long, and how it stands with the due date", () => {
    expect(said({})).toBeNull();
    expect(said({ due: "2026-12-30" })).toBe("6 days left");
    expect(said({ due: today })).toBe("Due today");
    expect(
      said({ start: "2026-12-28", end: "2026-12-30", due: "2027-01-01" }),
    ).toBe("3 days of work, 2 to spare before it is due");
    expect(
      said({ start: "2026-12-28", end: "2027-01-02", due: "2027-01-01" }),
    ).toBe("Ends 1 day after it is due, 6 days of work");
    expect(said({ start: "2026-12-26" })).toBe("Starts in 2 days");
    expect(
      said({ status: "doing", start: "2026-12-19", due: "2026-12-22" }),
    ).toBe("2 days late, going for 6 days");
  });

  it("is what it took once it is done", () => {
    const done = { status: "done", completedAt: "2026-12-20" } as const;
    expect(said({ ...done, start: "2026-12-17", due: "2026-12-22" })).toBe(
      "Took 4 days, finished 2 days early",
    );
    // Nobody said when it began, so nothing is made up.
    expect(said(done)).toBeNull();
    expect(said({ ...done, due: "2026-12-19" })).toBe("Finished 1 day late");
  });
});

it("a task goes by its due date first", () => {
  expect(dateOf(task({ start: "2026-12-28", end: "2026-12-30" }))).toBe(
    "2026-12-30",
  );
  expect(dateOf(task({ end: "2026-12-30", due: "2027-01-05" }))).toBe(
    "2027-01-05",
  );
});

it("a project says what is left", () => {
  expect(projectSaid({ due: "2027-01-06" }, today)?.text).toBe("13 days left");
  expect(projectSaid({ due: "2026-12-23" }, today)).toEqual({
    text: "1 day late",
    late: true,
  });
  expect(projectSaid({ due: "2026-12-23" }, today, true)).toBeNull();
});
