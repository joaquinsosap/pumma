// What crosses between two accounts that share a project. Going out, only the
// fields listed here leave the owner's account. Coming in, a guest's write is
// an allow-list with a shape: one malformed row would break every page the
// owner has.
import { describe, expect, it } from "vitest";
import {
  noteForReader,
  patchFromMember,
  projectForMember,
  tagForMember,
  taskBackToMember,
  taskForMember,
  taskForOwner,
  taskFromMember,
  type Door,
} from "@/lib/sharing/crossing";
import type {
  Note,
  Project,
  ProjectMember,
  Tag,
  Task,
  TaskDoc,
} from "@/lib/schemas";

const member = (over: Partial<ProjectMember> = {}): ProjectMember => ({
  id: "row-ana",
  projectId: "p1",
  ownerId: "olga-id",
  userId: "ana-id",
  role: "editor",
  tagId: "ana-link",
  lifeArea: "work",
  order: -1,
  shareNotes: false,
  joinedAt: "2026-12-20T10:00:00.000Z",
  ...over,
});

const tag = (over: Partial<Tag> & { id: string }): Tag => ({
  userId: "olga-id",
  name: over.id,
  color: "oklch(0.6 0.1 20)",
  isDefault: false,
  projectId: null,
  isProjectPrimary: false,
  order: 0,
  createdAt: "2026-01-01",
  ...over,
});

const ownerTags = [
  tag({ id: "personal-id", name: "personal" }),
  tag({ id: "secret-id", name: "divorce" }),
  tag({ id: "flag-id", projectId: "p1", isProjectPrimary: true }),
  tag({ id: "bugs-id", projectId: "p1" }),
];

const project: Project = {
  id: "p1",
  userId: "olga-id",
  title: "Game Dev Ops",
  description: "Ship it",
  color: "oklch(0.6 0.1 20)",
  progress: 0,
  label: "0/0",
  goalId: "goal-id",
  tagIds: ["personal-id"],
  lifeArea: "personal",
  order: 3,
  createdAt: "2025-01-01",
  updatedAt: "2026-12-01T00:00:00.000Z",
  ticketUrl: null,
};

const door = (over: Partial<ProjectMember> = {}): Door => ({
  member: member(over),
  project,
  people: [
    member(over),
    member({ id: "row-leo", userId: "leo-id", role: "viewer" }),
  ],
  who: new Map([
    ["olga-id", { name: "Olga", email: "o@example.com" }],
    ["ana-id", { name: "Ana", email: "ana@example.com" }],
    ["leo-id", { name: "Leo", email: "leo@example.com" }],
  ]),
  tags: ownerTags.filter((t) => t.projectId === "p1"),
  lifeTagIds: ["ana-work"],
});

const task = (over: Partial<Task> = {}): Task => ({
  id: "t1",
  userId: "olga-id",
  title: "Fix the sprinkler",
  description: "It leaks",
  subtasks: [{ id: "s1", title: "Find it", done: false }],
  tagIds: ["personal-id", "secret-id", "flag-id", "bugs-id"],
  priority: "med",
  status: "todo",
  due: "2026-12-24",
  projectId: "p1",
  goalId: "goal-id",
  lifeArea: "personal",
  order: 5,
  createdAt: "2026-12-01",
  completedAt: null,
  timeSpentSec: 3600,
  timerStartedAt: "2026-12-22T09:00:00.000Z",
  updatedAt: "2026-12-22T09:00:00.000Z",
  ticketUrl: "https://jira.example/browse/A-1",
  ticketSeen: "A-1 In Review",
  ticketMine: true,
  guestText: true,
  ...over,
});
const plain = (over: Partial<Task> = {}) => task({ ticketUrl: null, ...over });

describe("something shared from a phone, in a shared project", () => {
  const source = {
    sourceUrl: "https://example.com/reel?x=1",
    sourceAt: "2026-12-26T23:10:00.000Z",
    checkedAt: "2026-12-27T06:00:00.000Z",
  };
  const kept = { ...source, sourceFrom: "iPhone" };

  it("keeps its link and its days for everybody, and which phone it was for nobody", () => {
    for (const row of [
      taskForMember(plain(kept), door()),
      taskFromMember(plain(kept), door(), ownerTags),
      taskBackToMember(plain({ ...kept, addedBy: "ana-id" }), { projectId: null }, door()),
    ]) {
      expect(row).toMatchObject(source);
      expect(row).not.toHaveProperty("sourceFrom");
    }
  });

  it("loses a link nobody should open", () => {
    const bad = plain({ ...kept, sourceUrl: "javascript:alert(1)" });
    expect(taskForMember(bad, door())).not.toHaveProperty("sourceUrl");
    expect(taskFromMember(bad, door(), ownerTags)).not.toHaveProperty("sourceUrl");
  });

  it("takes the day it was checked from a member, never another link", () => {
    const patch = { checkedAt: source.checkedAt, sourceUrl: "https://example.com/other" };
    expect(patchFromMember(patch, plain(kept), door())).toEqual({ checkedAt: source.checkedAt });
  });
});

