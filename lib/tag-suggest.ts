// Pure rules for the type-in tag box. No server-only import, so they can be
// unit-tested without a database.

import { isLifeTag } from "@/lib/life-area-sync";
import { isReservedTagName } from "@/lib/omni-reserved";

/** What was typed, as a tag name: trimmed, lowercased, without the "#" the capture bar uses. */
export function tagQuery(query: string): string {
  return query.trim().replace(/^#+/, "").trim().toLowerCase();
}

export type SuggestableTag = {
  id: string;
  name: string;
  projectId?: string | null;
};

/** Tags whose name holds what was typed, names that start with it first; everything when nothing is typed. */
export function filterTagsByName<T extends { name: string }>(
  tags: T[],
  query: string,
): T[] {
  const q = tagQuery(query);
  if (!q) return tags;
  const name = (t: T) => t.name.toLowerCase();
  return [
    ...tags.filter((t) => name(t).startsWith(q)),
    ...tags.filter((t) => !name(t).startsWith(q) && name(t).includes(q)),
  ];
}

/** Tags to offer, minus what it wears and the life tags: typed, starts-with before contains; nothing typed, own project's tags, then labels, then other projects'. */
export function suggestTags<T extends SuggestableTag>(
  tags: T[],
  selectedIds: string[],
  query: string,
  projectId: string | null = null,
): T[] {
  const on = new Set(selectedIds);
  const q = tagQuery(query);
  const open = tags.filter((t) => !on.has(t.id) && !isLifeTag(t.name));

  if (q) return filterTagsByName(open, q);

  const rank = (t: T) =>
    projectId && t.projectId === projectId ? 0 : t.projectId ? 2 : 1;
  // Array.prototype.sort is stable, so the user's own tag order holds inside each group.
  return [...open].sort((a, b) => rank(a) - rank(b));
}

/** Whether Enter can make a new tag from what was typed: something typed, not a word the capture bar reads, and no tag has that name yet. */
export function canCreateTag(
  tags: { name: string }[],
  query: string,
): boolean {
  const q = tagQuery(query);
  if (!q || q.length > 40 || isReservedTagName(q)) return false;
  return !tags.some((t) => t.name.trim().toLowerCase() === q);
}
