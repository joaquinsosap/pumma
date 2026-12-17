import { describe, expect, it } from "vitest";
import { calendarMonth } from "@/lib/calendar-tasks";

describe("calendar month", () => {
  it("keeps the label and the saved date together across a year boundary", () => {
    const { label, days } = calendarMonth("2026-12-31", 1);
    expect(label).toBe("January 2027");
    expect(days).toHaveLength(42);
    expect(days[0]).toEqual({ ds: "2026-12-28", day: 28, inM: false });
    expect(days[15]).toEqual({ ds: "2027-01-12", day: 12, inM: true });
    expect(days[41]).toEqual({ ds: "2027-02-07", day: 7, inM: false });
  });

  it("includes leap day when going back from March", () => {
    const { days } = calendarMonth("2028-03-31", -1);
    expect(days.filter((d) => d.inM)).toHaveLength(29);
    expect(days).toContainEqual({ ds: "2028-02-29", day: 29, inM: true });
  });
});
