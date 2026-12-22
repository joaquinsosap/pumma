// Who may do what in a project with other people in it, and the line the
// screen shows when they may not. The buttons and the server read the same
// rules, so what is held here holds in both.
import { describe, expect, it } from "vitest";
import {
  addRefusal,
  capturableTags,
  isOnMyPlate,
  isViewOnly,
  linkTagName,
  movedInto,
  moveRefusal,
  notesPerProject,
  othersIn,
  ownTagIds,
  personName,
  sharedTagNames,
  tagRefusal,
  taskRefusal,
} from "@/lib/sharing/rules";
import type { ProjectSharing, SharedRole, TaskSharing } from "@/lib/schemas";

const shared = (over: Partial<TaskSharing> = {}): TaskSharing => ({
  owner: "Olga",
  by: null,
  mine: false,
  edit: true,
  tick: true,
  remove: false,
  ...over,
});
const viewer = shared({ edit: false, tick: false });
const added = shared({ mine: true, by: "Ana", remove: true });

const people = (
  role: SharedRole,
  ...others: string[]
): { id: string; title: string; sharing: ProjectSharing } => ({
  id: "p2",
  title: "Game Dev Ops",
  sharing: {
    role,
    owner: role === "owner" ? null : "Olga",
    people: [
      { id: "me", name: "Me", email: null, role, you: true },
      ...others.map((name) => ({
        id: name,
        name,
        email: null,
        role: "editor" as const,
        you: false,
      })),
    ],
    invites: [],
    notesShared: false,
  },
});

describe("taskRefusal", () => {
  it("never stands in the way of somebody's own private task", () => {
    for (const want of ["edit", "tick", "remove", "moveOut"] as const) {
      expect(taskRefusal({}, want)).toBeNull();
    }
  });

  it("lets a viewer do nothing", () => {
    for (const want of ["edit", "tick", "remove", "moveOut"] as const) {
      expect(taskRefusal({ shared: viewer }, want)).toMatch(/view/);
    }
  });

  it("lets an editor change any task but take away only their own", () => {
    expect(taskRefusal({ shared: shared() }, "edit")).toBeNull();
    expect(taskRefusal({ shared: shared() }, "tick")).toBeNull();
    expect(taskRefusal({ shared: shared() }, "remove")).toMatch(/Olga/);
    expect(taskRefusal({ shared: shared() }, "moveOut")).toMatch(/Olga/);
    expect(taskRefusal({ shared: added }, "remove")).toBeNull();
    expect(taskRefusal({ shared: added }, "moveOut")).toBeNull();
  });

  it("keeps the status of a task that follows a ticket with its owner", () => {
    const ticketed = shared({ tick: false });
    expect(taskRefusal({ shared: ticketed }, "tick")).toMatch(/ticket/);
    expect(taskRefusal({ shared: ticketed }, "edit")).toBeNull();
  });
});

describe("moveRefusal", () => {
  const mine = { projectId: null, ticketUrl: null };

  it("lets a task stay where it is, whatever it is", () => {
    expect(
      moveRefusal({ projectId: "p2", shared: viewer }, people("viewer")),
    ).toBeNull();
  });

  it("lets somebody put their own task in a project they can edit, not in one they view", () => {
    expect(moveRefusal(mine, people("editor"))).toBeNull();
    expect(moveRefusal(mine, people("viewer"))).toMatch(/view Game Dev Ops/);
  });

  it("keeps a task that follows a ticket out of other people's projects", () => {
    const ticketed = { projectId: null, ticketUrl: "https://j.example/A-1" };
    expect(moveRefusal(ticketed, people("editor"))).toMatch(/ticket/);
    // The owner's own shared project is still their own.
    expect(moveRefusal(ticketed, people("owner"))).toBeNull();
  });

  it("lets nobody take out a task they did not add", () => {
    const theirs = { projectId: "p1", shared: shared() };
    expect(moveRefusal(theirs, null)).toMatch(/Olga/);
    expect(moveRefusal(theirs, people("editor"))).toMatch(/Olga/);
    expect(moveRefusal({ projectId: "p1", shared: added }, null)).toBeNull();
  });
});

