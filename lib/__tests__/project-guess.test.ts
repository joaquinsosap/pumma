// Which projects the bar offers first for a task that names none.
import { describe, expect, it } from "vitest";
import { likelyProjects, matchingProjects, wordsOf } from "@/lib/project-guess";

const project = (id: string, title: string, description = "") => ({ id, title, description });
const PROJECTS = [
  project("site", "Website redesign", "The public pages and the blog"),
  project("garden", "Garden"),
  project("home", "House"),
];
let day = 0;
const task = (title: string, projectId: string | null) => ({
  title,
  projectId,
  createdAt: `2026-11-${String((day += 1)).padStart(2, "0")}`,
});
const TASKS = [
  task("Plant the tomato seeds", "garden"),
  task("Order tomato cages", "garden"),
  task("Move the blog templates", "site"),
  task("New header for the pages", "site"),
  task("Fix the kitchen tap", "home"),
];
const order = (text: string, tasks = TASKS) =>
  likelyProjects(text, tasks, PROJECTS, []).map((p) => p.id);

describe("the likeliest project", () => {
  it("is the one whose tasks use the same words", () => {
    expect(order("water the tomatoes")[0]).toBe("garden");
    expect(order("the tap leaks again")[0]).toBe("home");
  });

  it("is the one named in the line, over the one used last", () => {
    expect(order("photos for the garden")[0]).toBe("garden");
  });

  it("is the one used last when the words say nothing", () => {
    expect(order("call them back")[0]).toBe("home");
  });

  it("reads a project's own tag as its name", () => {
    const tags = [{ name: "patio", projectId: "garden" }];
    expect(likelyProjects("sweep the patio", TASKS, PROJECTS, tags)[0].id).toBe("garden");
  });

  it("offers every project once, also with no task to learn from", () => {
    expect(order("anything", []).sort()).toEqual(["garden", "home", "site"]);
    expect(order("anything").length).toBe(3);
  });

  it("leaves out a project it was not given", () => {
    expect(order("tomato", [...TASKS, task("tomato tomato", "gone")])).not.toContain("gone");
  });
});

describe("the words it goes by", () => {
  it("drops accents, a plural's end, short and everyday words", () => {
    expect(wordsOf("Las canciones del café, and the plans")).toEqual(["cancion", "cafe", "plan"]);
  });
});

describe("finding another one by its name", () => {
  const names = (q: string) =>
    matchingProjects(
      ["House", "Warehouse", "The house in Córdoba"].map((title) => ({ title })),
      q,
    ).map((p) => p.title);

  it("puts a word that starts with it before one that only has it", () => {
    expect(names("hou")).toEqual(["House", "The house in Córdoba", "Warehouse"]);
  });

  it("goes past capitals and accents, and shows all with nothing typed", () => {
    expect(names("CORDOBA")).toEqual(["The house in Córdoba"]);
    expect(names(" ")).toHaveLength(3);
    expect(names("zzz")).toEqual([]);
  });
});