describe("a task going out to somebody who joined", () => {
  const seen = taskForMember(task(), door());

  it("carries the work and nothing private", () => {
    expect(seen).toEqual({
      id: "t1",
      userId: "ana-id",
      title: "Fix the sprinkler",
      description: "It leaks",
      subtasks: [{ id: "s1", title: "Find it", done: false }],
      tagIds: ["ana-link", "bugs-id", "ana-work"],
      priority: "med",
      status: "todo",
      due: "2026-12-24",
      projectId: "p1",
      goalId: null,
      lifeArea: "work",
      order: 5,
      createdAt: "2026-12-01",
      completedAt: null,
      timeSpentSec: 0,
      timerStartedAt: null,
      updatedAt: "2026-12-22T09:00:00.000Z",
      ticketUrl: null,
      shared: {
        owner: "Olga",
        by: null,
        mine: false,
        edit: true,
        tick: false,
        remove: false,
      },
    });
  });

  it("carries its days of work and the project's own dates", () => {
    const days = { start: "2026-12-20T09:00", end: "2026-12-22" };
    expect(taskForMember(plain(days), door())).toMatchObject(days);
    const dates = { start: "2026-12-01", due: "2027-01-15" };
    const from = { ...door(), project: { ...project, ...dates } };
    expect(projectForMember(from)).toMatchObject(dates);
  });

  it("holds nothing of the owner's account anywhere in it", () => {
    const text = JSON.stringify(seen);
    for (const secret of ["olga-id", "secret-id", "goal-id", "jira", "A-1"]) {
      expect(text).not.toContain(secret);
    }
  });

  it("says who added it, and lets only them take it away", () => {
    const hers = taskForMember(plain({ addedBy: "ana-id" }), door());
    expect(hers.shared).toMatchObject({ by: "Ana", mine: true, remove: true });
    const his = taskForMember(plain({ addedBy: "leo-id" }), door());
    expect(his.shared).toMatchObject({ by: "Leo", mine: false, remove: false });
    // Somebody who left is not named, and no id goes out either.
    const gone = taskForMember(plain({ addedBy: "eva-id" }), door());
    expect(gone.shared).toMatchObject({ by: null, mine: false });
    expect(JSON.stringify([hers, his, gone])).not.toMatch(/leo-id|eva-id/);
  });

  it("gives a viewer no way to change it", () => {
    const seen = taskForMember(
      plain({ addedBy: "ana-id" }),
      door({ role: "viewer" }),
    );
    expect(seen.shared).toMatchObject({
      edit: false,
      tick: false,
      remove: false,
    });
  });
});

describe("a project and a note going out", () => {
  it("leaves the goal, the owner's id and everybody's address behind", () => {
    const seen = projectForMember(door());
    expect(seen).toMatchObject({
      userId: "ana-id",
      goalId: null,
      tagIds: ["ana-work"],
      lifeArea: "work",
      createdAt: "2026-12-20",
    });
    expect(seen.sharing).toMatchObject({ role: "editor", owner: "Olga" });
    expect(seen.sharing?.people.map((p) => [p.name, p.role, p.you])).toEqual([
      ["Olga", "owner", false],
      ["Ana", "editor", true],
      ["Leo", "viewer", false],
    ]);
    const text = JSON.stringify(seen);
    for (const secret of ["olga-id", "leo-id", "goal-id", "@example.com"]) {
      expect(text).not.toContain(secret);
    }
  });

  it("carries a category only when a tag of the project is in it, and nothing of the owner's other tags", () => {
    const category = (id: string, tagIds: string[]) => ({
      ...{ id, name: `About ${id}`, x: 0.2, y: 0.8, tagIds },
      color: "red;position:fixed",
    });
    const open = door();
    open.project = {
      ...project,
      categories: [
        category("quality", ["bugs-id", "secret-id"]),
        category("private", ["secret-id"]),
        category("empty", []),
      ],
    };
    const seen = projectForMember(open);
    expect(seen.categories).toEqual([
      {
        id: "quality",
        name: "About quality",
        color: expect.stringMatching(/^oklch\([^)]*\)$/),
        x: 0.2,
        y: 0.8,
        tagIds: ["bugs-id"],
      },
    ]);
    expect(JSON.stringify(seen)).not.toMatch(/secret-id|private/);
  });

  it("puts a note under the reader's tag, without the writer's other tags", () => {
    const note: Note = {
      id: "n1",
      userId: "olga-id",
      title: "Plan",
      body: "Text",
      tagIds: ["flag-id", "secret-id"],
      pinned: true,
      color: "oklch(0.6 0.1 20)",
      lifeArea: "personal",
      createdAt: "2026-12-01",
      updatedAt: "2026-12-02",
    };
    const seen = noteForReader(
      note,
      {
        userId: "ana-id",
        tagId: "ana-link",
        lifeTagIds: ["ana-work"],
        lifeArea: "work",
      },
      { by: "Olga", project: "Game Dev Ops" },
    );
    expect(seen).toMatchObject({
      userId: "ana-id",
      tagIds: ["ana-link", "ana-work"],
      pinned: false,
      shared: { by: "Olga", project: "Game Dev Ops" },
    });
    expect(JSON.stringify(seen)).not.toMatch(/olga-id|secret-id/);
  });
});

