// What crosses between two accounts that share a project.
//
// The project, its tasks and its tags stay rows of the owner's account. Going
// out, a row is rebuilt field by field for the person looking, so a field added
// to a task later does not cross until somebody adds it here. Coming in, a
// guest's write is an allow-list and is checked for shape: a malformed row in
// the owner's account would break every page they have.
//
// Pure: it reads nothing, so each crossing can be tested on its own.

import { z } from "zod";
import {
  subtaskSchema,
  type Note,
  type Project,
  type ProjectInvite,
  type ProjectMember,
  type ProjectSharing,
  type Subtask,
  type Tag,
  type Task,
  type TaskDoc,
  type TaskSharing,
} from "@/lib/schemas";
import { withProjectLifeTags } from "@/lib/life-area-sync";
import { PROJECT_COLORS } from "@/lib/project-colors";
import { AFTER_MAX, DAYS_MAX } from "@/lib/project-timeline";
import { keptLink } from "@/lib/share/link";
import { MAX_SUBTASKS } from "@/lib/subtask-changes";
import { taskElapsedSec } from "@/lib/time";
import { cssColor, entityId, isoDateTime, noteBody } from "@/lib/validation";

/** One project of somebody else's, open to one person, with all it takes to show it to them. */
export type Door = {
  member: ProjectMember;
  /** The owner's own row. Never sent anywhere as it is. */
  project: Project;
  /** Everybody let in, this person too. */
  people: ProjectMember[];
  who: Who;
  /** The owner's tags of this project, its own tag among them. */
  tags: Tag[];
  /** The member's life tags for the side they keep the project on. */
  lifeTagIds: string[];
};

/** Names and addresses by account id. An address leaves only through sharingFor, and only to the project's owner. */
export type Who = ReadonlyMap<string, { name: string; email: string | null }>;

const nameIn = (who: Who, id: string) => who.get(id)?.name ?? "Someone";

const exists = (date: string) => Number.isFinite(Date.parse(date));

/** A stored day, or a day with a time. Wider than what the app writes, so an old row still crosses. */
const stamp = z
  .string()
  .max(40)
  .regex(/^\d{4}-\d{2}-\d{2}/)
  .refine(exists);

/** A date for another person's page, which can't draw one that is no date. */
function dateOut<T>(date: string | null, without: T): string | T {
  return stamp.safeParse(date).data ?? without;
}

/** Sorts last, for a row whose own day is no date. */
const NO_DAY = "1970-01-01";

/** A colour for another person's page, where it goes into the styles: a colour and nothing after it. */
const colorOut = (color: string): string =>
  cssColor.safeParse(color).data ?? PROJECT_COLORS[0];

/** The tags a member picks among: the owner's, without the project's own, which their own tag stands in for. */
export const extraTags = (door: Door): Tag[] =>
  door.tags.filter((t) => !t.isProjectPrimary);

type Source = Pick<TaskDoc, "sourceUrl" | "sourceAt" | "checkedAt">;

/** What a shared link keeps across accounts: the link, because the card is no use without it, and its two days. Never which phone it came from. */
function sourceOf(task: Source): Source {
  const sourceUrl = keptLink(task.sourceUrl);
  const [sourceAt, checkedAt] = [task.sourceAt, task.checkedAt].map(
    (at) => at && dateOut(at, null),
  );
  return {
    ...(sourceUrl ? { sourceUrl } : {}),
    ...(sourceAt ? { sourceAt } : {}),
    ...(checkedAt ? { checkedAt } : {}),
  };
}

// ---------------------------------------------------------------------------
// Going out

/** The project as somebody who joined it has it. */
export function projectForMember(door: Door): Project {
  const { member, project } = door;
  return {
    id: project.id,
    userId: member.userId,
    title: project.title,
    description: project.description,
    color: colorOut(project.color),
    progress: project.progress,
    label: project.label,
    // The owner's goal is the owner's.
    goalId: null,
    tagIds: door.lifeTagIds,
    lifeArea: member.lifeArea,
    order: member.order,
    ...(project.start ? { start: dateOut(project.start, null) } : {}),
    ...(project.due ? { due: dateOut(project.due, null) } : {}),
    // New to them the day they joined, which is what "Newest" sorts by.
    createdAt: member.joinedAt.slice(0, 10),
    updatedAt: dateOut(project.updatedAt, null),
    ticketUrl: null,
    // Their own arrangement of the page, never the owner's.
    ...(member.layout ? { layout: member.layout } : {}),
    ...categoriesOut(door),
    sharing: sharingFor(
      member.userId,
      { ownerId: member.ownerId, shareNotes: Boolean(project.shareNotes) },
      door.people,
      door.who,
    ),
  };
}

