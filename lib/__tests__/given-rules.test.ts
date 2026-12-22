// How an owner's list of given accounts reads: where each one stands, and in what order.
import { describe, expect, it } from "vitest";
import { byStateThenNewest, givenState } from "@/lib/given/rules";
import type { Given } from "@/lib/schemas";

const given = (over: Partial<Given> = {}): Given => ({
  at: "2026-12-01T10:00:00.000Z",
  by: "owner",
  openedAt: null,
  endedAt: null,
  ...over,
});
const DAY = "2026-12-05T10:00:00.000Z";

describe("where a given account stands", () => {
  it("waits until its person opens the link", () => {
    expect(givenState(given())).toBe("waiting");
    expect(givenState(given({ openedAt: DAY }))).toBe("in");
  });

  it("is ended once it was opened and closed", () => {
    expect(givenState(given({ openedAt: DAY, endedAt: DAY }))).toBe("ended");
  });

  it("is still one to remove when its removal stopped half way", () => {
    expect(givenState(given({ endedAt: DAY }))).toBe("waiting");
  });
});

describe("the order of the list", () => {
  it("has who still has to open theirs first, then who is in, then the ended ones", () => {
    const ended = given({ openedAt: DAY, endedAt: DAY });
    const inside = given({ openedAt: DAY });
    const waiting = given();
    expect([ended, inside, waiting].sort(byStateThenNewest)).toEqual([
      waiting,
      inside,
      ended,
    ]);
  });

  it("has the newest of each first", () => {
    const old = given({ at: "2026-11-01T10:00:00.000Z" });
    const recent = given({ at: "2026-12-20T10:00:00.000Z" });
    expect([old, recent].sort(byStateThenNewest)).toEqual([recent, old]);
    expect([recent, old].sort(byStateThenNewest)).toEqual([recent, old]);
  });
});
