import { describe, expect, it } from "vitest";
import { mostUsedTags } from "@/lib/note-tags";
import type { Note, Tag } from "@/lib/schemas";

const tag = (id: string, overrides: Partial<Tag> = {}): Tag => ({
  id,
  userId: "u1",
  name: id,
  color: "oklch(0.6 0.15 40)",
  isDefault: false,
  projectId: null,
  isProjectPrimary: false,
  order: 0,
  createdAt: "2026-12-01",
  ...overrides,
});

const note = (tagIds: string[], overrides: Partial<Note> = {}) => ({
  tagIds,
  hidden: false,
  ...overrides,
});

const names = (tags: Tag[]) => tags.map((t) => t.name);

describe("the tags offered under a note", () => {
  it("puts the ones worn by most notes first", () => {
    const notes = [note(["idea"]), note(["shop", "idea"]), note(["idea"])];
    expect(names(mostUsedTags(notes, [tag("shop"), tag("idea")]))).toEqual([
      "idea",
      "shop",
    ]);
  });

  it("leaves out a tag no note wears, instead of filling the places with it", () => {
    expect(
      names(mostUsedTags([note(["idea"])], [tag("health"), tag("idea")])),
    ).toEqual(["idea"]);
  });

  it("stops at five, and keeps the tags' own order between equals", () => {
    const seven = ["a", "b", "c", "d", "e", "f", "g"];
    expect(
      names(mostUsedTags([note(seven)], seven.map((id) => tag(id)))),
    ).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("leaves out Personal and Work, and a joined project's tags", () => {
    const tags = [
      tag("p", { name: "personal" }),
      tag("w", { name: "Work" }),
      tag("theirs", { shared: true }),
      tag("idea"),
    ];
    expect(
      names(mostUsedTags([note(["p", "w", "theirs", "idea"])], tags)),
    ).toEqual(["idea"]);
  });

  it("counts neither hidden notes nor somebody else's", () => {
    const notes = [
      note(["secret"], { hidden: true }),
      note(["hers"], { shared: { project: "Trip", by: "Ana" } }),
      note(["idea"]),
    ];
    expect(
      names(mostUsedTags(notes, [tag("secret"), tag("hers"), tag("idea")])),
    ).toEqual(["idea"]);
  });
});