// A page that can't draw a date stops altogether, and a colour is written into
// the page's styles.
describe("a value that would spoil somebody else's page", () => {
  const seen = (over: Partial<Task>) => taskForMember(plain(over), door());

  it("goes out as no date when it is no date", () => {
    for (const date of ["garbage", "", "2026-99-99", "2026-12-22T99:99"]) {
      expect(
        seen({ due: date, completedAt: date, updatedAt: date }),
        date,
      ).toMatchObject({ due: null, completedAt: null, updatedAt: null });
      const { start, end } = seen({ start: date, end: date });
      expect([start ?? null, end ?? null], date).toEqual([null, null]);
      expect(seen({ createdAt: date }).createdAt).toBe("1970-01-01");
    }
  });

  it("leaves a real day and a real time as they are", () => {
    for (const due of ["2026-12-24", "2026-12-24T09:30"]) {
      expect(seen({ due }).due).toBe(due);
    }
  });

  it("never carries a style behind a colour", () => {
    const color = "red;position:fixed;inset:0";
    const from = { ...door(), project: { ...project, color } };
    const bugs = tagForMember(tag({ id: "bugs-id", color }), door(), "bugs", 1);
    for (const shown of [projectForMember(from).color, bugs.color]) {
      expect(shown).toMatch(/^oklch\([\d. ]+\)$/);
    }
    expect(projectForMember(door()).color).toBe(project.color);
  });
});

describe("a member's edit coming in", () => {
  it("writes the fields on the list and drops everything else", () => {
    const patch = patchFromMember(
      {
        title: "New title",
        status: "doing",
        userId: "ana-id",
        goalId: "x",
        lifeArea: "work",
        timeSpentSec: 9,
        timerStartedAt: "2026-12-22T00:00:00.000Z",
        ticketUrl: "https://evil.example",
        addedBy: "ana-id",
      } as Partial<TaskDoc>,
      plain(),
      door(),
    );
    expect(patch).toEqual({
      title: "New title",
      status: "doing",
      guestText: true,
    });
  });

  it("marks the text as a guest's only when it is words that changed", () => {
    expect(patchFromMember({ priority: "high" }, plain(), door())).toEqual({
      priority: "high",
    });
    expect(
      patchFromMember({ description: "x" }, plain(), door()),
    ).toMatchObject({ guestText: true });
  });

  it("changes the project's tags and leaves the owner's labels alone", () => {
    const off = patchFromMember(
      { tagIds: ["ana-link", "ana-work", "ana-own-label"] },
      plain(),
      door(),
    );
    expect(off?.tagIds).toEqual(["personal-id", "secret-id", "flag-id"]);
    const on = patchFromMember(
      { tagIds: ["ana-link", "bugs-id", "secret-id"] },
      plain({ tagIds: ["personal-id", "flag-id"] }),
      door(),
    );
    // Naming one of the owner's private labels does not put it on.
    expect(on?.tagIds).toEqual(["personal-id", "flag-id", "bugs-id"]);
  });

  it("is refused from a viewer, and on the status of a task that follows a ticket", () => {
    expect(
      patchFromMember({ title: "x" }, plain(), door({ role: "viewer" })),
    ).toBeNull();
    expect(patchFromMember({ status: "done" }, task(), door())).toBeNull();
    expect(patchFromMember({ title: "x" }, task(), door())).not.toBeNull();
  });

  it("is refused when a value would break the owner's pages", () => {
    const bad: unknown[] = [
      { title: { $ne: 1 } },
      { title: "" },
      { title: "x".repeat(1001) },
      { description: "x".repeat(50_001) },
      { due: "tomorrow" },
      { due: "2026-99-99" },
      { due: 5 },
      { start: "tomorrow" },
      { end: "2026-99-99" },
      { completedAt: "2026-12-22T99:99" },
      { order: Number.NaN },
      { status: "gone" },
      { priority: "urgent" },
      { subtasks: [{ id: "a", title: 5, done: false }] },
      { subtasks: "none" },
    ];
    for (const patch of bad) {
      expect(
        patchFromMember(patch as Partial<TaskDoc>, plain(), door()),
        JSON.stringify(patch).slice(0, 60),
      ).toBeNull();
    }
  });
});

