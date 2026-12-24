// Days typed into the bar: which one starts the work, which one ends it, and which one is due.
import { describe, expect, it } from "vitest";
import { parseOmni } from "@/lib/parse";

// A Thursday.
const NOW = new Date(2026, 11, 24, 10, 0);
const read = (text: string) => {
  const { title, start, end, due } = parseOmni(text, [], NOW, undefined, "UTC");
  return { title, start, end, due };
};
const dates = (
  start: string | null,
  end: string | null,
  due: string | null,
  title = "fix login",
) => ({ title, start, end, due });
const MON = "2026-12-28";
const FRI = "2027-01-01";

describe("the days of work typed into the bar", () => {
  it("reads from one day to another, with or without the word from", () => {
    const days = dates(MON, FRI, null);
    expect(read("fix login from monday to friday")).toEqual(days);
    expect(read("fix login monday to friday")).toEqual(days);
    expect(read("from monday to friday fix login")).toEqual(days);
    expect(read("fix login from #monday to #friday")).toEqual(days);
  });

  it("sets one of them alone", () => {
    expect(read("fix login start monday")).toEqual(dates(MON, null, null));
    expect(read("fix login until friday")).toEqual(
      dates(null, "2026-12-25", null),
    );
  });

  it("keeps when it is due apart from them", () => {
    expect(read("fix login start monday due friday")).toEqual(
      dates(MON, null, FRI),
    );
    expect(read("fix login start #monday due #friday")).toEqual(
      dates(MON, null, FRI),
    );
    expect(
      read("fix login start monday 9am until wednesday 5pm due friday"),
    ).toEqual(dates(`${MON}T09:00`, "2026-12-30T17:00", FRI));
  });

  it("reads hours on both sides, in the afternoon when nothing says otherwise", () => {
    expect(read("standup tomorrow 2pm to 4pm")).toEqual(
      dates("2026-12-25T14:00", "2026-12-25T16:00", null, "standup"),
    );
    expect(read("standup from 2 to 4")).toEqual(
      dates("2026-12-24T14:00", "2026-12-24T16:00", null, "standup"),
    );
  });
});

describe("a day with nothing before it", () => {
  it("is still the due date", () => {
    for (const text of [
      "fix login friday",
      "fix login due friday",
      "fix login deadline: friday",
      "fix login by friday",
    ]) {
      expect(read(text), text).toEqual(dates(null, null, "2026-12-25"));
    }
  });

  it("does not take a start or a from out of the words of the task", () => {
    expect(read("start the car friday").title).toBe("start the car");
    expect(read("email from ana friday")).toEqual(
      dates(null, null, "2026-12-25", "email from ana"),
    );
  });
});
