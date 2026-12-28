import { describe, expect, it } from "vitest";
import {
  folderKey,
  folderName,
  folderPatches,
  foldersOf,
  noteFolderGroups,
  noteTagGroups,
  type FolderTag,
} from "@/lib/note-folders";

const tag = (id: string, name: string, folder: string | null = null): FolderTag => ({
  id,
  name,
  color: "oklch(0.6 0.15 40)",
  folder,
});

const note = (id: string, tagIds: string[]) => ({ id, tagIds });

const personal = tag("p", "personal");
const work = tag("w", "work");
const warlord = tag("t1", "warlord");
const roblox = tag("t2", "roblox");
const ideas = tag("t3", "ideas");

describe("grouping notes by tag", () => {
  it("uses a pinned tag for just that note without rearranging its tags", () => {
    const tagIds = ["p", "t1", "t2"];
    const groups = noteTagGroups(
      [{ ...note("a", tagIds), groupTagId: "t2" }, note("b", tagIds)],
      [personal, warlord, roblox],
    );
    expect(groups.map((g) => [g.tag?.name, g.notes.map((n) => n.id)])).toEqual([
      ["roblox", ["a"]],
      ["warlord", ["b"]],
    ]);
    expect(tagIds).toEqual(["p", "t1", "t2"]);
  });

  it("never groups under Personal or Work, not even for a pin left on one", () => {
    const groups = noteTagGroups(
      [
        { ...note("a", ["t1", "p"]), groupTagId: "p" },
        { ...note("b", ["w"]), groupTagId: "w" },
      ],
      [work, personal, warlord],
    );
    expect(groups.map((g) => [g.tag?.name, g.notes.map((n) => n.id)])).toEqual([
      ["warlord", ["a"]],
      [undefined, ["b"]],
    ]);
  });

  it("ignores a pin if the tag is missing or no longer on the note", () => {
    const groups = noteTagGroups(
      [
        { ...note("a", ["p", "gone", "t1"]), groupTagId: "gone" },
        { ...note("b", ["p", "t1"]), groupTagId: "t2" },
      ],
      [personal, warlord, roblox],
    );
    expect(groups).toHaveLength(1);
    expect(groups[0].tag).toBe(warlord);
    expect(groups[0].notes.map((n) => n.id)).toEqual(["a", "b"]);
  });

  it("puts a note under its first tag that is not personal or work", () => {
    const groups = noteTagGroups(
      [note("a", ["p", "t1", "t2"]), note("b", ["t2"])],
      [personal, warlord, roblox],
    );
    expect(groups.map((g) => [g.tag?.name, g.notes.map((n) => n.id)])).toEqual([
      ["roblox", ["b"]],
      ["warlord", ["a"]],
    ]);
  });

  it("sends notes with only personal or work, or no tag at all, to No tag, last", () => {
    const groups = noteTagGroups(
      [note("a", ["p"]), note("b", []), note("c", ["t3"]), note("d", ["w", "gone"])],
      [personal, work, ideas],
    );
    expect(groups.at(-1)).toEqual({
      key: "none",
      tag: null,
      notes: [note("a", ["p"]), note("b", []), note("d", ["w", "gone"])],
    });
    expect(groups[0].tag?.name).toBe("ideas");
  });

  it("keeps the order the notes came in inside a group", () => {
    const groups = noteTagGroups(
      [note("z", ["t1"]), note("a", ["t1"]), note("m", ["t1"])],
      [warlord],
    );
    expect(groups[0].notes.map((n) => n.id)).toEqual(["z", "a", "m"]);
  });
});

describe("folder names", () => {
  it("are trimmed with inner spaces collapsed, and refused when empty or too long", () => {
    expect(folderName("  Side   projects ")).toBe("Side projects");
    expect(folderName("   ")).toBeNull();
    expect(folderName("x".repeat(41))).toBeNull();
  });

  it("are one folder whatever the case", () => {
    expect(folderKey("Games")).toBe(folderKey(" games "));
  });

  it("drop invisible characters, so a name of only those is no name", () => {
    expect(folderName("\u200B\u200B")).toBeNull();
    expect(folderName("Ga\u200Bmes")).toBe("Games");
    expect(folderKey("Ga\u200Bmes")).toBe(folderKey("games"));
  });
});