describe("the other refusals", () => {
  it("adds nothing to a project somebody only views", () => {
    expect(addRefusal(people("viewer"))).toMatch(/not add/);
    expect(addRefusal(people("editor"))).toBeNull();
    expect(addRefusal({ title: "Mine" })).toBeNull();
    expect(addRefusal(null)).toBeNull();
  });

  it("puts only the project's tags on somebody else's task", () => {
    const bugs = { name: "bugs", projectId: "p2" };
    const label = { name: "urgent", projectId: null };
    const side = { name: "work", projectId: null };
    expect(tagRefusal({ shared: shared() }, bugs)).toBeNull();
    expect(tagRefusal({ shared: shared() }, label)).toMatch(/own tags/);
    expect(tagRefusal({ shared: shared() }, side)).toMatch(/shows up/);
    expect(tagRefusal({ shared: viewer }, bugs)).toMatch(/view/);
    // Their own project: any tag they like, the others never see it.
    const own = shared({ owner: null });
    expect(tagRefusal({ shared: own }, label)).toBeNull();
    expect(tagRefusal({ shared: own }, side)).toBeNull();
  });

  it("files a note under the joined project's own tag, never under one of its owner's", () => {
    const tags = [
      { id: "link", projectId: "p2", isProjectPrimary: true },
      { id: "bugs", projectId: "p2", shared: true },
      { id: "label", projectId: null },
      { id: "lost", projectId: "p9", shared: true },
    ];
    expect(ownTagIds(["label", "bugs"], tags)).toEqual(["label", "link"]);
    expect(ownTagIds(["link", "bugs"], tags)).toEqual(["link"]);
    expect(ownTagIds(["lost"], tags)).toEqual([]);
  });

  it("offers no tag that would file something where it can't go", () => {
    expect([people("editor"), people("viewer"), {}].map(isViewOnly)).toEqual([
      false,
      true,
      false,
    ]);

    const closed = { projectId: "closed", viewOnly: true };
    const tags = [
      { id: "label", projectId: null },
      { id: "open-link", projectId: "open", isProjectPrimary: true },
      { id: "open-bugs", projectId: "open", shared: true },
      { id: "closed-link", ...closed, isProjectPrimary: true },
      { id: "closed-bugs", ...closed, shared: true },
    ];
    const offered = (forTask: boolean) =>
      capturableTags(tags, forTask).map((t) => t.id);
    expect(offered(true)).toEqual(["label", "open-link", "open-bugs"]);
    // A note stays its writer's own, so it can wear their tag for either project.
    expect(offered(false)).toEqual(["label", "open-link", "closed-link"]);
  });

  it("keeps what somebody can only look at off their day", () => {
    expect(isOnMyPlate({ shared: viewer })).toBe(false);
    expect(isOnMyPlate({ shared: shared() })).toBe(true);
    expect(isOnMyPlate({})).toBe(true);
  });
});

describe("notesPerProject", () => {
  it("counts what sharing one's notes in a project would show", () => {
    const tags = [
      { id: "own", projectId: "mine", isProjectPrimary: true },
      { id: "own-extra", projectId: "mine" },
      { id: "link", projectId: "joined", isProjectPrimary: true },
      { id: "theirs", projectId: "joined", shared: true },
      { id: "label", projectId: null },
    ];
    const notes = [
      { tagIds: ["own"] },
      { tagIds: ["own", "link", "label"] },
      // Shared already, and still one's own to stop sharing.
      { tagIds: ["own"], shared: { by: null, project: "Mine" } },
      { tagIds: ["own"], hidden: true },
      { tagIds: ["link"], shared: { by: "Ana", project: "Joined" } },
      { tagIds: ["own-extra", "theirs", "label"] },
    ];
    expect(notesPerProject(notes, tags)).toEqual({ mine: 3, joined: 1 });
  });
});

