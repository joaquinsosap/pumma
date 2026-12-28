// Tasks, projects, tags and notes for the person looking: their own rows, and
// the projects other people let them into.
//
// Same names and arguments as the plain repositories in lib/db, so a caller
// takes one or the other by its import. A shared row always comes from here.
// The plain ones only ever find the account's own rows, so whatever still uses
// them answers "Not found" about somebody else's task: forgetting to move a
// caller here hides a shared project from it, never opens one.
//
// Nothing here trusts what it was told earlier. Every call starts from the
// membership rows as they are now, and every write to an owner's row holds
// only while the task is still in that project.
import "server-only";

import { cache } from "react";
import * as notes from "@/lib/db/notes";
import * as projects from "@/lib/db/projects";
import {
  findTasksIn,
  listInvites,
  listMemberships,
  listPeopleOf,
  listProjectPeople,
  reorderMemberships,
} from "@/lib/db/sharing";
import * as tags from "@/lib/db/tags";
import * as tasks from "@/lib/db/tasks";
import { getUser } from "@/lib/db/users";
import { lifeTagNamesForView } from "@/lib/life-area-sync";
import type {
  Note,
  Project,
  ProjectMember,
  Subtask,
  Tag,
  Task,
  TaskDoc,
} from "@/lib/schemas";
import {
  checkedSubtasks,
  extraTags,
  noteForReader,
  patchFromMember,
  projectForMember,
  sharingFor,
  tagForMember,
  taskBackToMember,
  taskForMember,
  taskForOwner,
  taskFromMember,
  type Door,
  type Who,
} from "@/lib/sharing/crossing";
import { personName, sharedTagNames } from "@/lib/sharing/rules";
import type { SubtaskChange } from "@/lib/subtask-changes";
import { entityId } from "@/lib/validation";

type NewTask = Parameters<typeof tasks.insertTask>[0];
type NewNote = Parameters<typeof notes.insertNote>[0];

// ---------------------------------------------------------------------------
// Who is in what

/** Names and addresses of these accounts. Each is read once per page. */
export async function whoAre(ids: string[]): Promise<Who> {
  const unique = [...new Set(ids)];
  const users = await Promise.all(unique.map((id) => getUser(id)));
  return new Map(
    unique.map((id, i) => [
      id,
      { name: personName(users[i]?.name), email: users[i]?.email ?? null },
    ]),
  );
}

/** Open one project for somebody who is in it. Null when the project is gone. */
async function openDoor(
  member: ProjectMember,
  mine: Tag[],
): Promise<Door | null> {
  const { ownerId, projectId } = member;
  const [project, ownerTags, people] = await Promise.all([
    projects.getProject(ownerId, projectId),
    tags.listTags(ownerId),
    listProjectPeople(ownerId, projectId),
  ]);
  if (!project) return null;
  const sides = lifeTagNamesForView(member.lifeArea);
  return {
    member,
    project,
    people,
    who: await whoAre([ownerId, ...people.map((m) => m.userId)]),
    tags: ownerTags.filter((t) => t.projectId === projectId),
    lifeTagIds: mine
      .filter((t) => sides.includes(t.name.toLowerCase()))
      .map((t) => t.id),
  };
}

/** Every project of somebody else's this person can open. */
const doorsOf = cache(async (userId: string): Promise<Door[]> => {
  const rows = await listMemberships(userId);
  if (!rows.length) return [];
  const mine = await tags.listTags(userId);
  const doors = await Promise.all(rows.map((m) => openDoor(m, mine)));
  return doors.filter((d): d is Door => d !== null);
});

/** The door to one project, when it is somebody else's and this person is in it. */
async function doorTo(userId: string, projectId: string): Promise<Door | null> {
  const row = (await listMemberships(userId)).find(
    (m) => m.projectId === projectId,
  );
  return row ? openDoor(row, await tags.listTags(userId)) : null;
}

/** The tasks among these that sit in projects this person joined, each under its door. */
async function behindDoors(
  userId: string,
  ids: string[],
): Promise<{ door: Door; ids: string[] }[]> {
  if (!ids.length) return [];
  const rows = await listMemberships(userId);
  if (!rows.length) return [];
  const found = await findTasksIn(
    rows.map(({ ownerId, projectId }) => ({ ownerId, projectId })),
    ids,
  );
  const mine = found.length ? await tags.listTags(userId) : [];
  const groups = await Promise.all(
    rows.map(async (row) => {
      const here = found.filter((t) => t.projectId === row.projectId);
      const door = here.length ? await openDoor(row, mine) : null;
      return door ? [{ door, ids: here.map((t) => t.id) }] : [];
    }),
  );
  return groups.flat();
}

