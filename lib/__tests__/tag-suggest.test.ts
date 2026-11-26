import { describe, expect, it } from "vitest";
import {
  canCreateTag,
  filterTagsByName,
  suggestTags,
  tagQuery,
} from "@/lib/tag-suggest";

const tags = [
  { id: "t-work", name: "work" },
  { id: "t-personal", name: "personal" },
  { id: "t-idea", name: "idea" },
  { id: "t-roblox", name: "roblox", projectId: "p-war" },
  { id: "t-warlord", name: "warlord", projectId: "p-war" },
  { id: "t-web", name: "website-redesign", projectId: "p-web" },
  { id: "t-bug", name: "bug" },
];

const ids = (list: { id: string }[]) => list.map((t) => t.id);

describe("suggestTags", () => {
  it("never offers the life tags or a tag already on", () => {
    const got = ids(suggestTags(tags, ["t-idea"], ""));
    expect(got).not.toContain("t-work");
    expect(got).not.toContain("t-personal");
    expect(got).not.toContain("t-idea");
  });

  it("puts names that start with what was typed before names that only contain it", () => {
    expect(ids(suggestTags(tags, [], "w"))).toEqual(["t-warlord", "t-web"]);
    expect(ids(suggestTags(tags, [], "ro"))).toEqual(["t-roblox"]);
    expect(ids(suggestTags(tags, [], "o"))).toEqual(["t-roblox", "t-warlord"]);
  });

  it("matches without caring about case or spaces around the text", () => {
    expect(ids(suggestTags(tags, [], "  BUG "))).toEqual(["t-bug"]);
  });

  it("with nothing typed, offers the project's own tags first, then labels, then other projects'", () => {
    expect(ids(suggestTags(tags, [], "", "p-war"))).toEqual([
      "t-roblox",
      "t-warlord",
      "t-idea",
      "t-bug",
      "t-web",
    ]);
  });

  it("with nothing typed and no project, labels come before project tags", () => {
    expect(ids(suggestTags(tags, [], ""))).toEqual([
      "t-idea",
      "t-bug",
      "t-roblox",
      "t-warlord",
      "t-web",
    ]);
  });
});

describe("canCreateTag", () => {
  it("allows a name no tag has", () => {
    expect(canCreateTag(tags, "groceries")).toBe(true);
  });

  it("refuses a name that exists, whatever its case", () => {
    expect(canCreateTag(tags, "Roblox")).toBe(false);
    expect(canCreateTag(tags, " work ")).toBe(false);
  });

  it("refuses nothing typed and names over 40 characters", () => {
    expect(canCreateTag(tags, "   ")).toBe(false);
    expect(canCreateTag(tags, "x".repeat(41))).toBe(false);
  });
});

describe("tagQuery", () => {
  it("drops the # the capture bar uses, and spaces and case", () => {
    expect(tagQuery("  #Roblox ")).toBe("roblox");
    expect(tagQuery("##idea")).toBe("idea");
  });
});

describe("typing # in the box", () => {
  it("still finds the tag", () => {
    expect(ids(suggestTags(tags, [], "#bu"))).toEqual(["t-bug"]);
  });

  it("does not offer to make a tag named with the #", () => {
    expect(canCreateTag(tags, "#bug")).toBe(false);
  });

  it("does not offer a word the capture bar reads, like a day", () => {
    expect(canCreateTag(tags, "friday")).toBe(false);
    expect(canCreateTag(tags, "high")).toBe(false);
  });
});

describe("filterTagsByName", () => {
  it("keeps life and project tags too, names that start with it first", () => {
    expect(ids(filterTagsByName(tags, "r"))).toEqual([
      "t-roblox",
      "t-work",
      "t-personal",
      "t-warlord",
      "t-web",
    ]);
  });

  it("gives the whole list back when nothing is typed", () => {
    expect(filterTagsByName(tags, " # ")).toHaveLength(tags.length);
  });
});