/** The categories with a tag in them that crosses. One over the owner's own labels alone would tell of those. */
function categoriesOut(door: Door): Pick<Project, "categories"> {
  const crosses = new Set(extraTags(door).map((t) => t.id));
  const categories = (door.project.categories ?? [])
    .map(({ id, name, color, x, y, tagIds }) => ({
      ...{ id, name, x, y, color: colorOut(color) },
      tagIds: tagIds.filter((tag) => crosses.has(tag)),
    }))
    .filter(({ tagIds }) => tagIds.length);
  return categories.length ? { categories } : {};
}

/** Everybody in a project, as one of them sees it. Only the owner sees addresses and unused links. */
export function sharingFor(
  viewerId: string,
  project: { ownerId: string; shareNotes: boolean },
  people: ProjectMember[],
  who: Who,
  invites: ProjectInvite[] = [],
): ProjectSharing {
  const isOwner = viewerId === project.ownerId;
  const mine = people.find((m) => m.userId === viewerId);
  const nameOf = (id: string) => nameIn(who, id);
  const emailOf = (id: string) =>
    isOwner ? (who.get(id)?.email ?? null) : null;
  return {
    role: isOwner ? "owner" : (mine?.role ?? "viewer"),
    owner: isOwner ? null : nameOf(project.ownerId),
    people: [
      {
        id: "owner",
        name: nameOf(project.ownerId),
        email: emailOf(project.ownerId),
        role: "owner",
        you: isOwner,
      },
      ...people.map((m) => ({
        id: m.id,
        name: nameOf(m.userId),
        email: emailOf(m.userId),
        role: m.role,
        you: m.userId === viewerId,
      })),
    ],
    invites: isOwner
      ? invites.map((i) => ({
          id: i.id,
          role: i.role,
          expiresAt: i.expiresAt,
        }))
      : [],
    notesShared: isOwner ? project.shareNotes : (mine?.shareNotes ?? false),
  };
}

/** One of the owner's tags, for somebody who joined: it files tasks here and is not theirs to change. */
export function tagForMember(
  tag: Tag,
  door: Door,
  name: string,
  order: number,
): Tag {
  return {
    id: tag.id,
    userId: door.member.userId,
    name,
    color: colorOut(tag.color),
    isDefault: false,
    projectId: door.project.id,
    isProjectPrimary: false,
    order,
    createdAt: dateOut(tag.createdAt, NO_DAY),
    shared: true,
    ...(door.member.role === "viewer" ? { viewOnly: true } : {}),
  };
}

/** What a member may do with one of the project's tasks, and whose it is. */
function taskSharing(task: Task, door: Door): TaskSharing {
  const editor = door.member.role === "editor";
  const mine = task.addedBy === door.member.userId;
  // Named while they are in the project. After that the task is the owner's like any other.
  const by = door.people.find((m) => m.userId === task.addedBy);
  return {
    owner: nameIn(door.who, door.member.ownerId),
    by: by ? nameIn(door.who, by.userId) : null,
    mine,
    edit: editor,
    tick: editor && !task.ticketUrl,
    remove: editor && mine && !task.ticketUrl,
  };
}

/** A task of the project as somebody who joined it has it. The clock, the ticket, the goal and the owner's own labels stay behind. */
export function taskForMember(task: Task, door: Door): Task {
  const { member } = door;
  const extras = new Set(extraTags(door).map((t) => t.id));
  return {
    id: task.id,
    userId: member.userId,
    title: task.title,
    description: task.description,
    subtasks: task.subtasks,
    tagIds: [
      member.tagId,
      ...task.tagIds.filter((id) => extras.has(id)),
      ...door.lifeTagIds,
    ],
    priority: task.priority,
    status: task.status,
    due: dateOut(task.due, null),
    // The timeline is the same for everybody in the project.
    ...(task.start ? { start: dateOut(task.start, null) } : {}),
    ...(task.end ? { end: dateOut(task.end, null) } : {}),
    ...(task.days ? { days: task.days } : {}),
    ...(task.after?.length ? { after: task.after } : {}),
    projectId: task.projectId,
    goalId: null,
    lifeArea: member.lifeArea,
    order: task.order,
    createdAt: dateOut(task.createdAt, NO_DAY),
    completedAt: dateOut(task.completedAt, null),
    timeSpentSec: 0,
    timerStartedAt: null,
    updatedAt: dateOut(task.updatedAt, null),
    ticketUrl: null,
    ...sourceOf(task),
    shared: taskSharing(task, door),
  };
}

