"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/types";
import { requireUserId } from "@/lib/auth/session";
import { listTags, updateTag } from "@/lib/db/tags";
import { entityId } from "@/lib/validation";
import {
  FOLDER_NAME_MAX,
  folderKey,
  folderName,
  folderPatches,
  foldersOf,
} from "@/lib/note-folders";

// The notes folders. A folder lives on its tags (`tag.folder`), so every write
// here is a handful of tag writes; see lib/note-folders.ts for the rules.

const rawName = z.string().max(200);
const tagIds = z.array(entityId).max(100);

const TOO_LONG = `A folder's name can be ${FOLDER_NAME_MAX} characters at most.`;

async function write(
  userId: string,
  patches: { id: string; folder: string | null }[],
): Promise<void> {
  await Promise.all(
    patches.map((p) => updateTag(userId, p.id, { folder: p.folder })),
  );
}

/** Makes a folder, or adds tags to one that exists. Tags already in another folder move here. `fresh` (the New folder form) refuses a name already taken. */
export async function putTagsInFolderAction(input: {
  name: string;
  tagIds: string[];
  fresh?: boolean;
}): Promise<ActionResult<{ name: string }>> {
  const parsed = z
    .object({ name: rawName, tagIds, fresh: z.boolean().optional() })
    .safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid input" };
  const name = folderName(parsed.data.name);
  if (!name) {
    return {
      ok: false,
      error: parsed.data.name.trim() ? TOO_LONG : "Give the folder a name",
    };
  }
  const userId = await requireUserId();
  const tags = await listTags(userId);
  const existing = foldersOf(tags).find((f) => f.key === folderKey(name));
  if (existing && parsed.data.fresh) {
    return { ok: false, error: `There is already a folder called ${existing.name}` };
  }
  const patches = folderPatches(tags, name, parsed.data.tagIds);
  if (!patches.length && !existing) {
    return { ok: false, error: "Pick a tag for the folder, personal and work can't go in one" };
  }
  await write(userId, patches);
  revalidatePath("/", "layout");
  return { ok: true, data: { name: existing?.name ?? name } };
}

/** The folder holds exactly these tags. None left takes the folder away. */
export async function setFolderTagsAction(input: {
  name: string;
  tagIds: string[];
}): Promise<ActionResult> {
  const parsed = z.object({ name: rawName, tagIds }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid input" };
  const userId = await requireUserId();
  const tags = await listTags(userId);
  const folder = foldersOf(tags).find(
    (f) => f.key === folderKey(parsed.data.name),
  );
  if (!folder) return { ok: false, error: "That folder is gone" };
  await write(
    userId,
    folderPatches(tags, folder.name, parsed.data.tagIds, { exact: true }),
  );
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Renames a folder. Onto another folder's name is refused, so two never merge by accident. */
export async function renameFolderAction(input: {
  from: string;
  to: string;
}): Promise<ActionResult<{ name: string }>> {
  const parsed = z.object({ from: rawName, to: rawName }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid input" };
  const to = folderName(parsed.data.to);
  if (!to) {
    return {
      ok: false,
      error: parsed.data.to.trim() ? TOO_LONG : "Give the folder a name",
    };
  }
  const userId = await requireUserId();
  const tags = await listTags(userId);
  const folders = foldersOf(tags);
  const folder = folders.find((f) => f.key === folderKey(parsed.data.from));
  if (!folder) return { ok: false, error: "That folder is gone" };
  const clash = folders.find(
    (f) => f.key === folderKey(to) && f.key !== folder.key,
  );
  if (clash) {
    return { ok: false, error: `There is already a folder called ${clash.name}` };
  }
  if (to !== folder.name) {
    await write(
      userId,
      folder.tags.map((t) => ({ id: t.id, folder: to })),
    );
    revalidatePath("/", "layout");
  }
  return { ok: true, data: { name: to } };
}

/** Takes a folder away. Its tags stay, and so do the notes. */
export async function removeFolderAction(
  name: string,
): Promise<ActionResult> {
  const parsed = rawName.safeParse(name);
  if (!parsed.success) return { ok: false, error: "Invalid input" };
  const userId = await requireUserId();
  const tags = await listTags(userId);
  const folder = foldersOf(tags).find((f) => f.key === folderKey(parsed.data));
  if (!folder) return { ok: true };
  await write(
    userId,
    folder.tags.map((t) => ({ id: t.id, folder: null })),
  );
  revalidatePath("/", "layout");
  return { ok: true };
}