describe("a task moving in", () => {
  const own = plain({
    userId: "ana-id",
    tagIds: ["ana-own-label", "ana-link", "ana-personal", "bugs-id"],
    projectId: "p1",
    goalId: "ana-goal",
    timerStartedAt: null,
  });

  it("becomes the owner's row, with the owner's tags and side of life", () => {
    expect(taskFromMember(own, door(), ownerTags)).toEqual({
      title: "Fix the sprinkler",
      description: "It leaks",
      subtasks: [{ id: "s1", title: "Find it", done: false }],
      tagIds: ["flag-id", "bugs-id", "personal-id"],
      priority: "med",
      status: "todo",
      due: "2026-12-24",
      projectId: "p1",
      goalId: null,
      lifeArea: "personal",
      order: 5,
      createdAt: "2026-12-01",
      completedAt: null,
      timeSpentSec: 3600,
      timerStartedAt: null,
      ticketUrl: null,
      addedBy: "ana-id",
      guestText: true,
    });
  });

  it("stops its clock and keeps the time that was on it", () => {
    const running = {
      ...own,
      timeSpentSec: 60,
      timerStartedAt: new Date(Date.now() - 120_000).toISOString(),
    };
    const moved = taskFromMember(running, door(), ownerTags);
    expect(moved?.timerStartedAt).toBeNull();
    expect(moved?.timeSpentSec).toBeGreaterThanOrEqual(179);
    for (const timeSpentSec of [-60, Number.NaN, Number.POSITIVE_INFINITY]) {
      const odd = taskFromMember({ ...own, timeSpentSec }, door(), ownerTags);
      expect(odd?.timeSpentSec).toBe(0);
    }
  });

  it("is refused from a viewer, with a ticket on it, or in the wrong shape", () => {
    expect(
      taskFromMember(own, door({ role: "viewer" }), ownerTags),
    ).toBeNull();
    expect(
      taskFromMember(
        { ...own, ticketUrl: "https://jira.example/browse/A-1" },
        door(),
        ownerTags,
      ),
    ).toBeNull();
    expect(
      taskFromMember(
        { ...own, title: ["x"] } as unknown as Partial<TaskDoc>,
        door(),
        ownerTags,
      ),
    ).toBeNull();
  });
});

describe("a task taken back out", () => {
  const patch = {
    projectId: null,
    tagIds: ["ana-link", "bugs-id", "ana-work"],
    lifeArea: "work" as const,
  };

  it("comes back as their own, without the project's tags", () => {
    const back = taskBackToMember(
      plain({ addedBy: "ana-id", timerStartedAt: null }),
      patch,
      door(),
    );
    expect(back).toMatchObject({
      title: "Fix the sprinkler",
      tagIds: ["ana-work"],
      projectId: null,
      goalId: null,
      lifeArea: "work",
      addedBy: null,
    });
  });

  it("is refused for a task somebody else added, or one that follows a ticket", () => {
    expect(taskBackToMember(plain(), patch, door())).toBeNull();
    expect(
      taskBackToMember(plain({ addedBy: "leo-id" }), patch, door()),
    ).toBeNull();
    expect(
      taskBackToMember(task({ addedBy: "ana-id" }), patch, door()),
    ).toBeNull();
    expect(
      taskBackToMember(
        plain({ addedBy: "ana-id" }),
        patch,
        door({ role: "viewer" }),
      ),
    ).toBeNull();
    // Taken out by the owner in between.
    expect(
      taskBackToMember(
        plain({ addedBy: "ana-id", projectId: "p9" }),
        patch,
        door(),
      ),
    ).toBeNull();
  });
});

describe("a task of the owner's that somebody else added", () => {
  it("names them, and never shows their account's id", () => {
    const seen = taskForOwner(
      plain({ addedBy: "ana-id" }),
      door().people,
      door().who,
    );
    expect(seen.shared).toMatchObject({
      owner: null,
      by: "Ana",
      edit: true,
      remove: true,
    });
    expect(seen.addedBy).toBe("row-ana");
    expect(JSON.stringify(seen)).not.toContain("ana-id");
  });

  it("is an ordinary task once they are out of the project", () => {
    const seen = taskForOwner(plain({ addedBy: "ana-id" }), [], new Map());
    expect(seen.shared).toBeUndefined();
    expect(seen.addedBy).toBeNull();
  });
});
