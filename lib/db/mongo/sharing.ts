import { getDb } from "@/lib/mongodb";
import { newId } from "@/lib/store/memory";
import {
  projectInviteSchema,
  projectMemberSchema,
  toDto,
  type ProjectDoc,
  type ProjectInvite,
  type ProjectInviteDoc,
  type ProjectMember,
  type ProjectMemberDoc,
  type TagDoc,
  type TaskDoc,
} from "@/lib/schemas";
import { memberRowId } from "@/lib/sharing/member-id";
import type {
  NewInvite,
  NewMember,
  Place,
  ProjectStamp,
} from "@/lib/db/memory/sharing";

// Nothing here is encrypted: ids, roles and dates, no content. The project
// itself is read through its own repository, with its owner's key.

async function members() {
  return (await getDb()).collection<ProjectMemberDoc>("projectMembers");
}

async function invites() {
  return (await getDb()).collection<ProjectInviteDoc>("projectInvites");
}

const member = (doc: ProjectMemberDoc): ProjectMember =>
  toDto(projectMemberSchema.parse(doc));
const invite = (doc: ProjectInviteDoc): ProjectInvite =>
  toDto(projectInviteSchema.parse(doc));

export async function listMemberships(
  userId: string,
): Promise<ProjectMember[]> {
  const rows = await (await members()).find({ userId }).toArray();
  return rows.map(member);
}

export async function listPeopleOf(ownerId: string): Promise<ProjectMember[]> {
  const rows = await (await members())
    .find({ ownerId })
    .sort({ joinedAt: 1 })
    .toArray();
  return rows.map(member);
}

export async function listProjectPeople(
  ownerId: string,
  projectId: string,
): Promise<ProjectMember[]> {
  const rows = await (await members())
    .find({ ownerId, projectId })
    .sort({ joinedAt: 1 })
    .toArray();
  return rows.map(member);
}

/** Let somebody in. Null when they already are: the row's id is made from the project and the person, so the database itself refuses a second one. */
export async function insertMember(
  doc: NewMember,
): Promise<ProjectMember | null> {
  const full: ProjectMemberDoc = {
    ...doc,
    _id: memberRowId(doc.projectId, doc.userId),
  };
  const { _id, ...rest } = full;
  const res = await (await members()).updateOne(
    { _id },
    { $setOnInsert: rest },
    { upsert: true },
  );
  return res.upsertedCount ? member(full) : null;
}

export async function updateMember(
  userId: string,
  projectId: string,
  patch: Partial<Pick<ProjectMemberDoc, "lifeArea" | "shareNotes" | "layout">>,
): Promise<ProjectMember | null> {
  const doc = await (await members()).findOneAndUpdate(
    { userId, projectId },
    { $set: patch },
    { returnDocument: "after" },
  );
  return doc ? member(doc) : null;
}

export async function setMemberRole(
  ownerId: string,
  id: string,
  role: ProjectMemberDoc["role"],
): Promise<boolean> {
  const res = await (await members()).updateOne(
    { _id: id, ownerId },
    { $set: { role } },
  );
  return res.matchedCount > 0;
}

export async function reorderMemberships(
  userId: string,
  projectIds: string[],
): Promise<void> {
  if (!projectIds.length) return;
  await (await members()).bulkWrite(
    projectIds.map((projectId, order) => ({
      updateOne: { filter: { userId, projectId }, update: { $set: { order } } },
    })),
  );
}

/** See the memory implementation: gone, or an ordinary tag when something of theirs still wears it. */
async function dropLinkTag(userId: string, tagId: string): Promise<void> {
  const db = await getDb();
  const wearing = {
    userId,
    $or: [{ tagIds: tagId }, { trackTagIds: tagId }],
  };
  const worn = await Promise.all(
    ["tasks", "notes", "habits", "goals", "projects"].map((name) =>
      db.collection(name).findOne(wearing, { projection: { _id: 1 } }),
    ),
  );
  const tags = db.collection<TagDoc>("tags");
  if (worn.some(Boolean)) {
    await tags.updateOne(
      { _id: tagId, userId },
      { $set: { projectId: null, isProjectPrimary: false } },
    );
  } else {
    await tags.deleteOne({ _id: tagId, userId });
  }
}

export async function removeMember(
  by: string,
  id: string,
): Promise<ProjectMember | null> {
  const gone = await (await members()).findOneAndDelete({
    _id: id,
    $or: [{ ownerId: by }, { userId: by }],
  });
  if (!gone) return null;
  await dropLinkTag(gone.userId, gone.tagId);
  return member(gone);
}