// ---------------------------------------------------------------------------
// Tasks

/** Somebody's own tasks, each saying who added it when that was another person in the project. */
async function asOwner(userId: string, own: Task[]): Promise<Task[]> {
  if (!own.some((t) => t.addedBy)) return own;
  const people = await listPeopleOf(userId);
  const who = await whoAre(people.map((m) => m.userId));
  return own.map((t) => taskForOwner(t, people, who));
}

const oneAsOwner = async (userId: string, task: Task): Promise<Task> =>
  (await asOwner(userId, [task]))[0];

const newestFirst = (
  a: { createdAt: string; order: number },
  b: { createdAt: string; order: number },
) =>
  a.createdAt < b.createdAt
    ? 1
    : a.createdAt > b.createdAt
      ? -1
      : a.order - b.order;

export const listTasks = cache(async (userId: string): Promise<Task[]> => {
  const [own, doors] = await Promise.all([
    tasks.listTasks(userId).then((rows) => asOwner(userId, rows)),
    doorsOf(userId),
  ]);
  if (!doors.length) return own;
  const shared = await Promise.all(
    doors.map(async (door) =>
      (
        await tasks.listProjectTasks(door.member.ownerId, door.member.projectId)
      ).map((t) => taskForMember(t, door)),
    ),
  );
  return [...own, ...shared.flat()].sort(newestFirst);
});

export const getTask = cache(
  async (userId: string, id: string): Promise<Task | null> => {
    const own = await tasks.getTask(userId, id);
    if (own) return oneAsOwner(userId, own);
    return (await sharedTasks(userId, [id]))[0] ?? null;
  },
);

export async function getTasksByIds(
  userId: string,
  ids: string[],
): Promise<Task[]> {
  const own = await tasks.getTasksByIds(userId, ids);
  const found = new Set(own.map((t) => t.id));
  const rest = ids.filter((id) => !found.has(id));
  return [
    ...(await asOwner(userId, own)),
    ...(rest.length ? await sharedTasks(userId, rest) : []),
  ];
}

async function sharedTasks(userId: string, ids: string[]): Promise<Task[]> {
  const groups = await behindDoors(userId, ids);
  const lists = await Promise.all(
    groups.map(async ({ door, ids: here }) =>
      (await tasks.getTasksByIds(door.member.ownerId, here))
        // It can have left the project between the two reads.
        .filter((t) => t.projectId === door.member.projectId)
        .map((t) => taskForMember(t, door)),
    ),
  );
  return lists.flat();
}

/** For the reminder planner, every minute for every open tab: no names, no tags, and only projects this person can work in. */
export async function listTasksForPlanning(
  userId: string,
  from: string,
  to: string,
): Promise<Task[]> {
  const [own, joined] = await Promise.all([
    tasks.listTasksForPlanning(userId, from, to),
    listMemberships(userId),
  ]);
  const shared = await Promise.all(
    joined
      .filter((m) => m.role === "editor")
      .map((m) =>
        tasks.listTasksForPlanning(m.ownerId, from, to, m.projectId),
      ),
  );
  return [...own, ...shared.flat().map((t) => ({ ...t, userId }))];
}

/** A new row of somebody's own. An undone delete brings `addedBy` back as the membership row's id, never as an account's. */
async function ownRow(task: NewTask): Promise<NewTask> {
  const { shared: _shared, addedBy, ...row } = task as NewTask & {
    shared?: unknown;
  };
  if (!addedBy || !row.projectId) return row;
  const people = await listProjectPeople(row.userId, row.projectId);
  const who = people.find((m) => m.id === addedBy);
  return who ? { ...row, addedBy: who.userId } : row;
}

/** Null when this person may only look at the project it is meant for. */
export async function insertTask(task: NewTask): Promise<Task | null> {
  return (await insertTasks([task]))[0] ?? null;
}

