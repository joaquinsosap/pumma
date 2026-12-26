import { describe, expect, it } from "vitest";
import { inPlace, planMoves, type Row } from "../calm-moves";

const row = (key: string, top: number, over: Partial<Row<string>> = {}): Row<string> => ({
  key,
  task: key,
  place: { left: 0, top },
  inside: null,
  ...over,
});

const changed = new Set(["a"]);

describe("planMoves", () => {
  it("brings the changed row up where it lands and slides the ones it passed", () => {
    const moves = planMoves(
      [row("a", 0), row("b", 40), row("c", 80)],
      [row("b", 0), row("a", 40), row("c", 80)],
      changed,
    );
    expect(moves).toEqual([
      { key: "b", how: "glide", from: { left: 0, top: 40 } },
      { key: "a", how: "arrive", from: { left: 0, top: 0 } },
    ]);
  });

  it("leaves a changed row alone when it stays where it was", () => {
    expect(planMoves([row("a", 0)], [row("a", 0.6)], changed)).toEqual([]);
  });

  it("fades a changed row that left the page, and not one that somebody else took off", () => {
    const moves = planMoves([row("a", 0), row("b", 40)], [], changed);
    expect(moves.map((m) => [m.key, m.how])).toEqual([["a", "leave"]]);
  });

  it("brings the row up in the other group, where it is a new row of the same task", () => {
    const moves = planMoves(
      [row("a in one", 0, { task: "a" })],
      [row("a in two", 90, { task: "a" })],
      changed,
    );
    expect(moves.map((m) => [m.key, m.how])).toEqual([
      ["a in two", "arrive"],
      ["a in one", "leave"],
    ]);
  });

  it("does not slide a row twice when the card around it slides", () => {
    const card = (top: number) => row("card", top, { task: null });
    const moves = planMoves(
      [card(100), row("b", 120, { inside: "card" }), row("c", 160, { inside: "card" })],
      [card(60), row("b", 80, { inside: "card" }), row("c", 160, { inside: "card" })],
      changed,
    );
    expect(moves).toEqual([
      { key: "card", how: "glide", from: { left: 0, top: 40 } },
      { key: "c", how: "glide", from: { left: 0, top: -40 } },
    ]);
  });

  it("says nothing of a row that only just appeared and was not changed", () => {
    expect(planMoves([], [row("b", 0)], changed)).toEqual([]);
  });
});

describe("inPlace", () => {
  const was = [
    { id: "a", title: "old" },
    { id: "b", title: "b" },
  ];

  it("keeps the order and takes the newest words", () => {
    const now = [
      { id: "c", title: "new" },
      { id: "b", title: "b" },
      { id: "a", title: "newer" },
    ];
    expect(inPlace(was, now)).toEqual([
      { id: "a", title: "newer" },
      { id: "b", title: "b" },
    ]);
  });

  it("keeps a row the list no longer has", () => {
    expect(inPlace(was, [was[1]])).toEqual(was);
  });
});
