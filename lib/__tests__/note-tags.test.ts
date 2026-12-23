import { describe, expect, it } from "vitest";
import { mostUsedTags, newTagWords, tagWords } from "@/lib/note-tags";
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

describe("the # words in a note", () => {
  it("finds them anywhere in the text, once each, in lower case", () => {
    expect(
      tagWords("#Work first line\nask about paper #idea, then (#work)."),
    ).toEqual(["work", "idea"]);
  });

  it("leaves headings, numbers and addresses alone", () => {
    expect(
      tagWords("# Heading\n## Smaller\n#1 on the list, see a.com/#top or c#sharp"),
    ).toEqual([]);
  });

  it("reads words in Spanish whole", () => {
    expect(tagWords("ideas para el #ba\u00f1o")).toEqual(["ba\u00f1o"]);
  });

  it("waits for a word to be finished while it is being written", () => {
    const text = "call the printer #ide";
    expect(tagWords(text, text.length)).toEqual([]);
    expect(tagWords(`${text}a `, text.length + 2)).toEqual(["idea"]);
  });

  it("waits in the middle of a text too, where a space already follows", () => {
    expect(tagWords("ask #i about paper", 6)).toEqual([]);
    expect(tagWords("ask #i about paper #work", 6)).toEqual(["work"]);
  });

  it("leaves out words the capture bar keeps for itself", () => {
    expect(tagWords("#today #high #note #idea")).toEqual(["idea"]);
  });
});

describe("what typing in a note asks for", () => {
  it("asks for a word once, when the caret has moved past it", () => {
    expect(newTagWords([], "buy #shop", 9)).toEqual({ words: [], seen: [] });
    expect(newTagWords([], "buy #shop ", 10)).toEqual({
      words: ["shop"],
      seen: ["shop"],
    });
    expect(newTagWords(["shop"], "buy #shop milk", 14).words).toEqual([]);
  });

  it("leaves alone the words a note opened with", () => {
    const seen = tagWords("#idea from before");
    expect(newTagWords(seen, "#idea from before, more", 23).words).toEqual([]);
  });

  it("does not forget a word while the caret stands in it", () => {
    const { seen } = newTagWords(["idea"], "an #idea", 8);
    expect(newTagWords(seen, "an #idea again", 14).words).toEqual([]);
  });

  it("asks again for a word that was taken out and written again", () => {
    const { seen } = newTagWords(["idea"], "an ", 3);
    expect(seen).toEqual([]);
    expect(newTagWords(seen, "an #idea ", 9).words).toEqual(["idea"]);
  });
});