/** Each task into its project, whoever's that is. The ones that may not go in are left out. */
export async function insertTasks(rows: NewTask[]): Promise<Task[]> {
  if (!rows.length) return [];
  const userId = rows[0].userId;
  const doors = new Map<string, Door>();
  for (const id of new Set(rows.flatMap((r) => r.projectId ?? []))) {
    const door = await doorTo(userId, id);
    if (door) doors.set(id, door);
  }
  const made: Task[] = [];
  const own = rows.filter((r) => !doors.has(r.projectId ?? ""));
  if (own.length) {
    const inserted = await tasks.insertTasks(await Promise.all(own.map(ownRow)));
    made.push(...(await asOwner(userId, inserted)));
  }
  for (const door of doors.values()) {
    const { ownerId, projectId } = door.member;
    const ownerTags = await tags.listTags(ownerId);
    const docs = rows.flatMap((r) => {
      if (r.projectId !== projectId) return [];
      const doc = taskFromMember(r, door, ownerTags);
      // An undone delete brings its id back. One of another form would be a task the owner can't edit.
      const _id = entityId.safeParse(r._id).data;
      return doc ? [{ ...doc, _id, userId: ownerId }] : [];
    });
    const inserted = await tasks.insertTasks(docs);
    made.push(...inserted.map((t) => taskForMember(t, door)));
  }
  return made;
}

/**
 * Change a task, and move it between accounts when its project changes hands.
 * Null when it is not there, or not this person's to change that way. With
 * `asRead` it is written only while nobody wrote to it since that read, for a
 * change that stays in its project.
 */
export async function updateTask(
  userId: string,
  id: string,
  patch: Partial<TaskDoc>,
  asRead?: { updatedAt: string | null },
): Promise<Task | null> {
  // The stamp alone: callers hand over the task they read, and the rest of it is not a filter.
  const held = asRead && { updatedAt: asRead.updatedAt };
  const into = patch.projectId ? await doorTo(userId, patch.projectId) : null;
  if (!into) {
    const own = await tasks.updateTask(userId, id, patch, held);
    if (own) return oneAsOwner(userId, own);
  }

  const [hit] = await behindDoors(userId, [id]);
  if (!hit) return into ? handOver(userId, id, patch, into) : null;

  const from = hit.door;
  const { ownerId, projectId } = from.member;
  const stays = patch.projectId === undefined || patch.projectId === projectId;
  if (stays) {
    const current = await tasks.getTask(ownerId, id);
    const next = current && patchFromMember(patch, current, from);
    if (!next) return null;
    const saved = Object.keys(next).length
      ? await tasks.updateTask(ownerId, id, next, { projectId, ...held })
      : current;
    return saved && taskForMember(saved, from);
  }

  // Out of the project: only what this person added, checked again on the row as it is at that moment.
  if (into) {
    const ownerTags = await tags.listTags(into.member.ownerId);
    const moved = await tasks.transferTask(
      ownerId,
      id,
      into.member.ownerId,
      (current) => {
        const back = taskBackToMember(current, patch, from);
        const asked = { ...back, tagIds: patch.tagIds ?? [] };
        return back && taskFromMember(asked, into, ownerTags);
      },
    );
    return moved && taskForMember(moved, into);
  }
  return tasks.transferTask(ownerId, id, userId, (current) =>
    taskBackToMember(current, patch, from),
  );
}

/** One of somebody's own tasks into a project they joined: from then on it is a row of the project's owner. */
async function handOver(
  userId: string,
  id: string,
  patch: Partial<TaskDoc>,
  into: Door,
): Promise<Task | null> {
  const { ownerId } = into.member;
  const ownerTags = await tags.listTags(ownerId);
  const moved = await tasks.transferTask(userId, id, ownerId, (current) =>
    taskFromMember({ ...current, ...patch }, into, ownerTags),
  );
  return moved && taskForMember(moved, into);
}

/** Returns how many were changed. What stays in its project goes in one write per account, so a board with other people's cards costs no more to reorder. */
export async function updateTasks(
  userId: string,
  patches: { id: string; patch: Partial<TaskDoc> }[],
): Promise<number> {
  if (!patches.length) return 0;
  const joined = await listMemberships(userId);
  if (!joined.length) return tasks.updateTasks(userId, patches);
  const ids = patches.map((p) => p.id);
  const own = new Set(
    (await tasks.getTasksByIds(userId, ids)).map((t) => t.id),
  );
  const homes = await behindDoors(
    userId,
    ids.filter((id) => !own.has(id)),
  );
  const theirs = new Set(joined.map((m) => m.projectId));
  const changesHands = ({ id, patch }: (typeof patches)[number]) => {
    if (own.has(id)) return theirs.has(patch.projectId ?? "");
    const home = homes.find((h) => h.ids.includes(id));
    return (
      patch.projectId !== undefined &&
      patch.projectId !== home?.door.member.projectId
    );
  };
  const moving = patches.filter(changesHands);
  const staying = patches.filter((p) => !moving.includes(p));

  let changed = await tasks.updateTasks(
    userId,
    staying.filter((p) => own.has(p.id)),
  );
  for (const { door, ids: here } of homes) {
    const { ownerId, projectId } = door.member;
    const rows = await tasks.getTasksByIds(ownerId, here);
    const allowed = staying.flatMap(({ id, patch }) => {
      const current = rows.find((t) => t.id === id);
      const next = current && patchFromMember(patch, current, door);
      return next && Object.keys(next).length ? [{ id, patch: next }] : [];
    });
    changed += await tasks.updateTasks(ownerId, allowed, { projectId });
  }
  for (const { id, patch } of moving) {
    if (await updateTask(userId, id, patch)) changed += 1;
  }
  return changed;
}

