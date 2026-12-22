// What an assistant's draft says about other people before it is applied: a
// row that puts a task in front of them names them, a row that can't go where
// it points says so, and everything private stays quiet.
import { describe, expect, it } from "vitest";
import type { ChangeOp, OpFields } from "@/lib/ai/changeset-schema";
import type { Project, ProjectSharing, SharedRole, Tag, Task } from "@/lib/schemas";
import { sharedInDraft } from "@/lib/sharing/draft-check";

const sharing = (role: SharedRole, ...others: string[]): ProjectSharing => ({
  role,
  owner: role === "owner" ? null : others[0],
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
});

const project = (id: string, title: string, with_?: ProjectSharing): Project => ({
  id,
  userId: "me",
  title,
  description: "",
  color: "oklch(0.6 0.1 20)",
  progress: 0,
  label: "0/0",
  goalId: null,
  tagIds: [],
  lifeArea: "work",
  order: 0,
  createdAt: "2026-12-01",
  updatedAt: null,
  ticketUrl: null,
  sharing: with_,
});

const tag = (id: string, name: string, projectId: string | null): Tag => ({
  id,
  userId: "me",
  name,
  color: "oklch(0.6 0.1 20)",
  isDefault: false,
  projectId,
  isProjectPrimary: projectId !== null,
  order: 0,
  createdAt: "2026-12-01",
});

const here = {
  projects: [
    project("p-mine", "Game Dev Ops", sharing("owner", "Ana", "Leo")),
    project("p-alone", "House"),
    project("p-joined", "Garden", sharing("editor", "Zoe")),
    project("p-look", "Tax", sharing("viewer", "Zoe")),
  ],
  tags: [
    tag("t-mine", "game-dev-ops", "p-mine"),
    tag("t-alone", "house", "p-alone"),
    tag("t-joined", "garden", "p-joined"),
    tag("t-look", "tax", "p-look"),
    tag("t-idea", "idea", null),
  ],
  tasks: [
    { id: "private", projectId: "p-alone" },
    { id: "already", projectId: "p-mine" },
  ] satisfies Pick<Task, "id" | "projectId">[],
};

const create = (fields: OpFields): ChangeOp => ({
  op: "create",
  entity: "task",
  refId: "new",
  fields: { title: "Water it", ...fields },
});
const change = (id: string, fields: OpFields): ChangeOp => ({
  op: "update",
  entity: "task",
  id,
  label: "Water it",
  fields,
  before: {},
});

/** What it says about these rows, as "row: words". */
const says = (...ops: ChangeOp[]) => {
  const { problems, notices } = sharedInDraft(ops, here);
  const lines = (rows: { index: number; message: string }[]) =>
    rows.map((r) => `${r.index}: ${r.message}`);
  return { problems: lines(problems), notices: lines(notices) };
};
const quiet = { problems: [], notices: [] };

describe("a draft that goes where other people look", () => {
  it("names them on the row, however it gets there", () => {
    const mine = "Goes in Game Dev Ops, where Ana and Leo will see it.";
    expect(says(create({ projectId: "p-mine" })).notices).toEqual([`0: ${mine}`]);
    expect(says(create({ tagNames: ["idea", "Game-Dev-Ops"] })).notices).toEqual([
      `0: ${mine}`,
    ]);
    expect(says(change("private", { projectId: "p-mine" })).notices).toEqual([
      `0: ${mine}`,
    ]);
    expect(says(create({ tagNames: ["garden"] })).notices).toEqual([
      "0: Goes in Garden, where Zoe will see it.",
    ]);
  });

  it("points at the row it is about", () => {
    expect(
      says(
        create({ tagNames: ["house"] }),
        create({ tagNames: ["garden"] }),
        create({ tagNames: ["tax"] }),
      ),
    ).toEqual({
      problems: ["2: You can view Tax, not add to it."],
      notices: ["1: Goes in Garden, where Zoe will see it."],
    });
  });

  it("goes by the project that wins, as applying it does", () => {
    // Named beats tagged, and of two tags the last one decides.
    expect(says(create({ projectId: "p-alone", tagNames: ["garden"] }))).toEqual(quiet);
    expect(says(create({ tagNames: ["garden", "house"] }))).toEqual(quiet);
    expect(says(create({ tagNames: ["house", "garden"] })).notices).toHaveLength(1);
    // Somebody else's project is not reached by its id, only by its tag.
    expect(says(create({ projectId: "p-joined" }))).toEqual(quiet);
    expect(
      says(create({ projectId: "p-joined", tagNames: ["garden"] })).notices,
    ).toHaveLength(1);
  });

  it("says who loses a project it deletes", () => {
    const remove = (id: string): ChangeOp => ({
      op: "delete",
      entity: "project",
      id,
      label: "It",
    });
    expect(says(remove("p-mine"), remove("p-alone"))).toEqual({
      problems: [],
      notices: ["0: Ana and Leo lose it too."],
    });
  });

  it("is quiet about everything else", () => {
    expect(
      says(
        create({}),
        create({ tagNames: ["idea", "brand-new"] }),
        change("already", { projectId: "p-mine", title: "Water it twice" }),
        change("private", { title: "Water it twice" }),
        { op: "delete", entity: "task", id: "already", label: "Water it" },
        { op: "create", entity: "project", refId: "new", fields: { title: "Shed" } },
        create({ projectId: "new", tagNames: ["garden"] }),
        { op: "create", entity: "note", refId: "n", fields: { tagNames: ["garden"] } },
      ),
    ).toEqual(quiet);
  });
});
