import { describe, it, expect } from "vitest";
import {
  projectTagSlug,
  uniqueTagName,
  projectIdFromTags,
  withSingleProjectTag,
  projectAfterRetag,
  withProjectTags,
  lifeSideOfProject,
  lifeProjectFromTyped,
  tagsForProject,
  isProjectTag,
  splitTagsByProject,
  tagsUsedInProject,
} from "@/lib/project-tags";

const tags = [
  { id: "t-work", name: "work" },
  { id: "t-idea", name: "idea" },
  { id: "t-ai", name: "ai", projectId: "p-ai", isProjectPrimary: true },
  { id: "t-ml", name: "ml", projectId: "p-ai" },
  { id: "t-web", name: "web", projectId: "p-web", isProjectPrimary: true },
];

describe("projectTagSlug", () => {
  it("lowercases and dashes the project name", () => {
    expect(projectTagSlug("Game Dev Ops")).toBe("game-dev-ops");
    expect(projectTagSlug("Website redesign")).toBe("website-redesign");
    expect(projectTagSlug("Marketing")).toBe("marketing");
  });

  it("strips punctuation and accents", () => {
    expect(projectTagSlug("Café — rebuild!")).toBe("cafe-rebuild");
    expect(projectTagSlug("Q3/Q4 push")).toBe("q3q4-push");
  });

  it("collapses runs of spaces and dashes", () => {
    expect(projectTagSlug("  Side   app -- MVP ")).toBe("side-app-mvp");
  });

  it("falls back rather than returning nothing", () => {
    expect(projectTagSlug("!!!")).toBe("project");
    expect(projectTagSlug("")).toBe("project");
  });
});

describe("uniqueTagName", () => {
  it("returns the base when it's free", () => {
    expect(uniqueTagName("ai", ["work", "idea"])).toBe("ai");
  });

  it("numbers off a collision, ignoring case", () => {
    expect(uniqueTagName("ai", ["AI"])).toBe("ai2");
    expect(uniqueTagName("ai", ["ai", "ai2"])).toBe("ai3");
  });
});

describe("projectIdFromTags", () => {
  it("finds the project a tag files under", () => {
    expect(projectIdFromTags(["t-work", "t-ai"], tags)).toBe("p-ai");
  });

  it("returns null with no project tag", () => {
    expect(projectIdFromTags(["t-work", "t-idea"], tags)).toBeNull();
  });

  it("lets the last project tag win", () => {
    // Two shouldn't coexist, but if they do, the most recently added is the
    // one the user just asked for.
    expect(projectIdFromTags(["t-ai", "t-web"], tags)).toBe("p-web");
  });

  it("treats two tags of the SAME project as that project", () => {
    expect(projectIdFromTags(["t-ai", "t-ml"], tags)).toBe("p-ai");
  });
});

describe("withSingleProjectTag", () => {
  it("drops project tags belonging to other projects", () => {
    expect(withSingleProjectTag(["t-ai", "t-web"], "p-web", tags)).toEqual([
      "t-web",
    ]);
  });

  it("keeps every ordinary tag — those are shareable", () => {
    expect(
      withSingleProjectTag(["t-work", "t-idea", "t-ai"], "p-ai", tags),
    ).toEqual(["t-work", "t-idea", "t-ai"]);
  });

  it("keeps several tags of the same project", () => {
    expect(withSingleProjectTag(["t-ai", "t-ml"], "p-ai", tags)).toEqual([
      "t-ai",
      "t-ml",
    ]);
  });

  it("strips all project tags when nothing is kept", () => {
    expect(withSingleProjectTag(["t-work", "t-ai"], null, tags)).toEqual([
      "t-work",
    ]);
  });
});

describe("tagsForProject", () => {
  it("returns the project's tags with the flagship first", () => {
    const out = tagsForProject(tags, "p-ai");
    expect(out.map((t) => t.name)).toEqual(["ai", "ml"]);
    expect(out[0].isProjectPrimary).toBe(true);
  });

  it("never returns another project's tags", () => {
    expect(tagsForProject(tags, "p-web").map((t) => t.name)).toEqual(["web"]);
  });
});

describe("isProjectTag", () => {
  it("is true only when a project owns it", () => {
    expect(isProjectTag(tags[0])).toBe(false);
    expect(isProjectTag(tags[2])).toBe(true);
  });
});

