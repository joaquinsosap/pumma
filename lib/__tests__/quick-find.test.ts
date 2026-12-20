import { describe, expect, it } from "vitest";
import {
  findItemsFrom,
  foldWithMap,
  parseFindQuery,
  quickFind,
  snippetAround,
  type FindItem,
} from "@/lib/quick-find";
import type { Note } from "@/lib/schemas";

const ctx = {
  tagNames: new Map([
    ["t-war", "warlord"],
    ["t-rob", "roblox"],
    ["t-per", "personal"],
  ]),
  projectTitles: new Map([["p-farm", "Farmer to Warlord"]]),
};

const item = (over: Partial<FindItem> & { id: string; title: string }): FindItem => ({
  kind: "task",
  text: "",
  tagIds: [],
  projectId: null,
  done: false,
  boost: 0,
  updatedAt: "2026-12-01",
  ...over,
});

const ids = (hits: { item: FindItem }[]) => hits.map((h) => h.item.id);

describe("what quick find matches", () => {
  it("finds titles in the shell and adds body matches on the full pass", () => {
    const task = {
      id: "a", title: "Call Taylor", tagIds: [], status: "todo" as const,
      due: null, projectId: null, createdAt: "2026-12-01", updatedAt: null,
      timerStartedAt: null, timeSpentSec: 0,
    };
    const light = findItemsFrom({ tasks: [task] });
    expect(ids(quickFind(light, "Taylor", ctx))).toEqual(["a"]);
    expect(ids(quickFind(light, "invoice", ctx))).toEqual([]);
    const full = findItemsFrom({
      tasks: [{ ...task, subtasks: [{ id: "s", title: "Send invoice", done: false }] }],
    });
    expect(ids(quickFind(full, "invoice", ctx))).toEqual(["a"]);
  });

  it("needs every word somewhere, in any order", () => {
    const items = [
      item({ id: "a", title: "Buy oat milk" }),
      item({ id: "b", title: "Buy bread" }),
      item({ id: "c", title: "Milk the cows", text: "buy a bucket first" }),
    ];
    expect(ids(quickFind(items, "milk buy", ctx))).toEqual(["a", "c"]);
  });

  it("reads #word as a tag's start, and only tags", () => {
    const items = [
      item({ id: "a", title: "Camp fights", tagIds: ["t-war"] }),
      item({ id: "b", title: "warlord balance notes" }),
    ];
    expect(ids(quickFind(items, "#war", ctx))).toEqual(["a"]);
    expect(ids(quickFind(items, "#lord", ctx))).toEqual([]);
  });

  it("finds a task by its project's name", () => {
    const items = [item({ id: "a", title: "Price list", projectId: "p-farm" })];
    expect(quickFind(items, "farmer", ctx)[0]?.field).toBe("project");
  });

  it("finds nothing for an empty box or a lone #", () => {
    const items = [item({ id: "a", title: "Anything" })];
    expect(quickFind(items, "   ", ctx)).toEqual([]);
    expect(quickFind(items, "#", ctx)).toEqual([]);
    expect(parseFindQuery("Café #Work x")).toEqual({ words: ["cafe", "x"], tags: ["work"] });
  });

  it("ignores case and accents", () => {
    const items = [item({ id: "a", title: "Café con Sofía" })];
    expect(ids(quickFind(items, "CAFE sofia", ctx))).toEqual(["a"]);
  });

  it("finds a Greek word whatever form its last sigma takes", () => {
    const items = [item({ id: "a", title: "ΟΔΟΣ" }), item({ id: "b", title: "οδός" })];
    expect(ids(quickFind(items, "οδος", ctx)).sort()).toEqual(["a", "b"]);
    expect(ids(quickFind(items, "ΟΔΟΣ", ctx)).sort()).toEqual(["a", "b"]);
  });
});