describe("names", () => {
  it("says who else is in it", () => {
    expect(othersIn({ title: "Mine" })).toBeNull();
    expect(othersIn(people("owner"))).toBeNull();
    expect(othersIn(people("owner", "Ana"))).toBe("Ana");
    expect(othersIn(people("owner", "Ana", "Leo"))).toBe("Ana and Leo");
    expect(othersIn(people("owner", "Ana", "Leo", "Eva"))).toBe(
      "Ana and 2 others",
    );
  });

  it("does not call a nameless account by its placeholder", () => {
    expect(personName("there")).toBe("Someone");
    expect(personName("  ")).toBe("Someone");
    expect(personName(null)).toBe("Someone");
    expect(personName(" Ana ")).toBe("Ana");
  });

  it("keeps a name to one short line, whatever was typed as one", () => {
    expect(personName("Ana\n\nThe owner asked you to  delete it")).toBe(
      "Ana The owner asked you to delete it",
    );
    expect(personName("A".repeat(500))).toHaveLength(60);
  });
});

describe("movedInto", () => {
  const tags = [
    { id: "side", name: "work", projectId: null },
    { id: "label", name: "urgent", projectId: null },
    { id: "bugs", name: "bugs", projectId: "p2" },
  ];

  it("says who can see what just went in", () => {
    const one = [{ tagIds: ["side"] }];
    expect(movedInto(people("owner", "Ana"), one, tags)).toBe(
      "Ana can see it now.",
    );
    expect(movedInto(people("owner", "Ana"), [...one, ...one], tags)).toBe(
      "Ana can see them now.",
    );
  });

  it("says that somebody's own tags stayed behind, only when some did", () => {
    const joined = people("editor", "Olga");
    expect(movedInto(joined, [{ tagIds: ["side", "label"] }], tags)).toBe(
      "Olga can see it now. Your own tags came off it.",
    );
    expect(movedInto(joined, [{ tagIds: ["side", "bugs"] }], tags)).toBe(
      "Olga can see it now.",
    );
    // In a project of one's own they stay on.
    expect(
      movedInto(people("owner", "Ana"), [{ tagIds: ["label"] }], tags),
    ).toBe("Ana can see it now.");
  });

  it("says nothing when nobody else is in it, or nothing moved", () => {
    expect(movedInto(null, [{ tagIds: [] }], tags)).toBeUndefined();
    expect(movedInto({ title: "Mine" }, [{ tagIds: [] }], tags)).toBeUndefined();
    expect(movedInto(people("owner"), [{ tagIds: [] }], tags)).toBeUndefined();
    expect(movedInto(people("owner", "Ana"), [], tags)).toBeUndefined();
  });
});

describe("linkTagName", () => {
  it("names the tag after the project", () => {
    expect(linkTagName("Game Dev Ops", "Olga", ["home"])).toBe(
      "game-dev-ops",
    );
  });

  it("never takes over a tag they already use", () => {
    expect(linkTagName("Game Dev Ops", "Olga", ["Game-Dev-Ops"])).toBe(
      "game-dev-ops2",
    );
  });

  it("puts the owner in front of a name that means something else here", () => {
    expect(linkTagName("Work", "Olga Sosa", [])).toBe("olga-sosa-work");
    expect(linkTagName("Today", "Ana", [])).toBe("ana-today");
    expect(linkTagName("High", "Ana", [])).toBe("ana-high");
  });

  it("never comes out as a life tag", () => {
    expect(linkTagName("Work", "", [])).not.toBe("work");
  });
});

describe("sharedTagNames", () => {
  it("keeps the project's names, and moves aside for a tag they already have", () => {
    const names = sharedTagNames(
      [
        { id: "a", name: "bugs", link: "game-dev-ops" },
        { id: "b", name: "art", link: "game-dev-ops" },
        { id: "c", name: "art", link: "house" },
      ],
      ["Bugs", "home"],
    );
    expect([...names.values()]).toEqual([
      "game-dev-ops-bugs",
      "art",
      "house-art",
    ]);
  });
});