describe("splitTagsByProject", () => {
  it("keeps a single-project capture as one task", () => {
    expect(splitTagsByProject(["t-work", "t-ai", "t-ml"], tags)).toEqual([
      { projectId: "p-ai", tagIds: ["t-work", "t-ai", "t-ml"] },
    ]);
  });

  it("fans out across projects, each keeping only its own tags", () => {
    expect(splitTagsByProject(["t-ai", "t-web"], tags)).toEqual([
      { projectId: "p-ai", tagIds: ["t-ai"] },
      { projectId: "p-web", tagIds: ["t-web"] },
    ]);
  });

  it("puts unprojected tags on every copy", () => {
    // Life and ordinary tags aren't about projects, so both tasks get them.
    expect(
      splitTagsByProject(["t-work", "t-idea", "t-ai", "t-web"], tags),
    ).toEqual([
      { projectId: "p-ai", tagIds: ["t-work", "t-idea", "t-ai"] },
      { projectId: "p-web", tagIds: ["t-work", "t-idea", "t-web"] },
    ]);
  });

  it("gives one unfiled task when nothing is a project tag", () => {
    expect(splitTagsByProject(["t-work", "t-idea"], tags)).toEqual([
      { projectId: null, tagIds: ["t-work", "t-idea"] },
    ]);
  });

  it("handles no tags at all", () => {
    expect(splitTagsByProject([], tags)).toEqual([
      { projectId: null, tagIds: [] },
    ]);
  });

  it("orders buckets by the order the projects were typed", () => {
    expect(
      splitTagsByProject(["t-web", "t-ai"], tags).map((b) => b.projectId),
    ).toEqual(["p-web", "p-ai"]);
  });
});

describe("projectAfterRetag", () => {
  const filed = (tagIds: string[], projectId: string | null) => ({
    tagIds,
    projectId,
  });

  it("follows a project tag that is on the task", () => {
    expect(projectAfterRetag(["t-ai"], filed([], null), tags)).toBe("p-ai");
  });

  it("moves to the newest project tag", () => {
    expect(
      projectAfterRetag(["t-ai", "t-web"], filed(["t-ai"], "p-ai"), tags),
    ).toBe("p-web");
  });

  it("leaves a task filed without a project tag where it is when another tag moves", () => {
    expect(
      projectAfterRetag(["t-work"], filed([], "p-ai"), tags),
    ).toBe("p-ai");
    expect(
      projectAfterRetag([], filed(["t-work"], "p-ai"), tags),
    ).toBe("p-ai");
  });

  it("unfiles a task when its project tag comes off", () => {
    expect(projectAfterRetag([], filed(["t-ai"], "p-ai"), tags)).toBeNull();
  });

  it("stays out of every project when nothing files it", () => {
    expect(projectAfterRetag(["t-work"], filed([], null), tags)).toBeNull();
  });
});

describe("withProjectTags", () => {
  it("adds every tag the project owns when a task is filed under it", () => {
    expect(withProjectTags(["t-work"], { id: "p-ai" }, tags)).toEqual([
      "t-work",
      "t-ai",
      "t-ml",
    ]);
  });

  it("a task tagged with one of the project's names gets the others", () => {
    expect(withProjectTags(["t-ml"], { id: "p-ai" }, tags)).toEqual(["t-ml", "t-ai"]);
  });

  it("adds nothing when the task already wears them all", () => {
    expect(withProjectTags(["t-ai", "t-ml"], { id: "p-ai" }, tags)).toEqual([
      "t-ai",
      "t-ml",
    ]);
  });

  it("never adds another project's tags", () => {
    expect(withProjectTags([], { id: "p-web" }, tags)).toEqual(["t-web"]);
  });

  it("leaves an unfiled task alone", () => {
    expect(withProjectTags(["t-work"], null, tags)).toEqual(["t-work"]);
  });

  it("adds only the own tag for a project brought in from Jira, whose other tags are epics", () => {
    const jira = { id: "p-ai", ticketUrl: "https://jira.example.com/browse/AI-1" };
    expect(withProjectTags(["t-work"], jira, tags)).toEqual(["t-work", "t-ai"]);
    expect(withProjectTags(["t-ml"], jira, tags)).toEqual(["t-ml", "t-ai"]);
  });

  it("adds nothing when the project owns no tags at all", () => {
    expect(withProjectTags(["t-work"], { id: "p-none" }, tags)).toEqual(["t-work"]);
  });
});

