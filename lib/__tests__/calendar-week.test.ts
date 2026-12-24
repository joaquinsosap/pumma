import { describe, expect, it } from "vitest";
import {
  calendarWeek,
  calendarWeekCookie,
  lanes,
  monthsFrom,
  placeInDay,
  weeklyFromCookies,
} from "@/lib/calendar-week";

describe("the week around a day", () => {
  it("runs Monday to Sunday, from any day in it", () => {
    for (const day of ["2026-12-21", "2026-12-23", "2026-12-27"]) {
      const { days } = calendarWeek(day);
      expect(days.map((d) => d.ds)).toEqual([
        "2026-12-21",
        "2026-12-22",
        "2026-12-23",
        "2026-12-24",
        "2026-12-25",
        "2026-12-26",
        "2026-12-27",
      ]);
    }
  });

  it("moves by whole weeks, over the end of a year", () => {
    const { days, label } = calendarWeek("2026-12-23", 1);
    expect(days[0]).toEqual({ ds: "2026-12-28", day: 28 });
    expect(days[6]).toEqual({ ds: "2027-01-03", day: 3 });
    expect(label).toBe("Dec 28 to Jan 3, 2027");
  });

  it("names the month once when the week stays in it", () => {
    expect(calendarWeek("2026-12-23").label).toBe("Dec 21 to 27, 2026");
  });

  it("keeps seven days where the clocks change", () => {
    const { days } = calendarWeek("2026-03-08");
    expect(new Set(days.map((d) => d.ds)).size).toBe(7);
    expect(days[6].ds).toBe("2026-03-08");
  });
});

describe("the month a day is in, counted from today's", () => {
  it("counts back, forward and over years", () => {
    expect(monthsFrom("2026-12-23", "2026-12-01")).toBe(0);
    expect(monthsFrom("2026-12-23", "2027-01-03")).toBe(1);
    expect(monthsFrom("2027-01-03", "2025-11-30")).toBe(-14);
  });
});

describe("where something stands in its day", () => {
  it("starts at its time and lasts as long as it says", () => {
    expect(placeInDay("09:30", 45)).toEqual({ start: 570, end: 615 });
  });

  it("has no place among the hours without a clock time", () => {
    expect(placeInDay("all day", 60)).toBeNull();
    expect(placeInDay("", 60)).toBeNull();
  });

  it("gets room for its name, however short", () => {
    expect(placeInDay("09:00", 5)).toEqual({ start: 540, end: 570 });
    expect(placeInDay("09:00", NaN)).toEqual({ start: 540, end: 570 });
  });

  it("never runs past midnight", () => {
    expect(placeInDay("23:00", 180)).toEqual({ start: 1380, end: 1440 });
    expect(placeInDay("23:55", 10)).toEqual({ start: 1410, end: 1440 });
  });
});

describe("things at the same time", () => {
  const at = (id: string, start: number, end: number) => ({ id, start, end });
  const places = (items: ReturnType<typeof at>[]) =>
    Object.fromEntries(
      lanes(items).map(({ item, lane, of }) => [item.id, `${lane} of ${of}`]),
    );

  it("have the whole width when nothing overlaps, back to back included", () => {
    expect(places([at("a", 0, 60), at("b", 60, 90)])).toEqual({
      a: "0 of 1",
      b: "0 of 1",
    });
  });

  it("stand side by side when they overlap", () => {
    expect(places([at("b", 30, 90), at("a", 0, 60)])).toEqual({
      a: "0 of 2",
      b: "1 of 2",
    });
  });

  it("use a place again once it is free, and the row keeps one width", () => {
    expect(places([at("a", 0, 120), at("b", 0, 30), at("c", 30, 60)])).toEqual({
      a: "0 of 2",
      b: "1 of 2",
      c: "1 of 2",
    });
  });

  it("never lets two that overlap share a place", () => {
    const items = [at("a", 0, 90), at("b", 10, 40), at("c", 35, 80), at("d", 60, 100), at("e", 95, 120)];
    const placed = lanes(items);
    for (const one of placed) {
      for (const two of placed) {
        if (one === two || one.lane !== two.lane) continue;
        const apart = one.item.end <= two.item.start || two.item.end <= one.item.start;
        expect(apart).toBe(true);
      }
    }
  });
});

describe("month or week, remembered on the device", () => {
  const sent = (weekly: boolean) => calendarWeekCookie(weekly).split(";")[0];

  it("reads back what was chosen, among other cookies", () => {
    expect(weeklyFromCookies(`pumma-life=work; ${sent(true)}; a=b`)).toBe(true);
    expect(weeklyFromCookies(sent(false))).toBe(false);
  });

  it("says nothing was chosen when there is no such cookie", () => {
    expect(weeklyFromCookies("")).toBeNull();
    expect(weeklyFromCookies(`other-${sent(true)}`)).toBeNull();
  });
});
