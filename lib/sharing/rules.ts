// Pure rules for a project with other people in it: who may do what, and the
// line that says why not. The screens and the actions both read these, so a
// button and the server behind it can never disagree. No server-only import.

import { isLifeTag } from "@/lib/life-area-sync";
import { isReservedTagName } from "@/lib/omni-reserved";
import { projectTagSlug, uniqueTagName } from "@/lib/project-tags";
import type { NoteSharing, ProjectSharing, TaskSharing } from "@/lib/schemas";

/** How long an unused link works. */
export const INVITE_DAYS = 7;
/** People in one project besides its owner. */
export const MAX_PEOPLE = 20;
/** Unused links one project can have at a time. */
export const MAX_OPEN_LINKS = 10;
/** Projects of other people one account can be in. */
export const MAX_JOINED = 50;

export const VIEW_ONLY = "You can view this project, not change it.";
/** Said when a task went between the page and the click: deleted, moved out, or the project was closed to this person. */
export const GONE = "This task is no longer in a project you can open.";

type SharedTask = { shared?: TaskSharing };
type SharedProject = { title: string; sharing?: ProjectSharing };

/** Whose task it is, for a line about it: the owner's name, or "its owner" when the name is gone. */
const ownerOf = (shared: TaskSharing) => shared.owner ?? "its owner";

/**
 * What somebody wants to do to a task.
 * - edit: its words, date, priority, checklist, its place in a column
 * - tick: its status
 * - remove: delete it
 * - moveOut: take it to another project, or to none
 */
export type TaskWant = "edit" | "tick" | "remove" | "moveOut";

/** Why this person can't do that to this task, as the screen says it. Null when they can. */
export function taskRefusal(task: SharedTask, want: TaskWant): string | null {
  const { shared } = task;
  if (!shared) return null;
  if (!shared.edit) return VIEW_ONLY;
  if (want === "tick" && !shared.tick) {
    return `This task follows a ticket of ${ownerOf(shared)}, so only they can move it.`;
  }
  if (want === "remove" && !shared.remove) {
    return `Only ${ownerOf(shared)} can delete a task you did not add.`;
  }
  if (want === "moveOut" && !shared.remove) {
    return `Only ${ownerOf(shared)} can take out a task you did not add.`;
  }
  return null;
}

/** Why this task can't go to that project (null: to none), as the screen says it. Null when it can. */
export function moveRefusal(
  task: SharedTask & { projectId: string | null; ticketUrl?: string | null },
  target: (SharedProject & { id: string }) | null,
): string | null {
  if ((target?.id ?? null) === task.projectId) return null;
  const out = taskRefusal(task, "moveOut");
  if (out) return out;
  if (!target?.sharing || target.sharing.role === "owner") return null;
  if (target.sharing.role === "viewer") {
    return `You can view ${target.title}, not add to it.`;
  }
  // The ticket is followed with the token of whoever holds the task.
  if (task.ticketUrl) {
    return "A task that follows a ticket stays in your own projects.";
  }
  return null;
}

/** Why nothing can be added to this project by this person. Null when it can. */
export function addRefusal(project: SharedProject | null): string | null {
  return project?.sharing?.role === "viewer"
    ? `You can view ${project.title}, not add to it.`
    : null;
}

/** Why this tag can't go on, or come off, a task in somebody else's project. Null when it can: only the project's tags are for everyone in it. */
export function tagRefusal(
  task: SharedTask,
  tag: { name: string; projectId?: string | null },
): string | null {
  if (!task.shared?.owner) return null;
  if (!task.shared.edit) return VIEW_ONLY;
  if (tag.projectId) return null;
  return isLifeTag(tag.name)
    ? "Where a shared task shows up is picked once, in its project."
    : "Your own tags stay off a shared task. The project's tags can go on it.";
}

type AnyTag = {
  id: string;
  projectId?: string | null;
  isProjectPrimary?: boolean;
  shared?: boolean;
  viewOnly?: boolean;
};

/** Tags for something of one's own, like a note. The other tags of a joined project are its owner's, so the one that files things there stands in for them. */
export function ownTagIds(tagIds: string[], tags: AnyTag[]): string[] {
  const own = tagIds.flatMap((id) => {
    const tag = tags.find((t) => t.id === id);
    if (!tag?.shared) return id;
    const link = tags.find(
      (t) => !t.shared && t.isProjectPrimary && t.projectId === tag.projectId,
    );
    return link?.id ?? [];
  });
  return [...new Set(own)];
}

