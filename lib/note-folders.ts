// How the notes list groups itself: by tag, or by the folders the user made.
//
// A folder is a name given to one or more tags, stored on the tag. A tag holds
// one folder at most, so that single field is the whole "two folders never
// fight over a note" rule, the same way `tag.projectId` is for projects.
// Pure, so the rules are tested without a database.

import { isLifeTag } from "@/lib/life-area-sync";

export type FolderTag = {
  id: string;
  name: string;
  color: string;
  folder?: string | null;
};

type NoteLike = {
  tagIds: string[];
  /** The tag pinned to decide where the note sits. */
  groupTagId?: string | null;
};

export const FOLDER_NAME_MAX = 40;

/** A folder's name as kept: no invisible characters, trimmed, inner spaces collapsed. Null when nothing is left or it is too long. */
export function folderName(raw: string): string | null {
  const name = raw.replace(INVISIBLE, "").trim().replace(/\s+/g, " ");
  if (!name || name.length > FOLDER_NAME_MAX) return null;
  return name;
}

/** "Games" and "games" are one folder. */
export function folderKey(name: string): string {
  return name.replace(INVISIBLE, "").trim().replace(/\s+/g, " ").toLowerCase();
}

/** Zero-width spaces and joiners: a name made of them would be a folder with no visible name. */
const INVISIBLE = /[\u200B-\u200D\u2060\uFEFF]/g;

/** Personal and work ride on nearly everything, so they never make a group or join a folder. */
function ownTag(tag: FolderTag): boolean {
  return !isLifeTag(tag.name);
}

/** The note's tags in the order they get a say: the pinned one, then as they were put on. */
function byPin({ tagIds, groupTagId }: NoteLike): string[] {
  return groupTagId && tagIds.includes(groupTagId)
    ? [groupTagId, ...tagIds]
    : tagIds;
}

/** The tag a note sits under when grouped by tag: the pinned one, or its first that is not personal or work. */
export function noteGroupTag<T extends FolderTag>(
  note: NoteLike,
  byId: Map<string, T>,
): T | null {
  for (const id of byPin(note)) {
    const tag = byId.get(id);
    if (tag && ownTag(tag)) return tag;
  }
  return null;
}

export type TagGroup<N, T> = { key: string; tag: T | null; notes: N[] };

/** Notes under their pinned or first own tag, groups by the tag's name, "No tag" last. Notes keep the order they came in. */
export function noteTagGroups<N extends NoteLike, T extends FolderTag>(
  notes: N[],
  tags: T[],
): TagGroup<N, T>[] {
  const byId = new Map(tags.map((t) => [t.id, t]));
  const groups = new Map<string, TagGroup<N, T>>();
  const loose: N[] = [];
  for (const note of notes) {
    const tag = noteGroupTag(note, byId);
    if (!tag) {
      loose.push(note);
      continue;
    }
    const key = `tag:${tag.id}`;
    const group = groups.get(key);
    if (group) group.notes.push(note);
    else groups.set(key, { key, tag, notes: [note] });
  }
  const sorted = [...groups.values()].sort((a, b) =>
    a.tag!.name.localeCompare(b.tag!.name),
  );
  return loose.length
    ? [...sorted, { key: "none", tag: null, notes: loose }]
    : sorted;
}

export type Folder<T> = { key: string; name: string; tags: T[] };

/** The folders the tags make, by name, each holding its tags in their own order. The first tag's spelling names it. */
export function foldersOf<T extends FolderTag>(tags: T[]): Folder<T>[] {
  const folders = new Map<string, Folder<T>>();
  for (const tag of tags) {
    if (!tag.folder || !ownTag(tag)) continue;
    const key = folderKey(tag.folder);
    if (!key) continue;
    const folder = folders.get(key);
    if (folder) folder.tags.push(tag);
    else folders.set(key, { key, name: tag.folder.trim(), tags: [tag] });
  }
  return [...folders.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export type FolderGroup<N, T> = {
  key: string;
  folder: Folder<T> | null;
  notes: N[];
};

/**
 * Notes under the folder of their pinned tag, or of their first tag that has
 * one when the pinned one has none, "Not in a folder" last. Every folder
 * shows, empty or not, so one just made is there to see.
 */
export function noteFolderGroups<N extends NoteLike, T extends FolderTag>(
  notes: N[],
  tags: T[],
): FolderGroup<N, T>[] {
  const folders = foldersOf(tags);
  const folderOfTag = new Map<string, Folder<T>>();
  for (const folder of folders) {
    for (const tag of folder.tags) folderOfTag.set(tag.id, folder);
  }
  const groups = new Map<string, FolderGroup<N, T>>(
    folders.map((folder) => [
      `folder:${folder.key}`,
      { key: `folder:${folder.key}`, folder, notes: [] },
    ]),
  );
  const loose: N[] = [];
  for (const note of notes) {
    const folder = byPin(note)
      .map((id) => folderOfTag.get(id))
      .find((f): f is Folder<T> => Boolean(f));
    if (folder) groups.get(`folder:${folder.key}`)!.notes.push(note);
    else loose.push(note);
  }
  return loose.length
    ? [...groups.values(), { key: "loose", folder: null, notes: loose }]
    : [...groups.values()];
}

/**
 * The writes that put tags in a folder. Tags joining leave whatever folder
 * they were in; with `exact`, tags of this folder that are not listed leave it.
 * Personal and work are skipped, and a name already in use keeps the spelling
 * it has.
 */
export function folderPatches(
  tags: FolderTag[],
  name: string,
  tagIds: string[],
  opts: { exact?: boolean } = {},
): { id: string; folder: string | null }[] {
  const key = folderKey(name);
  const existing = foldersOf(tags).find((f) => f.key === key);
  const spelling = existing?.name ?? name;
  const wanted = new Set(tagIds);
  const patches: { id: string; folder: string | null }[] = [];
  for (const tag of tags) {
    if (!ownTag(tag)) continue;
    const inThis = Boolean(tag.folder) && folderKey(tag.folder!) === key;
    if (wanted.has(tag.id)) {
      if (!inThis || tag.folder !== spelling) {
        patches.push({ id: tag.id, folder: spelling });
      }
    } else if (opts.exact && inThis) {
      patches.push({ id: tag.id, folder: null });
    }
  }
  return patches;
}
