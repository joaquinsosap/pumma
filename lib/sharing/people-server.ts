// Letting somebody into a project, and ending it.
//
// The link is the invitation: PUMMA sends no mail, so its owner copies it and
// sends it themselves. It holds 32 random bytes, works once, and only their
// fingerprint is stored, so a copy of the database opens nothing.
import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { getProject, listProjects, updateProject } from "@/lib/db/projects";
import {
  deleteInvite,
  findInvite,
  insertInvite,
  insertMember,
  listInvites,
  listMemberships,
  listProjectPeople,
  removeMember,
  setMemberRole,
  takeInvite,
  updateMember,
} from "@/lib/db/sharing";
import {
  deleteTag,
  ensureLifeTags,
  insertTag,
  listTags,
} from "@/lib/db/tags";
import { listProjectTasks } from "@/lib/db/tasks";
import { getUser } from "@/lib/db/users";
import type { ProjectInvite, ProjectMember } from "@/lib/schemas";
import { memberRowId } from "@/lib/sharing/member-id";
import {
  INVITE_DAYS,
  linkTagName,
  MAX_JOINED,
  MAX_OPEN_LINKS,
  MAX_PEOPLE,
  personName,
} from "@/lib/sharing/rules";
import type { EntityLifeArea } from "@/lib/types";

type Role = ProjectMember["role"];
type Outcome<T> = ({ ok: true } & T) | { ok: false; error: string };

const no = (error: string) => ({ ok: false as const, error });
const DEAD_LINK = "This link does not work any more. Ask for a new one.";

const now = () => new Date().toISOString();
const fingerprint = (token: string) =>
  createHash("sha256").update(token).digest("hex");
/** What a token looks like, so nothing else is ever looked up. */
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

async function isDemo(userId: string): Promise<boolean> {
  return Boolean((await getUser(userId))?.isDemo);
}

/** One link into a project of this account, for one person. The token is only ever known here and by whoever gets the link. */
export async function makeInvite(
  ownerId: string,
  projectId: string,
  role: Role,
): Promise<Outcome<{ token: string; invite: ProjectInvite }>> {
  const project = await getProject(ownerId, projectId);
  if (!project) return no("Only the person whose project it is can invite.");
  if (await isDemo(ownerId)) {
    return no("A demo can't share. Make an account first.");
  }
  if (project.ticketUrl) {
    return no("This project comes from Jira, so it can't be shared.");
  }
  const createdAt = now();
  const [people, links] = await Promise.all([
    listProjectPeople(ownerId, projectId),
    listInvites(ownerId, createdAt),
  ]);
  if (people.length >= MAX_PEOPLE) {
    return no(`A project can have ${MAX_PEOPLE} people besides you.`);
  }
  if (links.filter((l) => l.projectId === projectId).length >= MAX_OPEN_LINKS) {
    return no(`${MAX_OPEN_LINKS} links are waiting already. Cancel one first.`);
  }
  const token = randomBytes(32).toString("base64url");
  const invite = await insertInvite({
    projectId,
    userId: ownerId,
    role,
    tokenHash: fingerprint(token),
    createdAt,
    expiresAt: new Date(
      Date.parse(createdAt) + INVITE_DAYS * 86_400_000,
    ).toISOString(),
  });
  return { ok: true, token, invite };
}

export async function cancelInvite(
  ownerId: string,
  id: string,
): Promise<boolean> {
  return deleteInvite(ownerId, id);
}

/** The project behind a link that still works, or null. */
async function openInvite(token: string) {
  if (!TOKEN.test(token)) return null;
  const invite = await findInvite(fingerprint(token), now());
  const project =
    invite && (await getProject(invite.userId, invite.projectId));
  return invite && project && !project.ticketUrl ? { invite, project } : null;
}

export type InviteView = {
  title: string;
  color: string;
  owner: string;
  role: Role;
  tasks: number;
  expiresAt: string;
};

/** What a link opens, for the page that asks whether to join. Whoever holds the link may see this much. */
export async function lookAtInvite(token: string): Promise<InviteView | null> {
  const open = await openInvite(token);
  if (!open) return null;
  const { invite, project } = open;
  const [owner, tasks] = await Promise.all([
    getUser(invite.userId),
    listProjectTasks(invite.userId, project.id),
  ]);
  return {
    title: project.title,
    color: project.color,
    owner: personName(owner?.name),
    role: invite.role,
    tasks: tasks.length,
    expiresAt: invite.expiresAt,
  };
}

