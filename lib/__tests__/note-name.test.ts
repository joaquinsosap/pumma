import { describe, expect, it } from "vitest";
import { nextNoteName } from "@/lib/note-name";

const called = (...titles: string[]) => titles.map((title) => ({ title }));

describe("what a new note is called", () => {
  it("counts on from the notes there are", () => {
    expect(nextNoteName([])).toBe("New note 1");
    expect(nextNoteName(called("Gift ideas", "Pricing", "Podcast"))).toBe(
      "New note 4",
    );
  });

  it("never repeats a number in use, after some were deleted", () => {
    expect(nextNoteName(called("New note 7", "Pricing"))).toBe("New note 8");
  });

  it("reads only its own kind of name as a number", () => {
    expect(nextNoteName(called("New note 9 about paint", "Room 101"))).toBe(
      "New note 3",
    );
  });
});