/** Runs one checklist write on whoever's task it is, and marks the words as a guest's when they are. */
async function onChecklist(
  userId: string,
  id: string,
  writesWords: boolean,
  write: (
    ownerId: string,
    scope?: { projectId: string },
  ) => Promise<Task | null>,
): Promise<Task | null> {
  const own = await write(userId);
  if (own) return oneAsOwner(userId, own);
  const [hit] = await behindDoors(userId, [id]);
  if (!hit || hit.door.member.role !== "editor") return null;
  const { ownerId, projectId } = hit.door.member;
  const saved = await write(ownerId, { projectId });
  if (saved && writesWords && !saved.guestText) {
    await tasks.updateTask(ownerId, id, { guestText: true }, { projectId });
  }
  return saved && taskForMember(saved, hit.door);
}

export async function changeSubtask(
  userId: string,
  id: string,
  change: SubtaskChange,
): Promise<Task | null> {
  const words = change.kind === "add" || change.kind === "rename";
  if (words && !checkedSubtasks([{ ...change, done: false }])) return null;
  return onChecklist(userId, id, words, (ownerId, scope) =>
    tasks.changeSubtask(ownerId, id, change, scope),
  );
}

export async function rewriteSubtasks(
  userId: string,
  id: string,
  build: (current: Subtask[]) => Subtask[],
): Promise<Task | null> {
  return onChecklist(userId, id, true, (ownerId, scope) =>
    tasks.rewriteSubtasks(
      ownerId,
      id,
      (current) => {
        const next = build(current);
        // Somebody else's row takes it only in the right shape.
        return scope ? (checkedSubtasks(next) ?? current) : next;
      },
      scope,
    ),
  );
}

export async function deleteTask(userId: string, id: string): Promise<boolean> {
  return (await deleteTasks(userId, [id])) > 0;
}

/** Returns how many went. In somebody else's project that is only what this person added, and not once it follows a ticket. */
export async function deleteTasks(
  userId: string,
  ids: string[],
): Promise<number> {
  let gone = await tasks.deleteTasks(userId, ids);
  if (gone === ids.length) return gone;
  for (const { door, ids: here } of await behindDoors(userId, ids)) {
    const { ownerId, projectId } = door.member;
    const mine = (await tasks.getTasksByIds(ownerId, here)).filter(
      (t) => taskForMember(t, door).shared?.remove,
    );
    gone += await tasks.deleteTasks(
      ownerId,
      mine.map((t) => t.id),
      { projectId, addedBy: userId },
    );
  }
  return gone;
}

// ---------------------------------------------------------------------------
// Projects

/** This person's own projects, saying who else is in each one that is shared or has an unused link. */
async function withPeople(userId: string, own: Project[]): Promise<Project[]> {
  const [people, invites] = await Promise.all([
    listPeopleOf(userId),
    listInvites(userId, new Date().toISOString()),
  ]);
  if (!people.length && !invites.length) return own;
  const who = await whoAre([userId, ...people.map((m) => m.userId)]);
  return own.map((p) => {
    const inIt = people.filter((m) => m.projectId === p.id);
    const links = invites.filter((i) => i.projectId === p.id);
    if (!inIt.length && !links.length) return p;
    return {
      ...p,
      sharing: sharingFor(
        userId,
        { ownerId: userId, shareNotes: Boolean(p.shareNotes) },
        inIt,
        who,
        links,
      ),
    };
  });
}

export const listProjects = cache(async (userId: string): Promise<Project[]> => {
  const [own, doors] = await Promise.all([
    projects.listProjects(userId).then((rows) => withPeople(userId, rows)),
    doorsOf(userId),
  ]);
  if (!doors.length) return own;
  return [...own, ...doors.map(projectForMember)].sort((a, b) =>
    a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0,
  );
});

