import { describe, expect, it } from "vitest";
import {
  answerSaid,
  outSaid,
  pressSaid,
  tonightSaid,
} from "@/lib/improvements/said";
import { improvement } from "./improvement-fixture";

const said = (over: Parameters<typeof improvement>[0]) =>
  answerSaid(improvement({ state: "picked", ...over }));

describe("what they answered, for the list", () => {
  it("names the option, or the only way there is", () => {
    expect(said({ pick: 1 })).toBe("When dry");
    expect(said({ pick: 0, options: [] })).toBe("Yes, as shown");
  });

  it("quotes their own words, and says when they came from a chat", () => {
    expect(said({ words: "Only on Sundays", saidIn: "page" })).toBe(
      "You said: “Only on Sundays”",
    );
    expect(said({ pick: 0, words: "yeah, mornings", saidIn: "chat" })).toBe(
      "Every morning. You said in a chat: “yeah, mornings”",
    );
  });

  it("tells a fix and a no from a pick", () => {
    expect(said({ pick: 1, again: true, words: "It floods" })).toBe(
      "To fix: “It floods”",
    );
    expect(said({ state: "refused" })).toMatch(/won’t be suggested/);
  });

  it("reads whole when the option is gone", () => {
    expect(said({ pick: 3 })).toBe("Yes, as shown");
  });
});

describe("what came of a press", () => {
  it("names the letter, or none where there was one way", () => {
    const press = { kind: "pick", option: 1 } as const;
    expect(pressSaid(improvement(), press)).toMatch(/^B goes/);
    expect(
      pressSaid(improvement({ options: [] }), { ...press, option: 0 }),
    ).toMatch(/^It goes/);
  });
});

describe("the few words beside a list that is closed", () => {
  it("counts what is out and what waits for a release", () => {
    expect(outSaid(["live", "next", "live"])).toBe(
      "2 live · 1 in your next release",
    );
    expect(outSaid([null])).toBe("");
  });

  it("says what is out of the ordinary tonight, and nothing on a plain night", () => {
    const plain = { building: 0, held: 0, isMissed: false };
    expect(tonightSaid(plain)).toBe("");
    expect(tonightSaid({ building: 1, held: 2, isMissed: true })).toBe(
      "Nothing was built last night · 1 being built now · 2 held back",
    );
  });
});
