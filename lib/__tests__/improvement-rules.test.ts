// What can be said to an improvement and when, and what a helper can report.
import { describe, expect, it } from "vitest";
import {
  isBuilding,
  offered,
  pressed,
  reported,
  slotsOf,
  takesPicture,
  type Press,
} from "@/lib/improvements/rules";
import type { Improvement } from "@/lib/schemas/improvement";
import { ago, improvement, NOW, offer } from "./improvement-fixture";

const press = (
  i: Improvement,
  p: Press,
  saidIn: "page" | "chat" = "page",
): Improvement => {
  const next = pressed(i, p, NOW, saidIn);
  if (typeof next === "string") throw new Error(next);
  return next;
};
const refusal = (i: Improvement, p: Press) => {
  const next = pressed(i, p, NOW);
  return typeof next === "string" ? next : null;
};
const A = { kind: "pick", option: 0 } as const;
const B = { kind: "pick", option: 1 } as const;

describe("picking", () => {
  it("takes one option and says when", () => {
    expect(press(improvement(), B)).toMatchObject({
      state: "picked",
      pick: 1,
      words: "",
      saidIn: "page",
      pickedAt: NOW,
    });
  });

  it("changes the pick, and drops what was said with the one before", () => {
    const first = press(improvement(), {
      kind: "words",
      words: "Only on Sundays",
    });
    expect(first).toMatchObject({ pick: null, words: "Only on Sundays" });
    expect(press(first, A)).toMatchObject({ pick: 0, words: "" });
  });

  it("knows only the options there are", () => {
    for (const option of [2, -1, 0.5, NaN]) {
      expect(refusal(improvement(), { kind: "pick", option })).toMatch(
        /no such option/,
      );
    }
    const oneWay = improvement({ options: [], suggested: null });
    expect(press(oneWay, A)).toMatchObject({ state: "picked", pick: 0 });
    expect(refusal(oneWay, B)).toMatch(/no such option/);
  });

  it("keeps the words of a yes said in a chat", () => {
    const said = press(improvement(), { ...A, words: "yeah, mornings" }, "chat");
    expect(said).toMatchObject({
      pick: 0,
      words: "yeah, mornings",
      saidIn: "chat",
    });
  });

  it("can be taken back, and turned down, and picked after that", () => {
    const back = press(press(improvement(), A), { kind: "undo" });
    expect(back).toEqual(improvement());
    const no = press(improvement(), { kind: "refuse" });
    expect(no).toMatchObject({ state: "refused", refusedAt: NOW, pick: null });
    expect(press(no, { kind: "undo" })).toEqual(improvement());
    expect(press(no, B)).toMatchObject({ state: "picked", refusedAt: null });
  });

  it("leaves the question there until it is built", () => {
    const asked = improvement({ question: "Which plants?" });
    expect(press(asked, A).question).toBe("Which plants?");
  });
});

describe("while it is being built", () => {
  const building = improvement({
    state: "building",
    pick: 0,
    pickedAt: ago(3),
    startedAt: ago(1),
  });

  it("takes no change of any kind", () => {
    const all: Press[] = [
      B,
      { kind: "words", words: "x" },
      { kind: "refuse" },
      { kind: "undo" },
      { kind: "good" },
      { kind: "fix", words: "x" },
    ];
    for (const p of all) {
      expect(refusal(building, p), p.kind).toMatch(/being built/);
    }
  });

  it("is theirs again when the run died on it", () => {
    const lost = { ...building, startedAt: ago(7) };
    expect(isBuilding(building, NOW)).toBe(true);
    expect(isBuilding(lost, NOW)).toBe(false);
    expect(press(lost, B)).toMatchObject({ state: "picked", pick: 1 });
  });
});

