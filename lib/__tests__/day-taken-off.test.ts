import { describe, expect, it } from "vitest";
import { dayToSave, NO_DAY, tapDay } from "../capture-day";

const today = "2026-12-26";
const nothing = { typed: null, picked: null, planned: false, byDefault: today };

describe("dayToSave", () => {
  it("is the page's own day until one is picked", () => {
    expect(dayToSave(nothing)).toBe(today);
    expect(dayToSave({ ...nothing, picked: "2026-12-27" })).toBe("2026-12-27");
  });

  it("is none once the day was taken off, whatever the page gives", () => {
    expect(dayToSave({ ...nothing, picked: NO_DAY })).toBeNull();
  });

  it("is the typed day over anything picked or taken off", () => {
    expect(dayToSave({ ...nothing, typed: "2027-01-02", picked: NO_DAY })).toBe(
      "2027-01-02",
    );
  });

  it("is none for days of work, unless one is picked on top", () => {
    const planned = { ...nothing, planned: true };
    expect(dayToSave(planned)).toBeNull();
    expect(dayToSave({ ...planned, picked: "2026-12-30" })).toBe("2026-12-30");
  });
});

describe("tapDay", () => {
  it("takes off the day that is on, and a second tap puts it back", () => {
    const off = tapDay(today, today);
    expect(off).toBe(NO_DAY);
    const on = dayToSave({ ...nothing, picked: off });
    expect(tapDay(today, on)).toBe(today);
  });

  it("moves to another day without a stop at none", () => {
    expect(tapDay("2026-12-27", today)).toBe("2026-12-27");
  });

  it("takes the day off when the picker is cleared", () => {
    expect(tapDay(null, today)).toBe(NO_DAY);
  });
});