describe("tagsUsedInProject", () => {
  const labels = [
    ...tags,
    { id: "t-feature", name: "feature" },
    { id: "t-bug", name: "bug" },
    { id: "t-personal", name: "personal" },
  ];
  const task = (projectId: string | null, ...tagIds: string[]) => ({
    projectId,
    tagIds,
  });
  const names = (list: { name: string }[]) => list.map((t) => t.name);

  it("ranks the labels on this project's tasks by use, ties by name", () => {
    const tasks = [
      task("p-ai", "t-ai", "t-bug"),
      task("p-ai", "t-ai", "t-idea", "t-bug"),
      task("p-ai", "t-ai", "t-feature"),
    ];
    expect(names(tagsUsedInProject(labels, tasks, "p-ai"))).toEqual([
      "bug",
      "feature",
      "idea",
    ]);
  });

  it("counts only this project's tasks", () => {
    const tasks = [
      task("p-ai", "t-ai", "t-feature"),
      task("p-web", "t-web", "t-bug"),
      task("p-web", "t-web", "t-bug"),
      task(null, "t-bug"),
    ];
    expect(names(tagsUsedInProject(labels, tasks, "p-ai"))).toEqual([
      "feature",
    ]);
  });

  it("leaves out project tags and life tags", () => {
    const tasks = [
      task("p-ai", "t-ai", "t-ml", "t-work", "t-personal", "t-feature"),
    ];
    expect(names(tagsUsedInProject(labels, tasks, "p-ai"))).toEqual([
      "feature",
    ]);
  });

  it("stops at the limit", () => {
    const tasks = [task("p-ai", "t-feature", "t-bug", "t-idea")];
    expect(tagsUsedInProject(labels, tasks, "p-ai", 2)).toHaveLength(2);
  });

  it("offers five by default, the most used", () => {
    const many = ["a", "b", "c", "d", "e", "f"].map((n) => ({
      id: `t-${n}`,
      name: n,
    }));
    const tasks = [
      task("p-ai", "t-a", "t-b", "t-c", "t-d", "t-e", "t-f"),
      task("p-ai", "t-a", "t-b", "t-c", "t-d", "t-e"),
    ];
    expect(names(tagsUsedInProject(many, tasks, "p-ai"))).toEqual([
      "a",
      "b",
      "c",
      "d",
      "e",
    ]);
  });

  it("is empty for a project whose tasks carry no labels", () => {
    expect(tagsUsedInProject(labels, [task("p-ai", "t-ai")], "p-ai")).toEqual(
      [],
    );
  });
});

describe("lifeSideOfProject", () => {
  it("reads Personal and Work as their side, in any case", () => {
    expect(lifeSideOfProject("Personal")).toBe("personal");
    expect(lifeSideOfProject("  WORK ")).toBe("work");
  });

  it("gives any other name no side", () => {
    expect(lifeSideOfProject("Personal finance")).toBeNull();
    expect(lifeSideOfProject("Workshop")).toBeNull();
  });
});

describe("lifeProjectFromTyped", () => {
  const lifeTags = [
    { id: "t-personal", name: "personal" },
    { id: "t-work", name: "work" },
    { id: "t-idea", name: "idea" },
  ];
  const projects = [
    { id: "p-personal", title: "Personal" },
    { id: "p-work", title: "Work" },
    { id: "p-web", title: "Website" },
  ];

  it("files #personal typed into the Personal project", () => {
    expect(
      lifeProjectFromTyped(["t-personal", "t-idea"], lifeTags, projects)?.id,
    ).toBe("p-personal");
    expect(lifeProjectFromTyped(["t-work"], lifeTags, projects)?.id).toBe(
      "p-work",
    );
  });

  it("files nothing when no life tag was typed", () => {
    expect(lifeProjectFromTyped(["t-idea"], lifeTags, projects)).toBeNull();
    expect(lifeProjectFromTyped([], lifeTags, projects)).toBeNull();
  });

  it("files nothing when both were typed, which means both sides", () => {
    expect(
      lifeProjectFromTyped(["t-personal", "t-work"], lifeTags, projects),
    ).toBeNull();
  });

  it("files nothing when there is no project by that name", () => {
    expect(
      lifeProjectFromTyped(["t-work"], lifeTags, [projects[0]]),
    ).toBeNull();
  });
});
