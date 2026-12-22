import { describe, expect, it } from "vitest";
import {
  fileNewTask,
  knownFiling,
  sideOfWork,
} from "@/lib/daily-review/filing";
import { aProject, aTag, id } from "./daily-review-fixture";

const personal = aTag({ id: id(1), name: "personal" });
const work = aTag({ id: id(2), name: "work" });
const bugs = aTag({ id: id(3), name: "bugs" });
const house = aProject({ id: id(10), title: "Garden" });
const houseTag = aTag({
  id: id(11),
  name: "garden",
  projectId: house.id,
  isProjectPrimary: true,
});
const office = aProject({ id: id(20), title: "Office", lifeArea: "work" });
const officeTag = aTag({
  id: id(21),
  name: "office",
  projectId: office.id,
  isProjectPrimary: true,
});
const lists = {
  projects: [house, office],
  tags: [personal, work, bugs, houseTag, officeTag],
};

describe("what a suggestion can name", () => {
  it("loses a project and tags that are gone", () => {
    const asked = { projectId: id(99), tagIds: [bugs.id, id(98), bugs.id] };
    expect(knownFiling(asked, lists)).toEqual({
      projectId: null,
      tagIds: [bugs.id],
    });
  });

  it("reads the project off a project's tag when none is named", () => {
    expect(knownFiling({ projectId: null, tagIds: [officeTag.id] }, lists)).toEqual(
      { projectId: office.id, tagIds: [officeTag.id] },
    );
  });

  it("keeps one project: another one's tag comes off", () => {
    const asked = { projectId: house.id, tagIds: [officeTag.id, bugs.id] };
    expect(knownFiling(asked, lists).tagIds).toEqual([bugs.id]);
  });
});

describe("a new task", () => {
  it("wears its project's tag and takes the project's side of life", () => {
    const filed = fileNewTask(
      { projectId: office.id, tagIds: [bugs.id, personal.id] },
      lists,
      "personal",
    );
    expect(filed.projectId).toBe(office.id);
    expect(filed.lifeArea).toBe("work");
    expect(new Set(filed.tagIds)).toEqual(
      new Set([bugs.id, officeTag.id, work.id]),
    );
  });

  it("goes on the side being looked at when it has no project", () => {
    const none = { projectId: null, tagIds: [] };
    expect(fileNewTask(none, lists, "work")).toEqual({
      projectId: null,
      tagIds: [work.id],
      lifeArea: "work",
    });
    expect(fileNewTask(none, lists, "both").lifeArea).toBe("both");
  });
});

describe("the side of life of work with no task yet", () => {
  it("is its project's, else its tag's, else both so no view hides it", () => {
    const none = { projectId: null, tagIds: [] };
    expect(sideOfWork({ ...none, projectId: office.id }, lists)).toBe("work");
    expect(sideOfWork({ ...none, tagIds: [work.id] }, lists)).toBe("work");
    expect(sideOfWork({ ...none, tagIds: [bugs.id] }, lists)).toBe("both");
    expect(sideOfWork(none, lists)).toBe("both");
  });
});