describe("the order of what it finds", () => {
  it("puts a title match above a match in the text", () => {
    const items = [
      item({ id: "text", title: "Weekly review", text: "the budget is tight" }),
      item({ id: "title", title: "Budget for Q1" }),
    ];
    expect(ids(quickFind(items, "budget", ctx))).toEqual(["title", "text"]);
  });

  it("puts a title that starts with the word above one that has it later", () => {
    const items = [
      item({ id: "later", title: "Fix the hero section" }),
      item({ id: "start", title: "Hero copy" }),
    ];
    expect(ids(quickFind(items, "hero", ctx))).toEqual(["start", "later"]);
  });

  it("counts a word start anywhere in the title, not only the first place the letters appear", () => {
    const items = [
      item({ id: "inside", title: "A superhero cape" }),
      item({ id: "word", title: "Superhero hero badge" }),
    ];
    expect(ids(quickFind(items, "hero", ctx))).toEqual(["word", "inside"]);
  });

  it("puts a tag match above a project match", () => {
    const items = [
      item({ id: "project", title: "Price list", projectId: "p-farm", updatedAt: "2026-12-09" }),
      item({ id: "tag", title: "Camp fights", tagIds: ["t-war"], updatedAt: "2026-11-01" }),
    ];
    expect(ids(quickFind(items, "arlord", ctx))).toEqual(["tag", "project"]);
  });

  it("leaves finished tasks out unless asked for, and puts them last when in", () => {
    const items = [
      item({ id: "done", title: "Ship the release", done: true }),
      item({ id: "open", title: "Ship notes later" }),
    ];
    expect(ids(quickFind(items, "ship", ctx))).toEqual(["open"]);
    expect(ids(quickFind(items, "ship", ctx, { includeDone: true }))).toEqual([
      "open",
      "done",
    ]);
  });

  it("breaks a tie by the newest change", () => {
    const items = [
      item({ id: "old", title: "Plan trip", updatedAt: "2026-11-01" }),
      item({ id: "new", title: "Plan trip", updatedAt: "2026-12-05" }),
    ];
    expect(ids(quickFind(items, "plan", ctx))).toEqual(["new", "old"]);
  });
});

describe("what it marks", () => {
  it("marks the matched letters of the title, accents and all", () => {
    const [hit] = quickFind([item({ id: "a", title: "Sofía's café" })], "cafe", ctx);
    expect(hit.titleRanges).toEqual([[8, 12]]);
    expect("Sofía's café".slice(8, 12)).toBe("café");
  });

  it("maps folded letters back to where they came from", () => {
    const { folded, start, end } = foldWithMap("Año");
    expect(folded).toBe("ano");
    expect([start[1], end[1]]).toEqual([1, 2]);
  });

  it("shows the line around a match that is only in the text, cut at spaces", () => {
    const body =
      "First line about nothing much at all here. Then the camp should feel like a warlord fortress with archers on the walls and more words after that to cut away, then a long tail of plain words that runs well past the window the line is cut to.";
    const [hit] = quickFind(
      [item({ id: "a", kind: "note", title: "Camp fights", text: body })],
      "fortress",
      ctx,
    );
    expect(hit.field).toBe("text");
    expect(hit.snippet?.text.startsWith("…")).toBe(true);
    expect(hit.snippet?.text.endsWith("…")).toBe(true);
    const [from, to] = hit.snippet!.ranges[0];
    expect(hit.snippet!.text.slice(from, to)).toBe("fortress");
  });

  it("has no line to show when nothing is in the text", () => {
    expect(snippetAround("short note", "missing", ["missing"])).toBeNull();
  });

  it("never cuts an emoji in half when there is no space to cut at", () => {
    const shown = snippetAround("😀".repeat(30) + "xfortress", "fortress", ["fortress"]);
    const body = shown!.text.replace(/^…/, "");
    const first = body.charCodeAt(0);
    expect(first >= 0xdc00 && first <= 0xdfff).toBe(false);
    expect(body.endsWith("fortress")).toBe(true);
  });

  it("finds the line deep inside a long text, with or without letters that folding merges", () => {
    for (const lead of ["", "Cafe\u0301 "]) {
      const body = lead + "word ".repeat(400) + "the fortress gate" + " tail".repeat(100);
      const shown = snippetAround(body, "fortress", ["fortress"])!;
      expect(shown.text.startsWith("…")).toBe(true);
      expect(shown.text.endsWith("…")).toBe(true);
      const [from, to] = shown.ranges[0];
      expect(shown.text.slice(from, to)).toBe("fortress");
    }
  });

  it("builds the line only for the hits a caller will show", () => {
    const items = Array.from({ length: 5 }, (_, i) =>
      item({ id: `n${i}`, kind: "note", title: `Note ${i}`, text: "about the fortress walls" }),
    );
    const hits = quickFind(items, "fortress", ctx, { snippetsPerKind: 2 });
    expect(hits).toHaveLength(5);
    expect(hits.filter((h) => h.snippet).length).toBe(2);
    expect(hits.slice(0, 2).every((h) => h.snippet)).toBe(true);
  });
});

describe("what it searches", () => {
  const note: Note = {
    id: "n1",
    userId: "u1",
    title: "Diary, december",
    body: "the year in one page",
    tagIds: [],
    pinned: false,
    color: null,
    lifeArea: "personal",
    createdAt: "2026-12-01",
    updatedAt: "2026-12-08",
  };

  it("never finds a hidden note, by its title or its text", () => {
    const notes = [
      note,
      { ...note, id: "n2", title: "Diary, november", hidden: true },
      { ...note, id: "n3", title: "Diary, october", hidden: false },
    ];
    const items = findItemsFrom({ notes });
    expect(ids(quickFind(items, "diary", ctx))).toEqual(["n1", "n3"]);
    expect(ids(quickFind(items, "year page", ctx))).toEqual(["n1", "n3"]);
  });
});