/** Use a link: from here on this person is in the project, with a tag of their own that files things into it. */
export async function joinProject(
  userId: string,
  token: string,
  lifeArea: EntityLifeArea,
): Promise<Outcome<{ projectId: string; title: string; tagName: string }>> {
  const open = await openInvite(token);
  if (!open) return no(DEAD_LINK);
  const { invite, project } = open;
  const { userId: ownerId, projectId } = invite;

  // Everything that can say no comes before the link is used up.
  if (ownerId === userId) {
    return no("This is your own project. The link is for somebody else.");
  }
  if (await isDemo(userId)) {
    return no("A demo can't join a project. Make an account first.");
  }
  const [joined, people] = await Promise.all([
    listMemberships(userId),
    listProjectPeople(ownerId, projectId),
  ]);
  if (joined.some((m) => m.projectId === projectId)) {
    return no("You are already in this project.");
  }
  if (joined.length >= MAX_JOINED) {
    return no(`You are in ${MAX_JOINED} projects already. Leave one first.`);
  }
  if (people.length >= MAX_PEOPLE) return no("This project is full.");
  if (!(await takeInvite(fingerprint(token), now()))) return no(DEAD_LINK);

  await ensureLifeTags(userId);
  const owner = personName((await getUser(ownerId))?.name);
  const taken = (await listTags(userId)).map((t) => t.name);
  let tag = null;
  // The name can be taken in between, by another tab: the next one is tried.
  for (let i = 0; i < 5 && !tag; i++) {
    const name = linkTagName(project.title, owner, taken);
    tag = await insertTag(userId, name, {
      projectId,
      isProjectPrimary: true,
      color: project.color,
    });
    taken.push(name);
  }
  if (!tag) return no("Could not join. Ask for a new link.");

  const orders = [
    ...(await listProjects(userId)).map((p) => p.order),
    ...joined.map((m) => m.order),
  ];
  const member = await insertMember({
    projectId,
    ownerId,
    userId,
    role: invite.role,
    tagId: tag.id,
    lifeArea,
    // First in their own order, like a project they just made.
    order: Math.min(0, ...orders) - 1,
    shareNotes: false,
    joinedAt: now(),
  });
  if (!member) {
    await deleteTag(userId, tag.id);
    return no("You are already in this project.");
  }
  // Deleted while they were joining: a way into nothing is not left behind.
  if (!(await getProject(ownerId, projectId))) {
    await removeMember(userId, member.id);
    return no(DEAD_LINK);
  }
  return { ok: true, projectId, title: project.title, tagName: tag.name };
}

/** Take somebody out of a project of this account. */
export async function removePerson(
  ownerId: string,
  memberId: string,
): Promise<boolean> {
  const gone = await removeMember(ownerId, memberId);
  return gone !== null;
}

/** Leave a project somebody else let this person into. What they added stays there. */
export async function leaveProject(
  userId: string,
  projectId: string,
): Promise<boolean> {
  const gone = await removeMember(userId, memberRowId(projectId, userId));
  return gone !== null;
}

export async function setPersonRole(
  ownerId: string,
  memberId: string,
  role: Role,
): Promise<boolean> {
  return setMemberRole(ownerId, memberId, role);
}

/** The side of life somebody keeps a joined project on. Theirs alone: nobody else's view of it moves. */
export async function setJoinedSide(
  userId: string,
  projectId: string,
  lifeArea: EntityLifeArea,
): Promise<boolean> {
  return (await updateMember(userId, projectId, { lifeArea })) !== null;
}

/** Each person's own switch: let the people in this project read my notes that wear its tag. */
export async function setNotesShared(
  userId: string,
  projectId: string,
  on: boolean,
): Promise<Outcome<object>> {
  if (await updateMember(userId, projectId, { shareNotes: on })) {
    return { ok: true };
  }
  const project = await getProject(userId, projectId);
  if (!project) return no("Project not found");
  const ownTag = (await listTags(userId)).some(
    (t) => t.projectId === projectId && t.isProjectPrimary,
  );
  if (on && !ownTag) {
    return no("This project has no tag of its own, so no note is filed in it.");
  }
  await updateProject(userId, projectId, { shareNotes: on });
  return { ok: true };
}
