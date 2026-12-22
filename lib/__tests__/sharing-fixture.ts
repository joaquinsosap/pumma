// Accounts, and a project one of them shares, for the tests about sharing.
import { listMemberships } from "@/lib/db/sharing";
import * as projects from "@/lib/db/projects";
import * as tags from "@/lib/db/tags";
import { insertUser } from "@/lib/db/users";
import type { Project, Tag, Task } from "@/lib/schemas";
import { joinProject, makeInvite } from "@/lib/sharing/people-server";
import { newId } from "@/lib/store/memory";

export type Account = {
  id: string;
  /** The life tags' ids, by name. */
  tags: Record<string, string>;
};

export async function account(name: string, isDemo = false): Promise<Account> {
  const id = newId();
  await insertUser({
    _id: id,
    name,
    email: `${name.toLowerCase()}@example.com`,
    createdAt: "2026-01-01",
    isDemo,
  });
  await tags.ensureLifeTags(id);
  const life = await tags.listTags(id);
  return { id, tags: Object.fromEntries(life.map((t) => [t.name, t.id])) };
}

export async function projectOf(
  owner: Account,
  title: string,
): Promise<Project> {
  return projects.insertProject({
    userId: owner.id,
    title,
    description: "What it is about",
    color: "oklch(0.6 0.1 20)",
    progress: 0,
    label: "0/0",
    goalId: null,
    tagIds: [owner.tags.personal],
    lifeArea: "personal",
    createdAt: "2026-12-01",
  });
}

export const tagOf = async (
  owner: Account,
  name: string,
  projectId: string | null,
  isProjectPrimary = false,
): Promise<Tag> =>
  (await tags.insertTag(owner.id, name, { projectId, isProjectPrimary }))!;

/** A whole task of this account's, to insert. */
export const taskOf = (
  owner: Account,
  over: Partial<Task> & { title: string },
) => ({
  userId: owner.id,
  description: "",
  subtasks: [],
  tagIds: [owner.tags.personal],
  priority: "med" as const,
  status: "todo" as const,
  due: null,
  projectId: null,
  goalId: null,
  lifeArea: "personal" as const,
  order: 0,
  createdAt: "2026-12-10",
  completedAt: null,
  ...over,
});

/** Send somebody a link into the project and have them use it, on their Work side. */
export async function letIn(
  owner: Account,
  project: Project,
  who: Account,
  role: "viewer" | "editor",
) {
  const link = await makeInvite(owner.id, project.id, role);
  if (!link.ok) throw new Error(link.error);
  const joined = await joinProject(who.id, link.token, "work");
  if (!joined.ok) throw new Error(joined.error);
  return joined;
}

/** Somebody's own tag for a project they joined. */
export const linkTagOf = async (who: Account, project: Project) =>
  (await listMemberships(who.id)).find((m) => m.projectId === project.id)!
    .tagId;
