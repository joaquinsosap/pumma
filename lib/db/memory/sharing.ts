import { getStore, newId } from "@/lib/store/memory";
import {
  projectInviteSchema,
  projectMemberSchema,
  toDto,
  type ProjectInvite,
  type ProjectInviteDoc,
  type ProjectMember,
  type ProjectMemberDoc,
} from "@/lib/schemas";
import { memberRowId } from "@/lib/sharing/member-id";

export type NewMember = Omit<ProjectMemberDoc, "_id">;
export type NewInvite = Omit<ProjectInviteDoc, "_id">;

/** A project by whose it is, taken from a membership row. */
export type Place = { ownerId: string; projectId: string };

/** What the ten second check reads of one project: `stamp` differs when anything in it changed. Never sent anywhere as it is. */
export type ProjectStamp = { projectId: string; stamp: string };

const member = (doc: ProjectMemberDoc): ProjectMember =>
  toDto(projectMemberSchema.parse(doc));
const invite = (doc: ProjectInviteDoc): ProjectInvite =>
  toDto(projectInviteSchema.parse(doc));

/** The projects other people let this person into. */
export async function listMemberships(
  userId: string,
): Promise<ProjectMember[]> {
  return getStore()
    .projectMembers.filter((m) => m.userId === userId)
    .map(member);
}

/** Everybody let into any project of this owner. */
export async function listPeopleOf(ownerId: string): Promise<ProjectMember[]> {
  return getStore()
    .projectMembers.filter((m) => m.ownerId === ownerId)
    .map(member);
}

export async function listProjectPeople(
  ownerId: string,
  projectId: string,
): Promise<ProjectMember[]> {
  return getStore()
    .projectMembers.filter(
      (m) => m.ownerId === ownerId && m.projectId === projectId,
    )
    .map(member);
}

/** Let somebody in. Null when they already are: the row's id is made from the project and the person. */
export async function insertMember(
  doc: NewMember,
): Promise<ProjectMember | null> {
  const store = getStore();
  const _id = memberRowId(doc.projectId, doc.userId);
  if (store.projectMembers.some((m) => m._id === _id)) return null;
  const full = { ...doc, _id };
  store.projectMembers.push(full);
  return member(full);
}

/** What a member decides for themselves about a project they are in. */
export async function updateMember(
  userId: string,
  projectId: string,
  patch: Partial<Pick<ProjectMemberDoc, "lifeArea" | "shareNotes" | "layout">>,
): Promise<ProjectMember | null> {
  const store = getStore();
  const idx = store.projectMembers.findIndex(
    (m) => m.userId === userId && m.projectId === projectId,
  );
  if (idx < 0) return null;
  store.projectMembers[idx] = { ...store.projectMembers[idx], ...patch };
  return member(store.projectMembers[idx]);
}

/** The owner's word on what somebody may do. */
export async function setMemberRole(
  ownerId: string,
  id: string,
  role: ProjectMemberDoc["role"],
): Promise<boolean> {
  const row = getStore().projectMembers.find(
    (m) => m._id === id && m.ownerId === ownerId,
  );
  if (!row) return false;
  row.role = role;
  return true;
}

/** The member's own order of projects, their own and shared ones together: the place in the array is the place in the rail. */
export async function reorderMemberships(
  userId: string,
  projectIds: string[],
): Promise<void> {
  const place = new Map(projectIds.map((id, index) => [id, index]));
  for (const row of getStore().projectMembers) {
    const order = place.get(row.projectId);
    if (row.userId === userId && order !== undefined) row.order = order;
  }
}

/** The tag a member filed things with, once there is nowhere to file them: gone, or an ordinary tag when something of theirs still wears it. */
function dropLinkTag(userId: string, tagId: string): void {
  const store = getStore();
  const wears = (row: {
    userId: string;
    tagIds?: string[];
    trackTagIds?: string[];
  }) =>
    row.userId === userId &&
    (row.tagIds?.includes(tagId) || row.trackTagIds?.includes(tagId));
  const worn =
    store.tasks.some(wears) ||
    store.notes.some(wears) ||
    store.habits.some(wears) ||
    store.goals.some(wears) ||
    store.projects.some(wears);
  const idx = store.tags.findIndex(
    (t) => t._id === tagId && t.userId === userId,
  );
  if (idx < 0) return;
  if (worn) {
    store.tags[idx] = {
      ...store.tags[idx],
      projectId: null,
      isProjectPrimary: false,
    };
  } else {
    store.tags.splice(idx, 1);
  }
}

