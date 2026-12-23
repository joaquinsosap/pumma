// A note written on the empty one Notes opens on, and the # words in it.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(),
}));

import { createNote, tagNoteFromWords } from "@/lib/actions/notes";
import { insertTag } from "@/lib/db/memory/tags";
import { getCurrentUserId, getStore, resetStore } from "@/lib/store/memory";

const userId = getCurrentUserId();
const ID = "a".repeat(24);

const first = (overrides: Partial<Parameters<typeof createNote>[0]> = {}) => ({
  id: ID,
  title: "New note 4",
  body: "Ask the printer",
  tagIds: [],
  view: "personal" as const,
  ...overrides,
});

const saved = () => getStore().notes.find((n) => n._id === ID)!;
const wears = () =>
  saved().tagIds.map((id) => getStore().tags.find((t) => t._id === id)?.name);
const label = async (name: string) =>
  (await insertTag(userId, name)) ??
  getStore().tags.find((t) => t.userId === userId && t.name === name)!;

beforeEach(() => resetStore());

describe("the first words of a new note", () => {
  it("make a note under the id the page gave it, on the side of life in view", async () => {
    expect(await createNote(first({ view: "work" }))).toEqual({
      ok: true,
      data: { id: ID },
    });
    expect(saved()).toMatchObject({
      title: "New note 4",
      body: "Ask the printer",
      lifeArea: "work",
    });
    expect(wears()).toEqual(["work"]);
  });

  it("make one note when they are sent twice, with the newer words", async () => {
    const before = getStore().notes.length;
    await createNote(first());
    await createNote(first({ body: "Ask the printer twice" }));
    expect(getStore().notes).toHaveLength(before + 1);
    expect(saved().body).toBe("Ask the printer twice");
  });

  it("keep the tags picked before writing, less any deleted since", async () => {
    const paper = await label("paper");
    const id = "id" in paper ? paper.id : paper._id;
    await createNote(first({ tagIds: [id, "f".repeat(24)] }));
    expect(wears()).toEqual(["paper", "personal"]);
  });

  it("are refused without a name, and saved nowhere", async () => {
    expect((await createNote(first({ title: " " }))).ok).toBe(false);
    expect(saved()).toBeUndefined();
  });
});

describe("# words in a note", () => {
  it("put on a tag that exists and make one that does not", async () => {
    await label("paper");
    await createNote(first());
    const tags = getStore().tags.length;
    await tagNoteFromWords(ID, ["paper", "printer-shop"]);
    expect(wears()).toEqual(["personal", "paper", "printer-shop"]);
    expect(getStore().tags).toHaveLength(tags + 1);
  });

  it("choose the side of a note just written, and only add to an older one", async () => {
    await createNote(first());
    await tagNoteFromWords(ID, ["work"], true);
    expect(wears()).toEqual(["work"]);
    expect(saved().lifeArea).toBe("work");

    await tagNoteFromWords(ID, ["personal"]);
    expect(wears()).toEqual(["work", "personal"]);
    expect(saved().lifeArea).toBe("both");
  });

  it("make no tag out of a word the capture bar keeps for itself", async () => {
    await createNote(first());
    const tags = getStore().tags.length;
    expect((await tagNoteFromWords(ID, ["today", "high"])).ok).toBe(true);
    expect(getStore().tags).toHaveLength(tags);
    expect(wears()).toEqual(["personal"]);
  });

  it("say no when the note is gone", async () => {
    expect((await tagNoteFromWords(ID, ["paper"])).ok).toBe(false);
  });
});