export const getProject = cache(
  async (userId: string, id: string): Promise<Project | null> => {
    const own = await projects.getProject(userId, id);
    if (own) return (await withPeople(userId, [own]))[0];
    const door = await doorTo(userId, id);
    return door && projectForMember(door);
  },
);

/** One order for the rail, own and joined together: the place in the array is written wherever each one keeps it. */
export async function reorderProjects(
  userId: string,
  ids: string[],
): Promise<void> {
  await Promise.all([
    projects.reorderProjects(userId, ids),
    reorderMemberships(userId, ids),
  ]);
}

// ---------------------------------------------------------------------------
// Tags

/** This person's tags, then the other tags of the projects they joined. Those are marked, and can't be changed from here. */
export const listTags = cache(async (userId: string): Promise<Tag[]> => {
  const [own, doors] = await Promise.all([
    tags.listTags(userId),
    doorsOf(userId),
  ]);
  if (!doors.length) return own;
  const extras = [...doors]
    .sort((a, b) => a.member.joinedAt.localeCompare(b.member.joinedAt))
    .flatMap((door) => extraTags(door).map((tag) => ({ tag, door })));
  const names = sharedTagNames(
    extras.map(({ tag, door }) => ({
      id: tag.id,
      name: tag.name,
      link: own.find((t) => t.id === door.member.tagId)?.name ?? "shared",
    })),
    own.map((t) => t.name),
  );
  const roles = new Map(doors.map((d) => [d.member.tagId, d.member.role]));
  return [
    ...own.map((t) => {
      const role = roles.get(t.id);
      if (!role) return t;
      return role === "viewer"
        ? { ...t, joined: true, viewOnly: true }
        : { ...t, joined: true };
    }),
    ...extras.map(({ tag, door }, i) =>
      tagForMember(tag, door, names.get(tag.id) ?? tag.name, own.length + i),
    ),
  ];
});

/** The tags by these names as this person sees them, for a task: a joined project's own among them. A name nobody has becomes a tag of theirs. */
export async function ensureTags(
  userId: string,
  names: string[],
): Promise<string[]> {
  const byName = new Map(
    (await listTags(userId)).map((t) => [t.name.toLowerCase(), t.id]),
  );
  const ids: string[] = [];
  for (const name of names) {
    const known = byName.get(name.toLowerCase());
    ids.push(known ?? (await tags.ensureTags(userId, [name]))[0]);
  }
  return ids;
}

// ---------------------------------------------------------------------------
// Notes

/** A place where somebody lets their own notes be read: the ones under this tag, by the people in this project. */
type NotesShared = {
  tagId: string;
  ownerId: string;
  projectId: string;
  title: string;
};

/** Every place this person's own notes are read by others. */
async function notesTheyShare(userId: string): Promise<NotesShared[]> {
  const [joined, people] = await Promise.all([
    listMemberships(userId),
    listPeopleOf(userId),
  ]);
  const out: NotesShared[] = [];
  for (const { shareNotes, tagId, ownerId, projectId } of joined) {
    if (!shareNotes) continue;
    const project = await projects.getProject(ownerId, projectId);
    if (project) out.push({ tagId, ownerId, projectId, title: project.title });
  }
  const shared = new Set(people.map((m) => m.projectId));
  if (shared.size) {
    const [own, mine] = await Promise.all([
      projects.listProjects(userId),
      tags.listTags(userId),
    ]);
    for (const p of own) {
      if (!p.shareNotes || !shared.has(p.id)) continue;
      const flagship = mine.find(
        (t) => t.projectId === p.id && t.isProjectPrimary,
      );
      if (!flagship) continue;
      out.push({
        tagId: flagship.id,
        ownerId: userId,
        projectId: p.id,
        title: p.title,
      });
    }
  }
  return out;
}