/** End one person's access, by the owner or by themselves. The access goes first, their tag after. */
export async function removeMember(
  by: string,
  id: string,
): Promise<ProjectMember | null> {
  const store = getStore();
  const idx = store.projectMembers.findIndex(
    (m) => m._id === id && (m.ownerId === by || m.userId === by),
  );
  if (idx < 0) return null;
  const [gone] = store.projectMembers.splice(idx, 1);
  dropLinkTag(gone.userId, gone.tagId);
  return member(gone);
}

export async function insertInvite(doc: NewInvite): Promise<ProjectInvite> {
  const full = { ...doc, _id: newId() };
  getStore().projectInvites.push(full);
  return invite(full);
}

/** The links this owner made that can still be used. */
export async function listInvites(
  ownerId: string,
  now: string,
): Promise<ProjectInvite[]> {
  return getStore()
    .projectInvites.filter((i) => i.userId === ownerId && i.expiresAt > now)
    .map(invite);
}

export async function findInvite(
  tokenHash: string,
  now: string,
): Promise<ProjectInvite | null> {
  const doc = getStore().projectInvites.find(
    (i) => i.tokenHash === tokenHash && i.expiresAt > now,
  );
  return doc ? invite(doc) : null;
}

/** Use a link up. Only one caller ever gets it back. */
export async function takeInvite(
  tokenHash: string,
  now: string,
): Promise<ProjectInvite | null> {
  const store = getStore();
  const idx = store.projectInvites.findIndex(
    (i) => i.tokenHash === tokenHash && i.expiresAt > now,
  );
  if (idx < 0) return null;
  const [taken] = store.projectInvites.splice(idx, 1);
  return invite(taken);
}

export async function deleteInvite(
  ownerId: string,
  id: string,
): Promise<boolean> {
  const store = getStore();
  const idx = store.projectInvites.findIndex(
    (i) => i._id === id && i.userId === ownerId,
  );
  if (idx < 0) return false;
  store.projectInvites.splice(idx, 1);
  return true;
}

/** Nobody else is in the project any more, and no link opens it. Returns how many people were in it. */
export async function endSharing(
  ownerId: string,
  projectId: string,
): Promise<number> {
  const store = getStore();
  store.projectInvites = store.projectInvites.filter(
    (i) => !(i.userId === ownerId && i.projectId === projectId),
  );
  const gone = store.projectMembers.filter(
    (m) => m.ownerId === ownerId && m.projectId === projectId,
  );
  store.projectMembers = store.projectMembers.filter((m) => !gone.includes(m));
  for (const m of gone) dropLinkTag(m.userId, m.tagId);
  return gone.length;
}

/**
 * Which of these tasks sit in these projects, and in which. The one read that
 * starts from a list of projects instead of an account, so what is passed in
 * has to come from the membership rows of the person asking.
 */
export async function findTasksIn(
  places: Place[],
  ids: string[],
): Promise<{ id: string; projectId: string }[]> {
  const wanted = new Set(ids);
  return getStore().tasks.flatMap((t) =>
    wanted.has(t._id) &&
    places.some((p) => p.ownerId === t.userId && p.projectId === t.projectId)
      ? [{ id: t._id, projectId: t.projectId as string }]
      : [],
  );
}

export async function projectStamps(places: Place[]): Promise<ProjectStamp[]> {
  const store = getStore();
  return places.flatMap(({ ownerId, projectId }) => {
    const project = store.projects.find(
      (p) => p._id === projectId && p.userId === ownerId,
    );
    if (!project) return [];
    const tasks = store.tasks.filter(
      (t) => t.userId === ownerId && t.projectId === projectId,
    );
    const last = tasks.map((t) => t.updatedAt ?? "").sort().at(-1) ?? "";
    const tags = store.tags
      .filter((t) => t.userId === ownerId && t.projectId === projectId)
      .map((t) => [t._id, t.name, t.color]);
    return [
      {
        projectId,
        stamp: JSON.stringify([project.updatedAt, tasks.length, last, tags]),
      },
    ];
  });
}
