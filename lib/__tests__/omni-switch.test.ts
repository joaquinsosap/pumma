import { describe, it, expect } from "vitest";
import { nextOmniKind, OMNI_SWITCH_ORDER } from "@/lib/omni-switch";
import type { OmniType } from "@/lib/types";

/** Where a Tab hold kept down for `steps` steps ends up. */
function walk(from: OmniType, steps: number, direction: 1 | -1 = 1) {
  const seen: OmniType[] = [];
  let at = from;
  for (let i = 0; i < steps; i++) {
    at = nextOmniKind("capture", at, direction);
    seen.push(at);
  }
  return seen;
}

describe("holding Tab in the capture bar", () => {
  it("steps task, habit, goal, note and round again", () => {
    expect(walk("task", 5)).toEqual(["habit", "goal", "note", "task", "habit"]);
  });

  it("goes the other way with Shift", () => {
    expect(walk("task", 4, -1)).toEqual(["note", "goal", "habit", "task"]);
  });

  it("never lands on the assistant", () => {
    expect(OMNI_SWITCH_ORDER).not.toContain("assistant");
    // Two full rounds visit the four kinds and nothing else.
    expect(new Set(walk("goal", 8))).toEqual(
      new Set(["task", "habit", "goal", "note"]),
    );
  });

  it("leaves the assistant for the first kind, or the last with Shift", () => {
    expect(nextOmniKind("assistant", "goal", 1)).toBe("task");
    expect(nextOmniKind("assistant", "goal", -1)).toBe("note");
  });
});
