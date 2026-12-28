// Which pages carry a "New ..." button, and that it never names a kind the bar there would not pick itself.
import { describe, expect, it } from "vitest";
import {
  captureButtonFor,
  capturePlaceholder,
  createLabel,
  getCaptureContext,
} from "@/lib/capture-context";

describe("createLabel", () => {
  it.each([
    ["task", "Create task"],
    ["habit", "Create habit"],
    ["goal", "Create goal"],
    ["note", "Create note"],
    ["project", "Create project"],
  ] as const)("names what a %s capture makes", (kind, words) => {
    expect(createLabel(kind)).toBe(words);
  });
});

describe("captureButtonFor", () => {
  it.each([
    ["/", "task"],
    ["/daily", "task"],
    ["/tasks", "task"],
    ["/projects", "project"],
    ["/calendar", "task"],
    ["/notes", "note"],
    ["/notes/a1b2", "note"],
    ["/notes/", "note"],
    ["/habits", "habit"],
    ["/goals", "goal"],
  ])("on %s makes a %s", (path, kind) => {
    expect(captureButtonFor(path)).toBe(kind);
  });

  it.each(["/settings", "/assistant", "/life", "/billing"])(
    "has no button on %s, which is not a place to add from",
    (path) => {
      expect(captureButtonFor(path)).toBeNull();
    },
  );

  it("is not fooled by a path that only starts like a page", () => {
    expect(captureButtonFor("/notesy")).toBeNull();
    expect(captureButtonFor("/tasks-archive")).toBeNull();
  });

  it("names the kind the bar already picks on that page", () => {
    // The default capture is set to something else on purpose: on these pages the page decides, not the setting.
    for (const path of ["/", "/tasks", "/projects", "/calendar", "/notes", "/habits", "/goals"]) {
      const bar = getCaptureContext(path, new URLSearchParams(), path === "/notes" ? "task" : "note");
      // A project is made by the bar while it is set to tasks, so that is the kind it has to agree with.
      const button = captureButtonFor(path);
      expect({ path, kind: button === "project" ? "task" : button }).toEqual({ path, kind: bar.type });
    }
  });

  it("is absent exactly where the bar falls back to the default capture", () => {
    // A button that named a kind there would disagree with the setting half the time.
    for (const path of ["/settings", "/assistant", "/life"]) {
      expect(getCaptureContext(path, new URLSearchParams(), "note").type).toBe("note");
      expect(captureButtonFor(path)).toBeNull();
    }
  });
});

describe("capturePlaceholder", () => {
  const home = getCaptureContext("/", new URLSearchParams(), "task");

  it("keeps the page's own words while the bar makes what the page makes", () => {
    const board = getCaptureContext(
      "/projects",
      new URLSearchParams("project=p1"),
      "task",
      [{ id: "p1", title: "Website redesign" }],
    );
    expect(capturePlaceholder(board, "task")).toContain("Add to Website redesign");
    expect(capturePlaceholder(home, "task")).toBe(home.placeholder);
  });

  it.each([
    ["habit", "New habit"],
    ["goal", "New goal"],
    ["note", "New note"],
  ] as const)("asks for a %s once the bar is switched to one", (kind, words) => {
    const said = capturePlaceholder(home, kind);
    expect(said).toContain(words);
    expect(said).not.toContain("task");
  });

  it("keeps the side of life a goals page names", () => {
    const work = getCaptureContext("/goals", new URLSearchParams("life=work"), "task");
    expect(capturePlaceholder(work, "goal")).toContain("New work goal");
    expect(capturePlaceholder(work, "habit")).toContain("New habit");
  });

  it("asks for a task again on a page that makes something else", () => {
    const notes = getCaptureContext("/notes", new URLSearchParams(), "task");
    expect(capturePlaceholder(notes, "note")).toBe(notes.placeholder);
    expect(capturePlaceholder(notes, "task")).toContain("Capture a task");
  });
});

describe("a project somebody can only look at", () => {
  const projects = [
    { id: "p1", title: "Game Dev Ops", viewOnly: true },
    { id: "p2", title: "Story Bible" },
  ];
  const on = (path: string, project: string) =>
    getCaptureContext(path, new URLSearchParams({ project }), "task", projects);

  it.each(["/projects", "/tasks", "/calendar"])(
    "is never where the bar on %s puts a task by itself",
    (path) => {
      expect(on(path, "p1").projectId).toBeUndefined();
      expect(on(path, "p1").placeholder).not.toContain("Game Dev Ops");
      expect(on(path, "p2")).toMatchObject({
        projectId: "p2",
        placeholder: expect.stringContaining("Add to Story Bible"),
      });
    },
  );

  it("is not filed into for being the first one on the board either", () => {
    const bar = getCaptureContext(
      "/projects",
      new URLSearchParams(),
      "task",
      projects,
    );
    expect(bar.projectId).toBeUndefined();
  });
});

describe("a project's own page", () => {
  const projects = [
    { id: "p1", title: "Game Dev Ops", viewOnly: true },
    { id: "p2", title: "Story Bible" },
  ];
  const on = (path: string) =>
    getCaptureContext(path, new URLSearchParams(), "note", projects);

  it("files into it, whatever the default kind is", () => {
    expect(on("/projects/p2")).toMatchObject({
      type: "task",
      projectId: "p2",
      hint: "Story Bible",
    });
  });

  it("gives no day by itself, where the board still does", () => {
    expect(on("/projects/p2").noDay).toBe(true);
    expect(on("/projects").noDay).toBeUndefined();
  });

  it("files nothing into one that can only be looked at", () => {
    expect(on("/projects/p1").projectId).toBeUndefined();
  });
});

describe("selected day", () => {
  it.each([["/daily", ""], ["/", "edition=daily"]])(
    "presets a task for today on %s even with a different default",
    (path, params) => {
      const capture = getCaptureContext(path, new URLSearchParams(params), "note");
      expect(capture.type).toBe("task");
      expect(capture.presetToday).toBe(true);
      expect(getCaptureContext("/", new URLSearchParams("home=1")).presetToday).toBeUndefined();
    },
  );

  it.each(["/", "/tasks", "/calendar"])("keeps the day on %s when capturing a task", (path) => {
    const context = getCaptureContext(path, new URLSearchParams("day=2027-01-12"));
    expect(context.due).toBe("2027-01-12");
    expect(context.placeholder).toContain("Jan 12");
  });
});