/** How many of this person's notes sit under each project's own tag: what sharing their notes there shows. A hidden one is never shown. */
export function notesPerProject(
  notes: { tagIds: string[]; hidden?: boolean; shared?: NoteSharing }[],
  tags: AnyTag[],
): Record<string, number> {
  const counts: Record<string, number> = {};
  const mine = notes.filter((n) => !n.hidden && !n.shared?.by);
  for (const tag of tags) {
    if (tag.shared || !tag.isProjectPrimary || !tag.projectId) continue;
    const under = mine.filter((n) => n.tagIds.includes(tag.id)).length;
    if (under) counts[tag.projectId] = under;
  }
  return counts;
}

/** The projects where the others read a note wearing these tags: those this person shares their notes in, by the tag that files things there. */
export function readIn<P extends SharedProject & { id: string }>(
  tagIds: string[],
  tags: AnyTag[],
  projects: P[],
): P[] {
  const under = tags.filter(
    (t) => tagIds.includes(t.id) && t.isProjectPrimary && !t.shared,
  );
  return projects.filter(
    (p) =>
      p.sharing?.notesShared &&
      othersIn(p) &&
      under.some((t) => t.projectId === p.id),
  );
}

/** A project this person was let into to look at, not to change. */
export function isViewOnly(project: { sharing?: ProjectSharing }): boolean {
  return project.sharing?.role === "viewer";
}

/** The tags to offer while something is written: a joined project's other tags go on its tasks only, and nothing is offered that files a task where this person can only look. */
export function capturableTags<T extends AnyTag>(
  tags: T[],
  forTask: boolean,
): T[] {
  return tags.filter((t) => !(forTask ? t.viewOnly : t.shared));
}

/** Work this person can do something about. A task they can only look at stays on its board: it is not on their day, and no reminder rings for it. */
export function isOnMyPlate(task: SharedTask): boolean {
  return task.shared?.edit !== false;
}

const MAX_NAME = 60;

/** Somebody's name on another person's screen, on one line whatever they typed. An account made without one is stored as "there" (as in "Hi there"). */
export function personName(name: string | null | undefined): string {
  const clean = (name ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_NAME);
  return clean && clean !== "there" ? clean : "Someone";
}

/** Everybody in the project but the person looking: "Ana", "Ana and Leo", "Ana and 2 others". Null when it is only theirs. */
export function othersIn(project: SharedProject | null): string | null {
  const others = (project?.sharing?.people ?? []).filter((p) => !p.you);
  if (!others.length) return null;
  if (others.length === 1) return others[0].name;
  if (others.length === 2) return `${others[0].name} and ${others[1].name}`;
  return `${others[0].name} and ${others.length - 1} others`;
}

/** Who loses a project its owner deletes: "Ana and Leo lose it too." Null when nobody else is in it. */
export function lostBy(project: SharedProject | null): string | null {
  const others = othersIn(project);
  if (!others) return null;
  const several = (project?.sharing?.people.length ?? 0) > 2;
  return `${others} ${several ? "lose" : "loses"} it too.`;
}

/** What to say once tasks went where other people see them: "Ana and Leo can see it now. Your own tags came off it." Undefined when nobody else opens the project. */
export function movedInto(
  project: SharedProject | null,
  before: { tagIds: string[] }[],
  tags: { id: string; name: string; projectId?: string | null }[],
): string | undefined {
  const others = othersIn(project);
  if (!others || !before.length) return undefined;
  const it = before.length === 1 ? "it" : "them";
  const joined = project?.sharing?.role !== "owner";
  const labels = tags.filter((t) => !t.projectId && !isLifeTag(t.name));
  const lost =
    joined && before.some((b) => labels.some((t) => b.tagIds.includes(t.id)));
  return `${others} can see ${it} now.${lost ? ` Your own tags came off ${it}.` : ""}`;
}

/**
 * The name of the tag that files things into a project somebody joined.
 *
 * Always a new tag: taking over one they already use would hand every private
 * task wearing it to the project. A project called Work, or a word the capture
 * bar reads as something else ("high", "today"), gets its owner's name in front.
 */
export function linkTagName(
  title: string,
  owner: string,
  taken: string[],
): string {
  const slug = projectTagSlug(title);
  const base =
    isLifeTag(slug) || isReservedTagName(slug)
      ? projectTagSlug(`${owner} ${title}`)
      : slug;
  return uniqueTagName(base, [...taken, "personal", "work"]);
}

/** What the project's other tags are called for somebody who joined it: their own name, unless this person already has a tag by it. */
export function sharedTagNames(
  tags: { id: string; name: string; link: string }[],
  taken: string[],
): Map<string, string> {
  const used = [...taken];
  const names = new Map<string, string>();
  for (const tag of tags) {
    const clash = used.some((n) => n.toLowerCase() === tag.name.toLowerCase());
    const name = clash
      ? uniqueTagName(`${tag.link}-${tag.name}`, used)
      : tag.name;
    names.set(tag.id, name);
    used.push(name);
  }
  return names;
}