describe("the folders the tags make", () => {
  it("gathers the tags sharing a folder name, spelled as the first one has it", () => {
    const folders = foldersOf([
      tag("t1", "warlord", "Games"),
      tag("t2", "roblox", "games"),
      tag("t3", "ideas", "Brain"),
      tag("t4", "loose"),
    ]);
    expect(folders.map((f) => [f.name, f.tags.map((t) => t.name)])).toEqual([
      ["Brain", ["ideas"]],
      ["Games", ["warlord", "roblox"]],
    ]);
  });

  it("never counts personal or work, even if one carries a folder", () => {
    expect(foldersOf([tag("p", "personal", "Life")])).toEqual([]);
  });
});

describe("grouping notes by folder", () => {
  const tags = [
    personal,
    tag("t1", "warlord", "Games"),
    tag("t2", "roblox", "Games"),
    tag("t3", "ideas", "Brain"),
    tag("t4", "pumma"),
  ];

  it("puts a note in the folder of its first tag that has one", () => {
    const groups = noteFolderGroups(
      [note("a", ["p", "t4", "t3", "t1"]), note("b", ["t2"])],
      tags,
    );
    const byFolder = Object.fromEntries(
      groups.map((g) => [g.folder?.name ?? "loose", g.notes.map((n) => n.id)]),
    );
    expect(byFolder).toEqual({ Brain: ["a"], Games: ["b"] });
  });

  it("prefers the pinned tag's folder only while the note wears it", () => {
    const groups = noteFolderGroups(
      [
        { ...note("a", ["t1", "t3"]), groupTagId: "t3" },
        { ...note("b", ["t1"]), groupTagId: "t3" },
        { ...note("c", ["t4", "t1"]), groupTagId: "t4" },
      ],
      tags,
    );
    expect(groups.map((g) => [g.folder?.name, g.notes.map((n) => n.id)])).toEqual([
      ["Brain", ["a"]],
      ["Games", ["b", "c"]],
    ]);
  });

  it("leaves notes whose tags have no folder in Not in a folder, last", () => {
    const groups = noteFolderGroups([note("a", ["t4"]), note("b", ["p"])], tags);
    expect(groups.at(-1)).toEqual({
      key: "loose",
      folder: null,
      notes: [note("a", ["t4"]), note("b", ["p"])],
    });
  });

  it("shows a folder with no notes yet, so a new one is there to see", () => {
    const groups = noteFolderGroups([], tags);
    expect(groups.map((g) => g.folder?.name)).toEqual(["Brain", "Games"]);
  });
});

describe("putting tags in a folder", () => {
  it("moves a tag out of the folder it was in", () => {
    const tags = [tag("t1", "warlord", "Games"), tag("t2", "roblox")];
    expect(folderPatches(tags, "Roblox stuff", ["t1", "t2"])).toEqual([
      { id: "t1", folder: "Roblox stuff" },
      { id: "t2", folder: "Roblox stuff" },
    ]);
  });

  it("joins an existing folder under the spelling it already has", () => {
    const tags = [tag("t1", "warlord", "Games"), tag("t2", "roblox")];
    expect(folderPatches(tags, "games", ["t2"])).toEqual([
      { id: "t2", folder: "Games" },
    ]);
  });

  it("never puts personal or work in a folder", () => {
    expect(folderPatches([personal, work, ideas], "Brain", ["p", "w", "t3"])).toEqual([
      { id: "t3", folder: "Brain" },
    ]);
  });

  it("takes out the folder's other tags only when asked for the exact set", () => {
    const tags = [tag("t1", "warlord", "Games"), tag("t2", "roblox", "Games")];
    expect(folderPatches(tags, "Games", ["t1"])).toEqual([]);
    expect(folderPatches(tags, "Games", ["t1"], { exact: true })).toEqual([
      { id: "t2", folder: null },
    ]);
  });

  it("writes nothing for a tag already in the folder", () => {
    const tags = [tag("t1", "warlord", "Games")];
    expect(folderPatches(tags, "Games", ["t1"])).toEqual([]);
  });
});
