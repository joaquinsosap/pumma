import { describe, expect, it } from "vitest";
import { openTaskHref } from "@/lib/task-links";
import type { TaskSharing } from "@/lib/schemas";

const looking: TaskSharing = {
  owner: "Olga Moss",
  by: null,
  mine: false,
  edit: false,
  tick: false,
  remove: false,
};

describe("openTaskHref", () => {
  it("opens an ordinary task on Tasks", () => {
    expect(openTaskHref({ id: "t1", projectId: "p1" })).toBe("/tasks?task=t1");
    expect(openTaskHref({ id: "t1", projectId: null })).toBe("/tasks?task=t1");
  });

  it("opens a shared task this person works on there too", () => {
    const shared = { ...looking, edit: true, tick: true };
    expect(openTaskHref({ id: "t1", projectId: "p1", shared })).toBe(
      "/tasks?task=t1",
    );
  });

  it("opens one they can only look at on its board, which is the only place it shows", () => {
    expect(openTaskHref({ id: "t1", projectId: "p1", shared: looking })).toBe(
      "/projects?project=p1&task=t1",
    );
  });
});
