// Which pages take the whole window, and which project one of them is of.
import { describe, expect, it } from "vitest";
import { isSlimPage, projectOnPath } from "@/lib/slim-page";

describe("a page with the thin menu", () => {
  it.each(["/daily", "/projects/p1", "/projects/p1/"])("is %s", (path) => {
    expect(isSlimPage(path)).toBe(true);
  });

  it.each(["/", "/projects", "/projects/", "/tasks", "/notes/n1"])(
    "is not %s",
    (path) => {
      expect(isSlimPage(path)).toBe(false);
    },
  );
});

describe("the project of a page", () => {
  it("is in its address, and nowhere else", () => {
    expect(projectOnPath("/projects/p1")).toBe("p1");
    expect(projectOnPath("/projects")).toBeNull();
    expect(projectOnPath("/projects/p1/more")).toBeNull();
    expect(projectOnPath("/notes/p1")).toBeNull();
  });
});
