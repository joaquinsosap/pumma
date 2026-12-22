import { describe, expect, it } from "vitest";
import {
  isBuiltInTag,
  isLifeTagTwin,
  releaseOrphans,
  tagDeleteBlock,
} from "@/lib/tag-protection";

describe("tagDeleteBlock", () => {
  it("refuses the two life tags, whatever their stored flag says", () => {
    // The bug this replaces: an account whose life tags predate `isDefault`
    // was offered a delete button the server then refused.
    expect(tagDeleteBlock({ name: "personal" })).toMatch(/life tag/);
    expect(tagDeleteBlock({ name: "work" })).toMatch(/life tag/);
    expect(tagDeleteBlock({ name: "PERSONAL" })).toMatch(/life tag/);
    expect(tagDeleteBlock({ name: " work " })).toMatch(/life tag/);
  });

  it("refuses a project's own tag and says what to do instead", () => {
    expect(tagDeleteBlock({ name: "website", isProjectPrimary: true })).toMatch(
      /delete the project/,
    );
  });

  it("points to leaving, not deleting, for a project somebody else shares", () => {
    const line = tagDeleteBlock({
      name: "game-dev",
      isProjectPrimary: true,
      joined: true,
    });
    expect(line).toMatch(/leave the project/);
    expect(line).not.toMatch(/delete the project/);
  });

  it("allows an ordinary tag, including one a stale flag once protected", () => {
    // "notes" carried isDefault: true on a real account and could not be
    // deleted. It is an ordinary label and must be deletable.
    expect(tagDeleteBlock({ name: "notes" })).toBeNull();
    expect(tagDeleteBlock({ name: "idea" })).toBeNull();
  });
});

describe("isBuiltInTag", () => {
  it("badges only the life tags", () => {
    expect(isBuiltInTag({ name: "personal" })).toBe(true);
    expect(isBuiltInTag({ name: "work" })).toBe(true);
    expect(isBuiltInTag({ name: "notes" })).toBe(false);
    expect(isBuiltInTag({ name: "finance" })).toBe(false);
  });
});

describe("what the auto-cleaner may sweep", () => {
  // findUnusedTags filters on tagDeleteBlock, so these are the same rulings
  // the sweep obeys. The project-primary case is the one that was open: an
  // unused project tag was eligible for automatic deletion, and a project is
  // required to keep exactly one.
  const sweepable = (tag: { name: string; isProjectPrimary?: boolean }) =>
    tagDeleteBlock(tag) === null;

  it("never sweeps a life tag or a project's own tag", () => {
    expect(sweepable({ name: "work" })).toBe(false);
    expect(sweepable({ name: "personal" })).toBe(false);
    expect(sweepable({ name: "website", isProjectPrimary: true })).toBe(false);
  });

  it("may sweep an ordinary unused tag", () => {
    expect(sweepable({ name: "leftover" })).toBe(true);
  });
});

describe("a tag whose project is gone", () => {
  const own = { name: "website", projectId: "p1", isProjectPrimary: true };

  it("can be deleted, since nothing is left for it to protect", () => {
    const [tag] = releaseOrphans([own], new Set());
    expect(tagDeleteBlock(tag)).toBeNull();
  });

  it("stays protected while its project is there", () => {
    const [tag] = releaseOrphans([own], new Set(["p1"]));
    expect(tagDeleteBlock(tag)).toMatch(/delete the project/);
  });

  it("is released when it names no project at all", () => {
    const [tag] = releaseOrphans(
      [{ name: "website", projectId: null, isProjectPrimary: true }],
      new Set(["p1"]),
    );
    expect(tagDeleteBlock(tag)).toBeNull();
  });

  it("leaves a life tag refused and an ordinary tag alone", () => {
    const tags = [{ name: "work" }, { name: "idea", projectId: "gone" }];
    const out = releaseOrphans(tags, new Set());
    expect(tagDeleteBlock(out[0])).toMatch(/life tag/);
    expect(out[1]).toBe(tags[1]);
  });
});

describe("isLifeTagTwin", () => {
  it("knows a numbered copy of a life tag", () => {
    expect(isLifeTagTwin("personal2")).toBe(true);
    expect(isLifeTagTwin("Work3")).toBe(true);
  });

  it("leaves the life tags and other names alone", () => {
    expect(isLifeTagTwin("personal")).toBe(false);
    expect(isLifeTagTwin("personal-finance")).toBe(false);
    expect(isLifeTagTwin("finance2")).toBe(false);
  });

  it("lets a project's own tag go when it is only a numbered life tag", () => {
    expect(
      tagDeleteBlock({ name: "personal2", isProjectPrimary: true }),
    ).toBeNull();
    expect(
      tagDeleteBlock({ name: "finance2", isProjectPrimary: true }),
    ).toMatch(/delete the project/);
  });
});
