// Pure rules for the tag <-> project link. No server-only import, so the
// invariants can be unit-tested without a database.

import { isLifeTag } from "@/lib/life-area-sync";

/** The shape both backends and the UI share for this. */
export type ProjectTagLike = {
  id: string;
  name: string;
  projectId?: string | null;
  isProjectPrimary?: boolean;
};

/** A tag that files whatever carries it under a project. */
export function isProjectTag(tag: ProjectTagLike): boolean {
  return Boolean(tag.projectId);
}

/**
 * The flagship tag for a project: its name, lowercased, spaces as dashes.
 * "Game Dev Ops" -> "game-dev-ops".
 *
 * Readable beats short here — the tag is how you'll refer to the project for
 * the rest of its life, and autocomplete means you only type a few characters
 * of it anyway.
 */
export function projectTagSlug(title: string): string {
  const slug = title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .split(/[\s-]+/)
    .filter(Boolean)
    .join("-");
  // A title of pure punctuation would otherwise produce an unusable empty tag.
  return slug.slice(0, 40) || "project";
}

/**
 * Pick a name not already taken, by appending a number. Compared
 * case-insensitively because tag names are matched that way everywhere.
 */
export function uniqueTagName(base: string, taken: string[]): string {
  const used = new Set(taken.map((n) => n.trim().toLowerCase()));
  if (!used.has(base.toLowerCase())) return base;
  for (let i = 2; i < 1000; i++) {
    const candidate = `${base}${i}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  return `${base}-${Date.now()}`;
}

/** The side of life a project is named after: "Personal" is personal, "Work" is work, any other name null. */
export function lifeSideOfProject(title: string): "personal" | "work" | null {
  const slug = projectTagSlug(title);
  return isLifeTag(slug) ? (slug as "personal" | "work") : null;
}

/** The Personal or Work project a capture files into: only #personal or #work typed, one of them, never the view's own life tag. */
export function lifeProjectFromTyped<P extends { id: string; title: string }>(
  typedTagIds: string[],
  tags: ProjectTagLike[],
  projects: P[],
): P | null {
  const byId = new Map(tags.map((t) => [t.id, t]));
  const sides = new Set<string>();
  for (const id of typedTagIds) {
    const name = byId.get(id)?.name.trim().toLowerCase();
    if (name && isLifeTag(name)) sides.add(name);
  }
  if (sides.size !== 1) return null;
  const [side] = sides;
  return projects.find((p) => lifeSideOfProject(p.title) === side) ?? null;
}

/**
 * Which project a set of tags files something under.
 *
 * A task belongs to exactly one project, so carrying two project tags is not a
 * state worth representing — the newest one wins, which is what "I just typed
 * #ai" should mean. Returns null when no project tag is present, leaving the
 * caller to decide whether that clears the link.
 */
export function projectIdFromTags(
  tagIds: string[],
  tags: ProjectTagLike[],
): string | null {
  const byId = new Map(tags.map((t) => [t.id, t]));
  let found: string | null = null;
  for (const id of tagIds) {
    const projectId = byId.get(id)?.projectId;
    if (projectId) found = projectId;
  }
  return found;
}

/**
 * Which project a task belongs to once its tags change. With no project tag
 * left, only taking one off unfiles it: a task filed without one (an old
 * capture, a demo task) stays where it is when an unrelated tag moves.
 */
export function projectAfterRetag(
  tagIds: string[],
  task: { tagIds: string[]; projectId: string | null },
  tags: ProjectTagLike[],
): string | null {
  const tagged = projectIdFromTags(tagIds, tags);
  if (tagged) return tagged;
  const byId = new Map(tags.map((t) => [t.id, t]));
  const tookOneOff = task.tagIds.some(
    (id) => !tagIds.includes(id) && byId.get(id)?.projectId,
  );
  return tookOneOff ? null : task.projectId;
}

/**
 * Drop every project tag except the one being kept, so a task never carries
 * two. Ordinary tags are untouched — those are shareable.
 */
export function withSingleProjectTag(
  tagIds: string[],
  keepProjectId: string | null,
  tags: ProjectTagLike[],
): string[] {
  const byId = new Map(tags.map((t) => [t.id, t]));
  return tagIds.filter((id) => {
    const tag = byId.get(id);
    if (!tag?.projectId) return true;
    return tag.projectId === keepProjectId;
  });
}

/** Tags a task gets on moving into a project: all of a hand-made one's (its names), only the own tag of a Jira one (the rest are epics). */
export function withProjectTags(
  tagIds: string[],
  project: { id: string; ticketUrl?: string | null } | null,
  tags: ProjectTagLike[],
): string[] {
  if (!project) return tagIds;
  const own = tagsForProject(tags, project.id);
  const adds = project.ticketUrl ? own.slice(0, 1) : own;
  const missing = adds.map((t) => t.id).filter((id) => !tagIds.includes(id));
  return missing.length ? [...tagIds, ...missing] : tagIds;
}

/** The list with these on and those off; the order of what stays is kept. */
export function withTagChange(
  tagIds: string[],
  add: string[],
  remove: string[],
): string[] {
  const kept = tagIds.filter((id) => !remove.includes(id));
  return [...kept, ...add.filter((id) => !kept.includes(id))];
}

/** Every tag currently attached to a project, flagship first. */
export function tagsForProject<T extends ProjectTagLike>(
  tags: T[],
  projectId: string,
): T[] {
  return tags
    .filter((t) => t.projectId === projectId)
    .sort((a, b) => Number(b.isProjectPrimary) - Number(a.isProjectPrimary));
}

/** Labels this project's tasks already carry, most used first; project tags (picking one files the task) and life tags left out. */
export function tagsUsedInProject<T extends ProjectTagLike>(
  tags: T[],
  tasks: { projectId: string | null; tagIds: string[] }[],
  projectId: string,
  limit = 5,
): T[] {
  const uses = new Map<string, number>();
  for (const task of tasks) {
    if (task.projectId !== projectId) continue;
    for (const id of task.tagIds) uses.set(id, (uses.get(id) ?? 0) + 1);
  }
  return tags
    .filter((t) => uses.has(t.id) && !isProjectTag(t) && !isLifeTag(t.name))
    .sort(
      (a, b) =>
        uses.get(b.id)! - uses.get(a.id)! || a.name.localeCompare(b.name),
    )
    .slice(0, limit);
}

/**
 * Split a capture's tags into one bucket per project.
 *
 * Tags from two projects mean two pieces of work owned by two projects, so the
 * capture becomes one task each rather than picking a winner. Every bucket
 * keeps the tags that belong to no project — life tags and ordinary labels
 * aren't about projects, so they ride along on all of them.
 *
 * No project tags at all gives a single bucket with a null project: untagged
 * means unfiled.
 */
export function splitTagsByProject(
  tagIds: string[],
  tags: ProjectTagLike[],
): { projectId: string | null; tagIds: string[] }[] {
  const byId = new Map(tags.map((t) => [t.id, t]));
  const shared: string[] = [];
  // Insertion-ordered, so the first project you typed is the first task made.
  const byProject = new Map<string, string[]>();

  for (const id of tagIds) {
    const projectId = byId.get(id)?.projectId;
    if (!projectId) {
      shared.push(id);
      continue;
    }
    const bucket = byProject.get(projectId);
    if (bucket) bucket.push(id);
    else byProject.set(projectId, [id]);
  }

  if (!byProject.size) return [{ projectId: null, tagIds: shared }];
  return [...byProject.entries()].map(([projectId, own]) => ({
    projectId,
    tagIds: [...shared, ...own],
  }));
}
