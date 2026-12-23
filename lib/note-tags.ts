import type { Note, Tag } from "@/lib/schemas";
import { isLifeTag } from "@/lib/life-area-sync";

/**
 * The tags offered under a note: the ones its owner's notes wear most, most
 * used first. A tag no note wears is not offered, and neither is a joined
 * project's (its owner's) or Personal and Work, which always show.
 */
export function mostUsedTags(
  notes: Pick<Note, "tagIds" | "hidden" | "shared">[],
  tags: Tag[],
  max = 5,
): Tag[] {
  const uses = new Map<string, number>();
  for (const note of notes) {
    // Hidden notes stay out of everything but their own list, and somebody else's say nothing about yours.
    if (note.hidden || note.shared?.by) continue;
    for (const id of note.tagIds) uses.set(id, (uses.get(id) ?? 0) + 1);
  }
  const used = (tag: Tag) => uses.get(tag.id) ?? 0;
  return tags
    .filter((t) => used(t) > 0 && !t.shared && !isLifeTag(t.name))
    .sort((a, b) => used(b) - used(a))
    .slice(0, max);
}