/** One of somebody's own tasks in a project they share: who added it, when that was one of the others. */
export function taskForOwner(
  task: Task,
  people: ProjectMember[],
  who: Who,
): Task {
  if (!task.addedBy) return task;
  const by = people.find(
    (m) => m.projectId === task.projectId && m.userId === task.addedBy,
  );
  // The row's id goes out in place of the account's, and comes back the same way on an undo.
  const seen: Task = { ...task, addedBy: by?.id ?? null };
  if (by) {
    seen.shared = {
      owner: null,
      by: nameIn(who, by.userId),
      mine: false,
      edit: true,
      tick: true,
      remove: true,
    };
  }
  return seen;
}

/** A note somebody shares in a project, as another person in it reads it: under the reader's own tag, and not theirs to change. */
export function noteForReader(
  note: Note,
  reader: {
    userId: string;
    /** The reader's tag for the project; null for a project without one. */
    tagId: string | null;
    lifeTagIds: string[];
    lifeArea: Note["lifeArea"];
  },
  from: { by: string; project: string },
): Note {
  return {
    id: note.id,
    userId: reader.userId,
    title: note.title,
    body: note.body,
    tagIds: [...(reader.tagId ? [reader.tagId] : []), ...reader.lifeTagIds],
    pinned: false,
    lifeArea: reader.lifeArea,
    createdAt: dateOut(note.createdAt, NO_DAY),
    updatedAt: dateOut(note.updatedAt, NO_DAY),
    ...sourceOf(note),
    shared: from,
  };
}

// ---------------------------------------------------------------------------
// Coming in

/** Everything a guest can write on a task, and the shape it has to have. */
const guestFields = z.object({
  title: z.string().trim().min(1).max(1000),
  description: noteBody,
  subtasks: z
    .array(
      subtaskSchema.extend({
        id: z.string().min(1).max(64),
        title: z.string().max(1000),
      }),
    )
    .max(MAX_SUBTASKS),
  priority: z.enum(["low", "med", "high"]),
  status: z.enum(["todo", "doing", "done"]),
  completedAt: stamp.nullable(),
  due: isoDateTime.refine(exists).nullable(),
  start: isoDateTime.refine(exists).nullable().optional(),
  end: isoDateTime.refine(exists).nullable().optional(),
  days: z.number().int().min(1).max(DAYS_MAX).optional(),
  after: z.array(entityId).max(AFTER_MAX).optional(),
  order: z.number().finite(),
  // A night run reads what is in the project too, and says when it did.
  checkedAt: stamp.nullable().optional(),
});
const guestPatch = guestFields.partial();

/** A checklist a guest wrote, checked for shape. Null when it does not have it. */
export function checkedSubtasks(list: unknown): Subtask[] | null {
  const parsed = guestFields.shape.subtasks.safeParse(list);
  return parsed.success ? parsed.data : null;
}

/** Words somebody else wrote: what makes a task's text a stranger's to an assistant. */
const WORDS = ["title", "description", "subtasks"] as const;

/** Tag ids as the owner stores them: the owner's labels stay, the project's own tag is on, and only the project's tags a guest named go with it. */
function ownerTagIds(
  asked: string[],
  current: string[],
  tags: Tag[],
): string[] {
  const project = new Set(tags.map((t) => t.id));
  const wanted = tags
    .filter((t) => t.isProjectPrimary || asked.includes(t.id))
    .map((t) => t.id);
  const kept = current.filter((id) => !project.has(id) || wanted.includes(id));
  const next = [...kept, ...wanted.filter((id) => !kept.includes(id))];
  // The first of the project's tags is the box a task stands in, so they go in the order the guest put them.
  const extras = new Set(
    tags.filter((t) => !t.isProjectPrimary).map((t) => t.id),
  );
  const inOrder = [...new Set(asked)].filter((id) => extras.has(id));
  return next.map((id) => (extras.has(id) ? inOrder.shift()! : id));
}

