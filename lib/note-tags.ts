import type { Note, Tag } from "@/lib/schemas";
import { isLifeTag } from "@/lib/life-area-sync";
import { isReservedTagName } from "@/lib/omni-reserved";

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

// A letter first, in any alphabet, so "#1", "# heading" and "a#b" are not tags.
const TAG_WORD = /(^|[^\p{L}\p{N}_#/&-])#(\p{L}[\p{L}\p{N}_-]*)/gu;

/**
 * The # words in a note, lower case, each once. While somebody writes, the
 * word at the caret is left out: "#ide" is on its way to "#idea". No caret
 * takes them all.
 */
export function tagWords(text: string, caret: number | null = null): string[] {
  const words = new Set<string>();
  for (const match of text.matchAll(TAG_WORD)) {
    const start = match.index + match[1].length;
    const end = match.index + match[0].length;
    if (caret !== null && caret > start && caret <= end) continue;
    const word = match[2].toLowerCase().replace(/-+$/, "");
    // What the capture bar keeps for itself is no tag's name.
    if (word.length <= 40 && !isReservedTagName(word)) words.add(word);
  }
  return [...words];
}

/**
 * What typing in a note asks for. `seen` are the # words it already had, each
 * offered once: a tag taken off by hand stays off while its word is still in
 * the text. A word that left the text is new again when it comes back.
 */
export function newTagWords(
  seen: string[],
  text: string,
  caret: number | null = null,
): { words: string[]; seen: string[] } {
  const words = tagWords(text, caret).filter((word) => !seen.includes(word));
  const still = new Set(tagWords(text));
  return { words, seen: [...seen.filter((word) => still.has(word)), ...words] };
}
