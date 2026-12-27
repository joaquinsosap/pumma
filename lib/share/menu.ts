// The list the phone shows once something is saved: which tags, in which
// order, and what each row means when it comes back. Pure.

import { isLifeTag } from "@/lib/life-area-sync";
import type { Tag } from "@/lib/schemas";
import { IDEA_TAG, SHARED_TAG } from "@/lib/share/words";

/** Tags offered before "All my tags...". */
export const RECENT_TAGS = 6;

export const IDEA_ROW = "Idea (goes to Notes)";
// The shortcut asks for words on a row that starts with "Say why", and opens
// the long list on one with "my tags" in it. A shortcut already on somebody's
// phone does not change, so neither can these.
export const WHY_ROW = "Say why...";
export const ALL_ROW = "All my tags...";
export const LEAVE_ROW = "Leave it there";
export const MOVE_ROW = "Move it to one of my tags...";

type MenuTag = Pick<
  Tag,
  "id" | "name" | "projectId" | "isProjectPrimary" | "viewOnly"
>;

/** Tags somebody can pick for a share. Of a project's tags only its own is: one tap files the thing there. */
function pickable<T extends MenuTag>(tags: T[]): T[] {
  return tags.filter((t) => {
    const name = t.name.toLowerCase();
    if (t.viewOnly || isLifeTag(name)) return false;
    if (name === SHARED_TAG || name === IDEA_TAG) return false;
    return !t.projectId || t.isProjectPrimary;
  });
}

type Used = { tagIds: string[]; createdAt: string; order?: number };

/** The tags as the phone lists them: the one used last comes first, and the ones never used go last, by name. */
export function tagsByUse<T extends MenuTag>(tags: T[], items: Used[]): T[] {
  const lately = [...items].sort((a, b) =>
    a.createdAt === b.createdAt
      ? (a.order ?? 0) - (b.order ?? 0)
      : a.createdAt < b.createdAt
        ? 1
        : -1,
  );
  const place = new Map<string, number>();
  for (const [at, item] of lately.entries()) {
    for (const id of item.tagIds) if (!place.has(id)) place.set(id, at);
  }
  const at = (t: T) => place.get(t.id) ?? Infinity;
  return pickable(tags).sort((a, b) =>
    at(a) === at(b) ? a.name.localeCompare(b.name) : at(a) - at(b),
  );
}

export const rowOf = (tag: MenuTag): string =>
  tag.projectId ? `#${tag.name} (project)` : `#${tag.name}`;

/** The rows after a first save. */
export const firstRows = (tags: MenuTag[]): string[] => [
  ...tags.slice(0, RECENT_TAGS).map(rowOf),
  IDEA_ROW,
  WHY_ROW,
  ...(tags.length > RECENT_TAGS ? [ALL_ROW] : []),
];

/** The rows for something shared before. */
export const againRows = (tags: MenuTag[]): string[] => [
  LEAVE_ROW,
  WHY_ROW,
  ...(tags.length ? [MOVE_ROW] : []),
];

export type Pressed =
  | { is: "tag"; tagId: string }
  | { is: "idea" }
  | { is: "nothing" };

/** What a row means. One that is not a tag any more means nothing, and the thing stays as it was saved. */
export function pickOf(row: string, tags: MenuTag[]): Pressed {
  const said = row.trim();
  if (said === IDEA_ROW) return { is: "idea" };
  const tag = pickable(tags).find((t) => rowOf(t) === said);
  return tag ? { is: "tag", tagId: tag.id } : { is: "nothing" };
}
