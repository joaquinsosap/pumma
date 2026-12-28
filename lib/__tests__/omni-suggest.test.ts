import { describe, it, expect } from "vitest";
import {
  activeToken,
  applyCompletion,
  bareHashTags,
  captureProjectId,
  countTagUse,
  rankTags,
  suggestCompletions,
  tagSuggestions,
} from "@/lib/omni-suggest";

const tags = [
  { name: "health", color: "#0f0" },
  { name: "home-office", color: "#00f" },
  { name: "work", color: "#f00" },
];

const words = (text: string, caret = text.length) =>
  suggestCompletions(text, caret, tags).map((s) => s.word);

describe("activeToken", () => {
  it("finds the hash the caret is still inside", () => {
    expect(activeToken("pay rent #fin", 13)).toEqual({
      start: 9,
      end: 13,
      fragment: "fin",
    });
  });

  it("treats a bare # as the start of one", () => {
    expect(activeToken("pay rent #", 10)?.fragment).toBe("");
  });

  it("lets a space close it", () => {
    expect(activeToken("pay rent #work now", 18)).toBeNull();
  });

  it("has nothing to say about plain prose", () => {
    expect(activeToken("pay rent tomorrow", 17)).toBeNull();
  });

  it("follows the caret, not the end of the line", () => {
    // Caret inside "#he", with more text after it.
    expect(activeToken("call #he about it", 8)?.fragment).toBe("he");
  });
});

describe("suggestCompletions", () => {
  it("narrows as you type", () => {
    expect(words("#h")).toContain("health");
    // "hea" trails as a new-tag offer: a name that is a prefix of an existing
    // tag still has to be creatable.
    expect(words("#hea")).toEqual(["health", "hea"]);
  });

  it("offers your own tags before the bar's own words", () => {
    const all = words("#h");
    expect(all.indexOf("health")).toBeLessThan(all.indexOf("high"));
  });

  it("puts an exact name first even when longer ones extend it", () => {
    const extended = [...tags, { name: "workshop", color: "#ff0" }];
    const got = suggestCompletions("#work", 5, extended).map((s) => s.word);
    expect(got[0]).toBe("work");
  });

  it("offers to invent a tag, but never one that exists", () => {
    expect(suggestCompletions("#groceries", 10, tags).at(-1)).toEqual({
      word: "groceries",
      kind: "new",
    });
    expect(words("#health")).not.toContain("health!");
    expect(
      suggestCompletions("#health", 7, tags).filter((s) => s.kind === "new"),
    ).toEqual([]);
  });

  it("says nothing when the caret is not in a token", () => {
    expect(words("just a task")).toEqual([]);
    expect(words("#work done")).toEqual([]);
  });

  it("stays within the row it has to fit in", () => {
    expect(suggestCompletions("#", 1, tags, 4)).toHaveLength(4);
  });
});

describe("applyCompletion", () => {
  it("replaces the fragment and leaves the caret past a space", () => {
    const res = applyCompletion("pay rent #fin", 13, {
      word: "finance",
      kind: "new",
    });
    expect(res.text).toBe("pay rent #finance ");
    expect(res.caret).toBe(18);
  });

  it("keeps whatever followed the caret, without doubling the space", () => {
    // This used to assert "call #health  about it" — two spaces — which was a
    // wart the test had frozen in place rather than a behaviour anyone wanted.
    const res = applyCompletion("call #he about it", 8, {
      word: "health",
      kind: "tag",
    });
    expect(res.text).toBe("call #health about it");
  });

  it("appends the tag when there is no token, spacing it properly", () => {
    // Tapping a tag chip while looking at "my task" plainly means "tag this",
    // so it appends rather than doing nothing.
    const res = applyCompletion("my task", 7, { word: "tag", kind: "tag" });
    expect(res.text).toBe("my task #tag ");
    expect(res.caret).toBe(res.text.length);
  });

  it("does not double the space when one is already there", () => {
    expect(
      applyCompletion("my task ", 8, { word: "tag", kind: "tag" }).text,
    ).toBe("my task #tag ");
  });

  it("adds no leading space at the very start", () => {
    expect(applyCompletion("", 0, { word: "tag", kind: "tag" }).text).toBe(
      "#tag ",
    );
  });

  it("appends at the caret, keeping what follows", () => {
    const res = applyCompletion("pay rent today", 8, {
      word: "finance",
      kind: "tag",
    });
    expect(res.text).toBe("pay rent #finance today");
  });
});

describe("tagSuggestions", () => {
  it("offers the tags themselves, for the bar's resting state", () => {
    expect(tagSuggestions(tags).map((s) => s.word)).toEqual([
      "health",
      "home-office",
      "work",
    ]);
    expect(tagSuggestions(tags)[0].kind).toBe("tag");
    expect(tagSuggestions(tags)[0].color).toBe("#0f0");
  });

  it("stays within the row it has to fit in", () => {
    expect(tagSuggestions(tags, 2)).toHaveLength(2);
  });
});