describe("what was built", () => {
  const built = improvement({
    state: "built",
    pick: 1,
    pickedAt: ago(10),
    builtAt: ago(4),
    result: "It waters the dry ones.",
  });

  it("can be called good, and that taken back", () => {
    const good = press(built, { kind: "good" });
    expect(good.seenAt).toBe(NOW);
    expect(press(good, { kind: "undo" }).seenAt).toBeNull();
  });

  it("goes back with their words, and still knows which way it was built", () => {
    const sent = press(built, { kind: "fix", words: "It floods the cactus" });
    expect(sent).toMatchObject({
      state: "picked",
      again: true,
      pick: 1,
      words: "It floods the cactus",
      pickedAt: NOW,
    });
    // Said better.
    expect(press(sent, { kind: "fix", words: "Skip the cactus" }).words).toBe(
      "Skip the cactus",
    );
    // Never mind.
    expect(press(sent, { kind: "undo" })).toMatchObject({
      state: "built",
      again: false,
      pick: 1,
      words: "",
      builtAt: built.builtAt,
    });
  });

  it("is not picked or turned down any more", () => {
    const sent = press(built, { kind: "fix", words: "x" });
    for (const i of [built, sent]) {
      for (const p of [A, { kind: "words", words: "x" }, { kind: "refuse" }] as Press[]) {
        expect(refusal(i, p), p.kind).toMatch(/built already/);
      }
    }
  });

  it("is not called good or fixed before it is built", () => {
    expect(refusal(improvement(), { kind: "good" })).toMatch(/not built/);
    expect(refusal(improvement(), { kind: "fix", words: "x" })).toMatch(
      /not built/,
    );
  });
});

describe("what a helper reports", () => {
  const picked = improvement({ state: "picked", pick: 0, pickedAt: ago(5) });
  const at = ago(5);
  const built = {
    kind: "built",
    result: "Water at seven.",
    pushedAt: ago(1),
  } as const;

  it("starts, and finishes", () => {
    const start = reported(picked, { kind: "building" }, at, NOW);
    expect(start).toMatchObject({ state: "building", startedAt: NOW });
    const end = reported(start as Improvement, built, at, NOW);
    expect(end).toMatchObject({
      state: "built",
      result: "Water at seven.",
      builtAt: NOW,
      pushedAt: ago(1),
      startedAt: null,
      again: false,
      pick: 0,
    });
    // The first reply was lost.
    expect(reported(end as Improvement, built, at, NOW)).toBe(end);
  });

  it("is not taken for an answer they changed since", () => {
    const changed = { ...picked, pick: 1, pickedAt: ago(1) };
    expect(reported(changed, { kind: "building" }, at, NOW)).toBe("changed");
    expect(reported(changed, built, at, NOW)).toBe("changed");
  });

  it("is not taken for one nobody picked", () => {
    for (const state of ["waiting", "refused", "built"] as const) {
      const i = improvement({ state });
      expect(reported(i, { kind: "building" }, at, NOW), state).toBe(
        "not_picked",
      );
    }
  });

  it("says why it waits another night, and forgets that once it starts", () => {
    const held = reported(
      { ...picked, state: "building", startedAt: ago(1) },
      { kind: "held", note: "The tests failed." },
      at,
      NOW,
    ) as Improvement;
    expect(held).toMatchObject({
      state: "picked",
      note: "The tests failed.",
      startedAt: null,
      pickedAt: at,
    });
    expect(reported(held, { kind: "building" }, at, NOW)).toMatchObject({
      note: "",
    });
  });

  it("gives it back with a question, once", () => {
    const question = { kind: "question", question: "Tap or rain water?" } as const;
    const back = reported(picked, question, at, NOW) as Improvement;
    expect(back).toMatchObject({
      state: "waiting",
      question: "Tap or rain water?",
      pick: null,
      pickedAt: null,
    });
    expect(reported(back, question, at, NOW)).toBe(back);
  });

  it("keeps something sent back on the list with the question on it", () => {
    const again = { ...picked, again: true, words: "It floods" };
    const back = reported(
      again,
      { kind: "question", question: "Which pot?" },
      at,
      NOW,
    );
    expect(back).toMatchObject({
      state: "picked",
      again: true,
      words: "It floods",
      note: "Which pot?",
    });
  });
});