export async function insertInvite(doc: NewInvite): Promise<ProjectInvite> {
  const full: ProjectInviteDoc = { ...doc, _id: newId() };
  const c = await invites();
  // The links that ran out go when a new one is made: nothing else ever reads them.
  await c.deleteMany({ userId: doc.userId, expiresAt: { $lte: doc.createdAt } });
  await c.insertOne(full);
  return invite(full);
}

export async function listInvites(
  ownerId: string,
  now: string,
): Promise<ProjectInvite[]> {
  const rows = await (await invites())
    .find({ userId: ownerId, expiresAt: { $gt: now } })
    .sort({ createdAt: 1 })
    .toArray();
  return rows.map(invite);
}

export async function findInvite(
  tokenHash: string,
  now: string,
): Promise<ProjectInvite | null> {
  const doc = await (await invites()).findOne({
    tokenHash,
    expiresAt: { $gt: now },
  });
  return doc ? invite(doc) : null;
}

/** Use a link up. The database hands it to one caller only. */
export async function takeInvite(
  tokenHash: string,
  now: string,
): Promise<ProjectInvite | null> {
  const doc = await (await invites()).findOneAndDelete({
    tokenHash,
    expiresAt: { $gt: now },
  });
  return doc ? invite(doc) : null;
}

export async function deleteInvite(
  ownerId: string,
  id: string,
): Promise<boolean> {
  const res = await (await invites()).deleteOne({ _id: id, userId: ownerId });
  return res.deletedCount > 0;
}

export async function endSharing(
  ownerId: string,
  projectId: string,
): Promise<number> {
  await (await invites()).deleteMany({ userId: ownerId, projectId });
  const c = await members();
  const gone = await c.find({ ownerId, projectId }).toArray();
  if (!gone.length) return 0;
  // Access ends first, for everybody at once. The tags are only tidying.
  await c.deleteMany({ ownerId, projectId });
  for (const m of gone) await dropLinkTag(m.userId, m.tagId);
  return gone.length;
}

/** See the memory implementation: `places` has to come from the membership rows of the person asking. */
export async function findTasksIn(
  places: Place[],
  ids: string[],
): Promise<{ id: string; projectId: string }[]> {
  if (!places.length || !ids.length) return [];
  const rows = await (await getDb())
    .collection<TaskDoc>("tasks")
    .find({
      _id: { $in: ids },
      $or: places.map((p) => ({ userId: p.ownerId, projectId: p.projectId })),
    })
    .project<{ _id: string; projectId: string }>({ projectId: 1 })
    .toArray();
  return rows.map((t) => ({ id: t._id, projectId: t.projectId }));
}

export async function projectStamps(places: Place[]): Promise<ProjectStamp[]> {
  if (!places.length) return [];
  const db = await getDb();
  const inside = {
    $or: places.map((p) => ({ userId: p.ownerId, projectId: p.projectId })),
  };
  const [projects, counts, tags] = await Promise.all([
    db
      .collection<ProjectDoc>("projects")
      .find({
        $or: places.map((p) => ({ _id: p.projectId, userId: p.ownerId })),
      })
      .project<{ _id: string; updatedAt?: string | null }>({ updatedAt: 1 })
      .toArray(),
    db
      .collection<TaskDoc>("tasks")
      .aggregate<{ _id: string; tasks: number; last: string | null }>([
        { $match: inside },
        {
          $group: {
            _id: "$projectId",
            tasks: { $sum: 1 },
            last: { $max: "$updatedAt" },
          },
        },
      ])
      .toArray(),
    // Read as stored: a sealed name is different bytes after every rename, which is all a stamp needs.
    db
      .collection<TagDoc>("tags")
      .find(inside)
      .sort({ _id: 1 })
      .project<{ _id: string; projectId: string; name: string; color: string }>(
        { projectId: 1, name: 1, color: 1 },
      )
      .toArray(),
  ]);
  const byProject = new Map(counts.map((c) => [c._id, c]));
  return projects.map((p) => ({
    projectId: p._id,
    stamp: JSON.stringify([
      p.updatedAt ?? null,
      byProject.get(p._id)?.tasks ?? 0,
      byProject.get(p._id)?.last ?? null,
      tags.filter((t) => t.projectId === p._id).map((t) => [t._id, t.name, t.color]),
    ]),
  }));
}
