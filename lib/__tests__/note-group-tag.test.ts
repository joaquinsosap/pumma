// The pin on a note's tag: where it puts the note, and what makes it let go.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(),
}));

import {
  createNote,
  setNoteGroupTag,
} from "@/lib/actions/notes";
import {
  deleteTagAction,
  joinTagsAction,
  toggleEntityTag,
} from "@/lib/actions/tags";
import { ensureLifeTags, insertTag, listTags } from "@/lib/db/memory/tags";
import { listNotes } from "@/lib/db/memory/notes";
import { noteFolderGroups, noteTagGroups } from "@/lib/note-folders";
import { getCurrentUserId, getStore, resetStore } from "@/lib/store/memory";

const userId = getCurrentUserId();
const ID = "a".repeat(24);

let games: string;
let ideas: string;
let personal: string;

const make = (groupTagId?: string) =>
  createNote({
    id: ID,
    title: "Boss fight",
    body: "",
    tagIds: [personal, games, ideas],
    view: "personal",
    groupTagId,
  });
const saved = () => getStore().notes.find((n) => n._id === ID)!;
const under = async () => {
  const notes = (await listNotes(userId)).filter((n) => n.id === ID);
  return noteTagGroups(notes, await listTags(userId))[0].tag?.name;
};
const folder = async () => {
  const notes = (await listNotes(userId)).filter((n) => n.id === ID);
  return noteFolderGroups(notes, await listTags(userId)).find(
    (g) => g.notes.length,
  )?.folder?.name;
};
const putInFolder = (id: string, name: string) => {
  getStore().tags.find((t) => t._id === id)!.folder = name;
};

beforeEach(async () => {
  resetStore();
  await ensureLifeTags(userId);
  games = (await insertTag(userId, "games"))!.id;
  ideas = (await insertTag(userId, "ideas"))!.id;
  personal = (await listTags(userId)).find((t) => t.name === "personal")!.id;
});

describe("the pinned tag of a note", () => {
  it("leaves a note nobody pinned under its first own tag", async () => {
    await make();
    expect(saved().groupTagId).toBeUndefined();
    expect(await under()).toBe("games");
  });

  it("moves the note and leaves its tags and its edited date alone", async () => {
    await make();
    saved().updatedAt = "2026-01-02";
    expect((await setNoteGroupTag(ID, ideas)).ok).toBe(true);
    expect(await under()).toBe("ideas");
    expect(saved().tagIds).toEqual([personal, games, ideas]);
    expect(saved().updatedAt).toBe("2026-01-02");
  });

  it("goes out with the first words of a new note", async () => {
    await make(ideas);
    expect(await under()).toBe("ideas");
  });

  it("can move back to the first tag without changing the note or its star", async () => {
    await make(ideas);
    saved().pinned = true;
    const before = structuredClone(saved());
    expect((await setNoteGroupTag(ID, games)).ok).toBe(true);
    expect(await under()).toBe("games");
    expect(saved()).toEqual({ ...before, groupTagId: games });
  });

  it("ignores a pin on a tag that was not saved with the new note", async () => {
    await make("b".repeat(24));
    expect(saved().groupTagId).toBeUndefined();
    expect(await under()).toBe("games");
  });

  it("is refused for Personal and Work, which are no groups", async () => {
    await make();
    expect((await setNoteGroupTag(ID, personal)).ok).toBe(false);
    expect(saved().groupTagId).toBeUndefined();
  });

  it("decides the folder, and leaves the note in its folder when the tag has none", async () => {
    putInFolder(games, "Play");
    await make(ideas);
    expect(await folder()).toBe("Play");
    putInFolder(ideas, "Brain");
    expect(await folder()).toBe("Brain");
  });

  it("goes with its tag: taken off, the first one decides, and putting it back does not pin it", async () => {
    await make(ideas);
    await toggleEntityTag("note", ID, ideas, false);
    expect(await under()).toBe("games");
    await toggleEntityTag("note", ID, ideas, true);
    expect(await under()).toBe("games");
  });

  it("stays when another tag comes off or goes on", async () => {
    await make(ideas);
    await toggleEntityTag("note", ID, games, false);
    await toggleEntityTag("note", ID, games, true);
    expect(await under()).toBe("ideas");
  });

  it("follows a merged tag and clears the pin when that tag is deleted", async () => {
    await make(ideas);
    const next = (await insertTag(userId, "drafts"))!.id;
    await joinTagsAction({ from: ideas, into: next, confirm: true });
    expect(await under()).toBe("drafts");
    expect(saved().tagIds).toEqual([personal, games, next]);
    await deleteTagAction(next);
    expect(saved().groupTagId).toBeNull();
    expect(await under()).toBe("games");
  });

  it("is refused for a tag the note does not wear", async () => {
    await make();
    await toggleEntityTag("note", ID, ideas, false);
    expect((await setNoteGroupTag(ID, ideas)).ok).toBe(false);
    expect(await under()).toBe("games");
  });

  it("refuses a stale tag id even if the note still lists it", async () => {
    await make();
    const missing = "b".repeat(24);
    saved().tagIds.push(missing);
    expect((await setNoteGroupTag(ID, missing)).ok).toBe(false);
    expect(saved().groupTagId).toBeUndefined();
  });

  it("cannot change someone else's note", async () => {
    await make(games);
    saved().userId = "another-account";
    expect((await setNoteGroupTag(ID, ideas)).ok).toBe(false);
    expect(saved().groupTagId).toBe(games);
  });
});