/**
 * A member's edit as it reaches the owner's row. Null when it can't be made:
 * they only look, the status follows a ticket, or a value has the wrong shape.
 * An edit that touches nothing they may touch comes back empty.
 */
export function patchFromMember(
  patch: Partial<TaskDoc>,
  current: Task,
  door: Door,
): Partial<TaskDoc> | null {
  if (door.member.role !== "editor") return null;
  const parsed = guestPatch.safeParse(patch);
  if (!parsed.success) return null;
  const next: Partial<TaskDoc> = { ...parsed.data };
  if (
    next.status !== undefined &&
    next.status !== current.status &&
    current.ticketUrl
  ) {
    return null;
  }
  if (patch.tagIds) {
    const tagIds = ownerTagIds(patch.tagIds, current.tagIds, door.tags);
    if (
      tagIds.length !== current.tagIds.length ||
      tagIds.some((id, i) => id !== current.tagIds[i])
    ) {
      next.tagIds = tagIds;
    }
  }
  if (WORDS.some((field) => next[field] !== undefined)) next.guestText = true;
  return next;
}

/** A task as storage takes it, before the account it goes to is known. The write stamps it. */
export type StorableTask = Omit<TaskDoc, "_id" | "userId" | "updatedAt">;

/**
 * A task somebody puts in a project they joined, as its owner will keep it: a
 * new one, or one of their own moving in. Null when they only look, when it
 * follows a ticket, or when a value has the wrong shape.
 */
export function taskFromMember(
  task: Partial<TaskDoc>,
  door: Door,
  ownerTags: Tag[],
): StorableTask | null {
  const { member, project } = door;
  if (member.role !== "editor" || task.ticketUrl) return null;
  const parsed = guestFields.safeParse({
    ...task,
    description: task.description ?? "",
    subtasks: task.subtasks ?? [],
    completedAt: task.completedAt ?? null,
  });
  const createdAt = stamp.safeParse(task.createdAt);
  if (!parsed.success || !createdAt.success) return null;
  const spent = taskElapsedSec({
    timeSpentSec: task.timeSpentSec ?? 0,
    timerStartedAt: task.timerStartedAt ?? null,
  });
  return {
    ...parsed.data,
    ...sourceOf(task),
    createdAt: createdAt.data,
    tagIds: withProjectLifeTags(
      ownerTagIds(task.tagIds ?? [], [], door.tags),
      project.lifeArea,
      ownerTags,
    ),
    lifeArea: project.lifeArea,
    projectId: project.id,
    goalId: null,
    // Time already on it goes with it, so taking it back out loses nothing. The clock stops here.
    timeSpentSec: Number.isFinite(spent) ? Math.max(0, spent) : 0,
    timerStartedAt: null,
    ticketUrl: null,
    addedBy: member.userId,
    guestText: true,
  };
}

/**
 * A task a member added, taken back into their own account. Null when it is not
 * theirs to take: somebody else added it, or it follows the owner's ticket.
 */
export function taskBackToMember(
  current: Task,
  patch: Partial<TaskDoc>,
  door: Door,
): StorableTask | null {
  const { member } = door;
  if (
    member.role !== "editor" ||
    current.projectId !== member.projectId ||
    current.addedBy !== member.userId ||
    current.ticketUrl
  ) {
    return null;
  }
  const parsed = guestPatch.safeParse(patch);
  if (!parsed.success) return null;
  const left = new Set([member.tagId, ...door.tags.map((t) => t.id)]);
  return {
    title: current.title,
    description: current.description,
    subtasks: current.subtasks,
    priority: current.priority,
    status: current.status,
    due: current.due,
    ...(current.start ? { start: current.start } : {}),
    ...(current.end ? { end: current.end } : {}),
    ...(current.days ? { days: current.days } : {}),
    completedAt: current.completedAt,
    order: current.order,
    createdAt: current.createdAt,
    ...sourceOf(current),
    ...parsed.data,
    tagIds: (patch.tagIds ?? door.lifeTagIds).filter((id) => !left.has(id)),
    lifeArea: patch.lifeArea ?? member.lifeArea,
    projectId: patch.projectId ?? null,
    goalId: null,
    timeSpentSec: Math.max(0, taskElapsedSec(current)),
    timerStartedAt: null,
    ticketUrl: null,
    addedBy: null,
    // The others could write in it while it was there.
    guestText: true,
  };
}
