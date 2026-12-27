import { describe, expect, it } from "vitest";
import {
  againRows,
  ALL_ROW,
  firstRows,
  IDEA_ROW,
  LEAVE_ROW,
  MOVE_ROW,
  pickOf,
  RECENT_TAGS,
  rowOf,
  tagsByUse,
  WHY_ROW,
} from "@/lib/share/menu";

type MenuTag = Parameters<typeof rowOf>[0];
const tag = (name: string, over: Partial<MenuTag> = {}): MenuTag => ({
  id: name,
  name,
  projectId: null,
  isProjectPrimary: false,
  ...over,
});
const used = (createdAt: string, order: number, ...tagIds: string[]) => ({
  createdAt,
  order,
  tagIds,
});
const names = (tags: MenuTag[]) => tags.map((t) => t.name);

describe("the tags a phone offers", () => {
  it("come in the order they were used, the last one first", () => {
    const tags = [tag("a"), tag("b"), tag("c"), tag("never")];
    const items = [
      used("2026-12-20", -1, "a"),
      used("2026-12-25", -5, "b"),
      used("2026-12-25", -9, "c", "a"),
    ];
    expect(names(tagsByUse(tags, items))).toEqual(["a", "c", "b", "never"]);
  });

  it("hold one tag per project, and none that would file it where they can only look", () => {
    const tags = [
      tag("roblox", { projectId: "p", isProjectPrimary: true }),
      tag("game", { projectId: "p" }),
      tag("theirs", { projectId: "q", isProjectPrimary: true, viewOnly: true }),
    ];
    expect(names(tagsByUse(tags, []))).toEqual(["roblox"]);
  });

  it("leave out personal, work and the two marks a share gets by itself", () => {
    const tags = ["personal", "Work", "shared", "idea", "music"].map((n) => tag(n));
    expect(names(tagsByUse(tags, []))).toEqual(["music"]);
  });
});

describe("the rows", () => {
  const many = Array.from({ length: RECENT_TAGS + 1 }, (_, i) => tag(`t${i}`));

  it("show the last few tags, the idea, the words, and the rest behind one row", () => {
    const rows = firstRows(many);
    expect(rows).toHaveLength(RECENT_TAGS + 3);
    expect(rows.slice(-3)).toEqual([IDEA_ROW, WHY_ROW, ALL_ROW]);
    expect(firstRows([tag("a")])).toEqual(["#a", IDEA_ROW, WHY_ROW]);
  });

  it("start with leaving it alone when it was shared before", () => {
    expect(againRows(many)).toEqual([LEAVE_ROW, WHY_ROW, MOVE_ROW]);
  });

  it("say what the shortcut on the phone looks for", () => {
    expect(WHY_ROW.startsWith("Say why")).toBe(true);
    for (const row of [ALL_ROW, MOVE_ROW]) expect(row).toContain("my tags");
    for (const row of [IDEA_ROW, LEAVE_ROW, WHY_ROW]) expect(row).not.toContain("my tags");
  });

  it("are read back as what was pressed", () => {
    const tags = [tag("roblox", { id: "id1", projectId: "p", isProjectPrimary: true })];
    expect(pickOf(rowOf(tags[0]), tags)).toEqual({ is: "tag", tagId: "id1" });
    expect(pickOf(IDEA_ROW, tags)).toEqual({ is: "idea" });
    for (const row of [LEAVE_ROW, "#gone", ""]) {
      expect(pickOf(row, tags)).toEqual({ is: "nothing" });
    }
  });
});
