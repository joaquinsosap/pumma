import { describe, expect, it } from "vitest";
import { tiesTo } from "@/lib/news-work";

type Work = Parameters<typeof tiesTo>[0];
const day = "2026-12-10";
const task: Work["tasks"][number] = {
  id: "t",
  title: "Upgrade the EKS cluster",
  description: "",
  subtasks: [],
  tagIds: [],
  status: "todo",
  createdAt: day,
  completedAt: null,
  updatedAt: day,
};
const project: Work["projects"][number] = {
  id: "p",
  title: "Platform",
  description: "",
  tagIds: [],
  createdAt: day,
  updatedAt: day,
};
const note: Work["notes"][number] = {
  id: "n",
  title: "Notes",
  body: "",
  tagIds: [],
  updatedAt: day,
};
const ties = (over: Partial<Work>) =>
  tiesTo({ tasks: [], projects: [], tags: [], notes: [], ...over });
const others: NonNullable<Work["tasks"][number]["shared"]> = {
  owner: "Sam",
  by: null,
  mine: false,
  edit: true,
  tick: true,
  remove: false,
};

describe("what somebody works on", () => {
  it("says only what is true of the thing it names", () => {
    const lead = (over: Partial<typeof task>) =>
      ties({ tasks: [{ ...task, ...over }] }).eks.lead;
    expect(lead({ status: "doing" })).toBe("You are working with EKS in");
    expect(lead({ status: "todo" })).toBe("EKS comes up in your open task");
    expect(lead({ status: "done" })).toBe("You worked with EKS in");
    expect(
      lead({ status: "doing", title: "Tidy up", description: "Use EKS" }),
    ).toBe("EKS comes up in your open task");
  });

  it("names the work in hand before what is planned, over, or only written down", () => {
    const tasks = (["done", "todo", "doing"] as const).map((status) => ({
      ...task,
      id: status,
      status,
    }));
    const notes = [{ ...note, title: "EKS" }];
    expect(ties({ tasks, notes }).eks.id).toBe("doing");
    expect(ties({ tasks: tasks.slice(0, 2), notes }).eks.id).toBe("todo");
    expect(ties({ tasks: tasks.slice(0, 1), notes }).eks.id).toBe("done");
    expect(ties({ notes }).eks.kind).toBe("note");
  });

  it("knows a thing by its tag, and Kubernetes by what runs on it", () => {
    const found = ties({
      tasks: [
        { ...task, title: "Move staging", tagIds: ["g"], status: "doing" },
      ],
      tags: [
        { id: "g", name: "eks", isProjectPrimary: false, projectId: null },
      ],
    });
    expect(found.eks.title).toBe("Move staging");
    expect(found.kubernetes.lead).toBe(
      "You are working with EKS, which uses Kubernetes, in",
    );
  });

  it("does not take an everyday word for a product", () => {
    const words = [
      "Follow up on the actions from the meeting",
      "Take the helm of the team",
      "See the aurora in Norway",
      "Watch Bedrock",
      "Plan the container garden",
      "Fix the lambda in the parser",
      "Next step functions as a gate",
      "Book the marathon runner number",
      "Set up CI pipeline",
      "We use a private link to share photos",
      "Build the code pipeline",
      "Follow the cloud formation",
      "Fix a self-hosted runner for GitLab",
      "Not on EKS",
      "We no longer use EKS",
      "We don't use Amazon EKS",
      "Use a VM instead of Kubernetes",
      "Read kubernetes.io/blog and reply",
      "Read https://kubernetes.io/blog and reply",
    ];
    expect(
      ties({
        tasks: words.map((title, i) => ({ ...task, id: `${i}`, title })),
      }),
    ).toEqual({});
  });

  it("can cite a project, note or task without exposing the underlying text", () => {
    const result = ties({
      projects: [
        { ...project, description: "Use CloudWatch for private logs" },
      ],
      notes: [{ ...note, body: "Private notes on Terraform state" }],
      tasks: [
        {
          ...task,
          title: "Update builds",
          subtasks: [
            { id: "sub", done: false, title: "Private GitHub Actions config" },
          ],
        },
      ],
    });
    expect(result.cloudwatch).toMatchObject({
      kind: "project",
      id: "p",
      title: "Platform",
    });
    expect(result.terraform).toMatchObject({
      kind: "note",
      id: "n",
      title: "Notes",
    });
    expect(result.githubactions).toMatchObject({
      kind: "task",
      id: "t",
      title: "Update builds",
    });
    expect(JSON.stringify(result)).not.toMatch(/private/i);
  });

  it("prefers the newest direct match and keeps each reader's matches separate", () => {
    const first = ties({
      tasks: [
        { ...task, id: "new", updatedAt: "2026-12-15" },
        { ...task, id: "old" },
      ],
    });
    expect(first.eks.id).toBe("new");
    expect(ties({})).toEqual({});
    expect(first.eks.id).toBe("new");
  });

  it("uses only attached, unambiguous labels and skips automatic project tags", () => {
    const tags = ["github-actions", "lambda", "runners", "eks", "k8s"].map(
      (name) => ({
        id: name,
        name,
        isProjectPrimary: name === "eks",
        projectId: null,
      }),
    );
    const result = ties({
      tags,
      tasks: [
        {
          ...task,
          title: "Build",
          tagIds: ["github-actions", "lambda", "runners", "eks"],
        },
      ],
    });
    expect(Object.keys(result)).toEqual(["githubactions"]);
  });

  it("leaves out what is somebody else's, what came from outside and what is hidden", () => {
    const out: Partial<typeof task>[] = [
      { shared: others },
      { addedBy: "member" },
      { guestText: true },
      { sourceAt: day },
      { sourceFrom: "Phone" },
      { sourceUrl: "https://example.com" },
      { ticketMine: false },
    ];
    const eks = { ...note, title: "EKS", body: "EKS" };
    const role = {
      owner: "Sam",
      people: [],
      invites: [],
      notesShared: false,
    };
    expect(
      ties({
        tasks: [
          ...out.map((over, i) => ({ ...task, ...over, id: `${i}` })),
          { ...task, title: "Tidy up", tagIds: ["theirs", "joined"] },
        ],
        projects: [
          { ...project, title: "EKS", sharing: { ...role, role: "editor" } },
        ],
        tags: [
          {
            id: "theirs",
            name: "eks",
            isProjectPrimary: false,
            projectId: "p",
            shared: true,
          },
          {
            id: "joined",
            name: "eks",
            isProjectPrimary: false,
            projectId: "p",
          },
        ],
        notes: [
          { ...eks, hidden: true },
          { ...eks, guestText: true },
          { ...eks, sourceAt: day },
          { ...eks, sourceFrom: "Phone" },
          { ...eks, sourceUrl: "https://example.com" },
          { ...eks, shared: { by: "Sam", project: "Platform" } },
          { ...eks, title: "Daily brief 2026-12-10" },
        ],
      }),
    ).toEqual({});
  });
});