describe("an offer", () => {
  it("lands as one that waits", () => {
    const { next, landed } = offered(null, offer(), NOW);
    expect(landed).toBe("added");
    expect(next).toMatchObject({
      key: "0a0a0a01",
      state: "waiting",
      asked: true,
      createdAt: NOW,
    });
  });

  it("said again is no news, and said otherwise is", () => {
    const { next: first } = offered(null, offer(), NOW);
    expect(offered(first, offer(), NOW)).toEqual({
      next: first,
      landed: "unchanged",
    });
    const other = offered(first, offer({ title: "Water them" }), NOW);
    expect(other.landed).toBe("updated");
    expect(other.next.title).toBe("Water them");
  });

  it("never touches one they answered", () => {
    const answers = [
      press(improvement(), A),
      press(improvement(), { kind: "refuse" }),
      improvement({ state: "building", startedAt: NOW }),
      improvement({ state: "built", builtAt: NOW }),
    ];
    for (const i of answers) {
      const res = offered(i, offer({ title: "Something else" }), NOW);
      expect(res, i.state).toEqual({ next: i, landed: "kept" });
    }
  });

  it("drops the picture of an option that is gone", () => {
    const picture = (slot: "now" | "a" | "b" | "c") => ({
      id: slot,
      slot,
      still: false,
      w: 4,
      h: 3,
      bytes: 9,
    });
    const three = improvement({
      options: [...offer().options, { name: "Never", line: "" }],
      pictures: [picture("now"), picture("a"), picture("b"), picture("c")],
    });
    const { next } = offered(three, offer(), NOW);
    expect(next.pictures.map((p) => p.slot)).toEqual(["now", "a", "b"]);
  });

  it("can be something fixed already, which asks nothing", () => {
    const fixed = { result: "The tap closes again.", pushedAt: ago(1) };
    const { next, landed } = offered(null, offer({ built: fixed }), NOW);
    expect(landed).toBe("added");
    expect(next).toMatchObject({
      state: "built",
      asked: false,
      builtAt: NOW,
      ...fixed,
    });
    expect(offered(next, offer({ built: fixed }), NOW).landed).toBe("unchanged");
    const seen = press(next, { kind: "good" });
    expect(offered(seen, offer({ built: fixed, title: "x" }), NOW).landed).toBe(
      "kept",
    );
    // Nothing they were asked about turns up as done without them.
    expect(offered(improvement(), offer({ built: fixed }), NOW).landed).toBe(
      "kept",
    );
  });
});

describe("pictures", () => {
  it("has a place for each option, and one for a single way", () => {
    expect(slotsOf(improvement())).toEqual(["now", "a", "b", "after"]);
    expect(slotsOf(improvement({ options: [] }))).toEqual(["now", "a", "after"]);
  });

  it("stay as they were once somebody picked from them", () => {
    const a = { id: "x", slot: "a", still: false, w: 4, h: 3, bytes: 9 } as const;
    const waiting = improvement({ pictures: [a] });
    const picked = { ...waiting, state: "picked" as const };
    expect(takesPicture(waiting, "a", false)).toBe(true);
    expect(takesPicture(picked, "a", false)).toBe(false);
    // One that was still on its way.
    expect(takesPicture(picked, "b", false)).toBe(true);
    expect(takesPicture(picked, "a", true)).toBe(true);
    expect(takesPicture(waiting, "c", false)).toBe(false);
    // Nobody looks at one that was turned down.
    const refused = { ...waiting, state: "refused" as const };
    expect(takesPicture(refused, "b", false)).toBe(false);
  });

  it("show how it came out once it did", () => {
    expect(takesPicture(improvement(), "after", false)).toBe(false);
    const built = improvement({ state: "built" });
    expect(takesPicture(built, "after", false)).toBe(true);
  });
});