describe("the row of tags on the keyboard", () => {
  const own = [
    { id: "personal", name: "personal" },
    { id: "work", name: "work" },
    { id: "health", name: "health" },
    { id: "ui", name: "ui" },
    { id: "bug", name: "bug" },
    { id: "lore", name: "lore" },
    { id: "warlord", name: "warlord", projectId: "p1", isProjectPrimary: true },
    { id: "season-2", name: "season-2", projectId: "p1" },
    { id: "shop", name: "shop", projectId: "p2", isProjectPrimary: true },
  ];
  const task = (projectId: string | null, ...tagIds: string[]) => ({
    projectId,
    tagIds,
  });
  const use = countTagUse(
    [
      task("p1", "personal", "warlord", "bug"),
      task("p1", "personal", "warlord", "bug", "ui"),
      task("p1", "personal", "warlord", "bug", "ui"),
      task("p2", "work", "shop", "health"),
      task(null, "personal", "health"),
      task(null, "personal", "health"),
      task(null, "personal", "health"),
    ],
    [
      { tagIds: ["personal", "warlord", "lore"] },
      { tagIds: ["personal", "warlord", "health"], hidden: true },
    ],
    own,
  );
  const row = (projectId: string | null, taken: string[] = [], limit = 12) => {
    const got = rankTags(own, use, projectId, taken, limit);
    return {
      own: got.own.map((t) => t.name),
      rest: got.rest.map((t) => t.name),
    };
  };

  it("offers what the project uses, most used first, notes counted and hidden ones not", () => {
    expect(row("p1", ["warlord"]).own).toEqual(["bug", "ui", "lore"]);
  });

  it("never offers a tag that is on the capture already", () => {
    expect(row("p1", ["warlord", "bug"]).own).toEqual(["ui", "lore"]);
    expect(row(null, ["health"]).rest).not.toContain("health");
  });

  it("leaves out the project's own tag on its page, and every other project's", () => {
    const { own: used, rest } = row("p1");
    expect([...used, ...rest]).not.toContain("warlord");
    expect([...used, ...rest]).not.toContain("shop");
  });

  it("fills a short row, the project's unused tags first and Personal and Work last", () => {
    expect(row("p1", ["warlord"]).rest).toEqual([
      "season-2",
      "health",
      "personal",
    ]);
  });

  it("does not fill a row the project fills itself", () => {
    const labels = Array.from({ length: 8 }, (_, i) => ({
      id: `l${i}`,
      name: `l${i}`,
    }));
    const many = [...own, ...labels];
    const busy = countTagUse(
      [task("p1", ...labels.map((l) => l.id))],
      [],
      many,
    );
    const got = rankTags(many, busy, "p1", []);
    expect(got.own).toHaveLength(8);
    expect(got.rest).toEqual([]);
  });

  it("gives a project with no history the tags used most elsewhere", () => {
    expect(row("new")).toEqual({
      own: [],
      rest: ["health", "bug", "ui", "lore", "personal", "work"],
    });
  });

  it("without a project goes by use everywhere, Personal and Work last", () => {
    expect(row(null).rest.slice(0, 3)).toEqual([
      "health",
      "warlord",
      "bug",
    ]);
    expect(row(null).rest.slice(-2)).toEqual(["personal", "work"]);
  });

  it("keeps the list's order for somebody who has used nothing yet", () => {
    const none = countTagUse([], [], own);
    expect(rankTags(own, none, null, [], 3).rest.map((t) => t.name)).toEqual([
      "health",
      "ui",
      "bug",
    ]);
  });

  it("takes the project from the last project tag, then from the page", () => {
    expect(captureProjectId(["warlord", "shop"], own)).toBe("p2");
    expect(captureProjectId(["warlord"], own, "p2")).toBe("p1");
    expect(captureProjectId(["bug"], own, "p2")).toBe("p2");
    expect(captureProjectId(["bug"], own)).toBeNull();
  });

  it("does not take Personal or Work for a project", () => {
    const filed = [{ id: "work", name: "work", projectId: "p9" }];
    expect(captureProjectId(["work"], filed)).toBeNull();
    // Nor does a note belong to one by it.
    const noted = countTagUse([], [{ tagIds: ["work"] }], filed);
    expect(noted.byProject).toEqual({});
  });

  it("never counts Personal or Work among what a project uses, however often it carries them", () => {
    expect(use.all.personal).toBeGreaterThan(use.all.bug);
    expect(row("p1").own).not.toContain("personal");
  });

  it("counts a tag once for each thing that carries it", () => {
    const twice = countTagUse([task("p1", "bug", "bug")], [], own);
    expect(twice.byProject.p1.bug).toBe(1);
  });

  it("falls back to other tags once all of the project's are on the capture", () => {
    const all = ["warlord", "bug", "ui", "lore", "season-2"];
    expect(row("p1", all)).toEqual({
      own: [],
      rest: ["health", "personal", "work"],
    });
  });

  it("offers nothing outside the list it was given, even if the project uses it", () => {
    const offered = own.filter((t) => t.id !== "bug");
    const got = rankTags(offered, use, "p1", ["warlord"]);
    expect(got.own.map((t) => t.name)).toEqual(["ui", "lore"]);
  });

  it("is an empty row for somebody with no tags", () => {
    expect(rankTags([], countTagUse([], [], []), "p1", [])).toEqual({
      own: [],
      rest: [],
    });
  });

  it("opens a bare # in the row's order, with what the row left out behind it", () => {
    const taken = ["warlord", "bug"];
    const got = bareHashTags(own, rankTags(own, use, "p1", taken), taken);
    expect(got.map((t) => t.name)).toEqual([
      "ui",
      "lore",
      "season-2",
      "health",
      "personal",
      "work",
      "shop",
    ]);
  });
});