/** The notes the others share in the projects this person is in, theirs or joined. */
async function notesOfOthers(userId: string): Promise<Note[]> {
  const [doors, people] = await Promise.all([
    doorsOf(userId),
    listPeopleOf(userId),
  ]);
  const reads: Promise<Note[]>[] = [];
  const read = (
    writerId: string,
    tagId: string,
    reader: Parameters<typeof noteForReader>[1],
    from: { by: string; project: string },
  ) =>
    reads.push(
      notes
        .listNotesWithTag(writerId, tagId)
        .then((rows) => rows.map((n) => noteForReader(n, reader, from))),
    );

  for (const door of doors) {
    const { member, project } = door;
    const reader = {
      userId,
      tagId: member.tagId,
      lifeTagIds: door.lifeTagIds,
      lifeArea: member.lifeArea,
    };
    const from = (id: string) => ({
      by: door.who.get(id)?.name ?? "Someone",
      project: project.title,
    });
    const flagship = door.tags.find((t) => t.isProjectPrimary);
    if (project.shareNotes && flagship) {
      read(member.ownerId, flagship.id, reader, from(member.ownerId));
    }
    for (const other of door.people) {
      if (other.userId === userId || !other.shareNotes) continue;
      read(other.userId, other.tagId, reader, from(other.userId));
    }
  }

  const writers = people.filter((m) => m.shareNotes);
  if (writers.length) {
    const [own, mine, who] = await Promise.all([
      projects.listProjects(userId),
      tags.listTags(userId),
      whoAre(writers.map((m) => m.userId)),
    ]);
    for (const m of writers) {
      const project = own.find((p) => p.id === m.projectId);
      if (!project) continue;
      read(
        m.userId,
        m.tagId,
        {
          userId,
          tagId:
            mine.find((t) => t.projectId === project.id && t.isProjectPrimary)
              ?.id ?? null,
          lifeTagIds: project.tagIds,
          lifeArea: project.lifeArea,
        },
        { by: who.get(m.userId)?.name ?? "Someone", project: project.title },
      );
    }
  }

  // One note under the tags of two projects arrives twice.
  const once = new Map<string, Note>();
  for (const note of (await Promise.all(reads)).flat()) {
    if (!once.has(note.id)) once.set(note.id, note);
  }
  return [...once.values()];
}

/** Where other people read a note of theirs. A hidden one is read by nobody else. */
const sharedAt = (note: Note, shares: NotesShared[]) =>
  note.hidden ? undefined : shares.find((s) => note.tagIds.includes(s.tagId));

/** The title of the project other people read this note of theirs in, or null. */
export async function noteReadIn(
  userId: string,
  note: Note,
): Promise<string | null> {
  return sharedAt(note, await notesTheyShare(userId))?.title ?? null;
}

export const listNotes = cache(async (userId: string): Promise<Note[]> => {
  const [own, shares, others] = await Promise.all([
    notes.listNotes(userId),
    notesTheyShare(userId),
    notesOfOthers(userId),
  ]);
  if (!shares.length && !others.length) return own;
  const seen = own.map((note) => {
    const where = sharedAt(note, shares);
    return where
      ? { ...note, shared: { by: null, project: where.title } }
      : note;
  });
  return [...seen, ...others].sort((a, b) =>
    a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0,
  );
});

/** Stamp the projects a note is shared in. A note's own date is only a day, too coarse for the others' pages to notice an edit by. */
async function noteTouched(shares: NotesShared[], tagIds: string[]) {
  for (const s of shares) {
    if (tagIds.includes(s.tagId)) {
      await projects.touchProjects(s.ownerId, [s.projectId]);
    }
  }
}

export async function insertNote(note: NewNote): Promise<Note> {
  const { shared: _shared, ...row } = note as NewNote & { shared?: unknown };
  const made = await notes.insertNote(row);
  await noteTouched(await notesTheyShare(made.userId), made.tagIds);
  return made;
}

export async function updateNote(
  userId: string,
  id: string,
  patch: Parameters<typeof notes.updateNote>[2],
): Promise<Note | null> {
  const shares = await notesTheyShare(userId);
  // A tag taken off takes its pin along. A merge brings the pin's new tag itself.
  const before = patch.tagIds ? await notes.getNote(userId, id) : null;
  if (
    before?.groupTagId &&
    patch.groupTagId === undefined &&
    !patch.tagIds?.includes(before.groupTagId)
  ) {
    patch = { ...patch, groupTagId: null };
  }
  const saved = await notes.updateNote(userId, id, patch);
  // Taking the tag off is a change to the others too, so the tags it had count as well.
  await noteTouched(shares, [
    ...(before?.tagIds ?? []),
    ...(saved?.tagIds ?? []),
  ]);
  return saved;
}

export async function deleteNote(userId: string, id: string): Promise<boolean> {
  const shares = await notesTheyShare(userId);
  const before = shares.length ? await notes.getNote(userId, id) : null;
  const gone = await notes.deleteNote(userId, id);
  if (gone) await noteTouched(shares, before?.tagIds ?? []);
  return gone;
}
