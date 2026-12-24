// Sorting a project's tags into categories.
import { describe, expect, it } from "vitest";
import {
  categoriesOf,
  nameIsTaken,
  nextColor,
  sortedInto,
} from "@/lib/project-categories";
import type { ProjectCategory } from "@/lib/schemas";
import { TAG_PALETTE } from "@/lib/types";

const category = (
  id: string,
  over: Partial<ProjectCategory> = {},
): ProjectCategory => ({
  id,
  name: id,
  color: TAG_PALETTE[0],
  x: 0.5,
  y: 0.5,
  tagIds: [],
  ...over,
});

const ALL = [
  category("fighting", { tagIds: ["combat", "animals"] }),
  category("world", { tagIds: ["maps", "animals"] }),
  category("players"),
];

describe("putting a tag into categories", () => {
  it("has it in exactly these, and leaves the other tags", () => {
    const next = sortedInto(ALL, "animals", ["world", "players"]);
    expect(categoriesOf(next, "animals")).toEqual(["world", "players"]);
    expect(categoriesOf(next, "combat")).toEqual(["fighting"]);
    expect(categoriesOf(next, "maps")).toEqual(["world"]);
  });

  it("takes it out of all of them", () => {
    expect(categoriesOf(sortedInto(ALL, "animals", []), "animals")).toEqual([]);
  });

  it("changes nothing when it is there already", () => {
    const next = sortedInto(ALL, "animals", ["fighting", "world"]);
    next.forEach((c, i) => expect(c).toBe(ALL[i]));
  });

  it("does not know a category that is not there", () => {
    expect(categoriesOf(sortedInto(ALL, "maps", ["gone"]), "maps")).toEqual([]);
  });
});

describe("a category's name", () => {
  it("is taken whatever the capitals and the space around it", () => {
    expect(nameIsTaken(ALL, " World ")).toBe(true);
    expect(nameIsTaken(ALL, "worlds")).toBe(false);
  });

  it("is not taken by itself, so its capitals can be changed", () => {
    expect(nameIsTaken(ALL, "World", "world")).toBe(false);
    expect(nameIsTaken(ALL, "World", "players")).toBe(true);
  });
});

describe("a new category's colour", () => {
  it("is one that no other has", () => {
    expect(nextColor([])).toBe(TAG_PALETTE[0]);
    expect(nextColor([category("a")])).toBe(TAG_PALETTE[1]);
  });

  it("is the least used one when all of them are", () => {
    const used = TAG_PALETTE.map((color, i) => category(`${i}`, { color }));
    const twice = used.filter((_, i) => i !== 3);
    expect(nextColor([...used, ...twice])).toBe(TAG_PALETTE[3]);
  });
});
