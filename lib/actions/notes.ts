"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/types";
import { requireUserId } from "@/lib/auth/session";
import { userToday } from "@/lib/timezone-server";
import {
  entityId,
  noteBody,
  refusal,
  tagName,
  title,
} from "@/lib/validation";
import { getNote } from "@/lib/db/notes";
import {
  deleteNote,
  insertNote,
  insertTask,
  listProjects,
  listTags as listTagsInReach,
  noteReadIn,
  updateNote,
} from "@/lib/sharing/access";
import { looseRefusal } from "@/lib/project-needed-server";
import { ownTagIds } from "@/lib/sharing/rules";
import { listTags, ensureLifeTags, ensureTags } from "@/lib/db/tags";
import {
  deriveLifeAreaFromTags,
  hasLifeTag,
  isLifeTag,
  withLifeTags,
  withProjectLifeTags,
} from "@/lib/life-area-sync";
import {
  lifeSideOfProject,
  projectIdFromTags,
  withProjectTags,
  withSingleProjectTag,
} from "@/lib/project-tags";
import { syncGoalsForProject } from "@/lib/goal-sync-server";
import { noteColorPick } from "@/lib/note-color";
import type { LifeView } from "@/lib/types";

const newNoteSchema = z.object({
  id: entityId,
  title,
  body: noteBody,
  tagIds: z.array(entityId).max(100),
  view: z.enum(["personal", "work", "both"]),
  groupTagId: entityId.nullable().optional(),
});

/**
 * The first words of a note written on the empty one Notes opens on. The page
 * picks the id, so the box being typed in stays the same box once it is saved.
 */
export async function createNote(input: {
  id: string;
  title: string;
  body: string;
  tagIds: string[];
  view: LifeView;
  /** The tag pinned before the note was saved. */
  groupTagId?: string | null;
}): Promise<ActionResult<{ id: string }>> {
  const parsed = newNoteSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: refusal(parsed.error) };
  const { id, title, body, tagIds: picked, view, groupTagId } = parsed.data;
  const userId = await requireUserId();
  const { today: td } = await userToday();
  // Sent twice: the first time saved it and its answer was lost.
  if (await getNote(userId, id)) {
    await updateNote(userId, id, { title, body, updatedAt: td });
  } else {
    await ensureLifeTags(userId);
    const tags = await listTagsInReach(userId);
    const known = picked.filter((tag) => tags.some((t) => t.id === tag));
    const tagIds = withLifeTags(ownTagIds(known, tags), view, tags);
    await insertNote({
      _id: id,
      userId,
      title,
      body,
      tagIds,
      pinned: false,
      ...(groupTagId && tagIds.includes(groupTagId) ? { groupTagId } : {}),
      lifeArea: deriveLifeAreaFromTags(tagIds, tags),
      createdAt: td,
      updatedAt: td,
    });
  }
  revalidatePath("/", "layout");
  return { ok: true, data: { id } };
}

const noteWordsSchema = z.object({
  id: entityId,
  words: z.array(z.string().max(40)).min(1).max(50),
  fresh: z.boolean(),
});

/** Puts on the tags named by # words in a note, and makes the ones nobody has. It only adds: a word taken out of the text leaves its tag. */
export async function tagNoteFromWords(
  id: string,
  words: string[],
  /** Written just now, so its side of life was only assumed from the view: a typed #work replaces it. */
  fresh = false,
): Promise<ActionResult<{ tagIds: string[] }>> {
  const parsed = noteWordsSchema.safeParse({ id, words, fresh });
  if (!parsed.success) return { ok: false, error: "Invalid input" };
  const userId = await requireUserId();
  const note = await getNote(userId, parsed.data.id);
  if (!note) return { ok: false, error: "Not found" };
  const names = parsed.data.words.flatMap((word) => {
    const name = tagName.safeParse(word.toLowerCase());
    return name.success ? [name.data] : [];
  });
  const tags = await listTagsInReach(userId);
  const byName = new Map(tags.map((t) => [t.name.toLowerCase(), t.id]));
  // A joined project's tag becomes this person's own for that project, as in the capture bar.
  const known = ownTagIds(
    names.flatMap((name) => byName.get(name) ?? []),
    tags,
  );
  const made = await ensureTags(
    userId,
    names.filter((name) => !byName.has(name)),
  );
  const kept =
    parsed.data.fresh && hasLifeTag(known, tags)
      ? note.tagIds.filter((tag) => !hasLifeTag([tag], tags))
      : note.tagIds;
  const tagIds = [...new Set([...kept, ...known, ...made])];
  const same =
    tagIds.length === note.tagIds.length &&
    tagIds.every((tag) => note.tagIds.includes(tag));
  if (!same) {
    const { today: updatedAt } = await userToday();
    await updateNote(userId, note.id, {
      tagIds,
      lifeArea: deriveLifeAreaFromTags(tagIds, tags),
      updatedAt,
    });
  }
  revalidatePath("/", "layout");
  return { ok: true, data: { tagIds } };
}

const updateNoteSchema = z.discriminatedUnion("field", [
  z.object({ id: entityId, field: z.literal("title"), value: title }),
  z.object({ id: entityId, field: z.literal("body"), value: noteBody }),
]);

export async function updateNoteAction(
  id: string,
  field: "title" | "body",
  value: string,
): Promise<ActionResult> {
  const parsed = updateNoteSchema.safeParse({ id, field, value });
  if (!parsed.success) return { ok: false, error: refusal(parsed.error) };
  const userId = await requireUserId();
  const { today: td } = await userToday();
  const saved = await updateNote(userId, parsed.data.id, {
    [parsed.data.field]: parsed.data.value,
    updatedAt: td,
  });
  if (!saved) return { ok: false, error: "Not found" };
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function toggleNotePin(
  id: string,
  wantPinned?: boolean,
): Promise<ActionResult> {
  const parsed = entityId.safeParse(id);
  const want = z.boolean().optional().safeParse(wantPinned);
  if (!parsed.success || !want.success) {
    return { ok: false, error: "Invalid input" };
  }
  const userId = await requireUserId();
  const note = await getNote(userId, parsed.data);
  if (!note) return { ok: false, error: "Not found" };
  const pinned = want.data ?? !note.pinned;
  if (pinned !== note.pinned) {
    await updateNote(userId, parsed.data, { pinned });
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Takes a note out of the list and search, or puts it back. */
export async function setNoteHidden(
  id: string,
  hidden: boolean,
): Promise<ActionResult> {
  const parsed = entityId.safeParse(id);
  const want = z.boolean().safeParse(hidden);
  if (!parsed.success || !want.success) {
    return { ok: false, error: "Invalid input" };
  }
  const userId = await requireUserId();
  const note = await getNote(userId, parsed.data);
  if (!note) return { ok: false, error: "Not found" };
  // Not an edit to what the note says, so "last edited" stays where it was.
  if (Boolean(note.hidden) !== want.data) {
    await updateNote(userId, parsed.data, { hidden: want.data });
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Gives a note one of the palette colours, or takes its colour off with null. */
export async function setNoteColor(
  id: string,
  color: string | null,
): Promise<ActionResult> {
  const parsed = entityId.safeParse(id);
  const picked = noteColorPick(color);
  if (!parsed.success || picked === undefined) {
    return { ok: false, error: "Invalid input" };
  }
  const userId = await requireUserId();
  const note = await getNote(userId, parsed.data);
  if (!note) return { ok: false, error: "Not found" };
  // Not an edit to what the note says, so "last edited" stays where it was.
  if ((note.color ?? null) !== picked) {
    await updateNote(userId, parsed.data, { color: picked });
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Pins one of a note's tags, so the grouped list puts the note under it. The tags themselves stay as they are. */
export async function setNoteGroupTag(
  id: string,
  tagId: string,
): Promise<ActionResult> {
  const parsed = entityId.safeParse(id);
  const picked = entityId.safeParse(tagId);
  if (!parsed.success || !picked.success) {
    return { ok: false, error: "Invalid input" };
  }
  const userId = await requireUserId();
  const note = await getNote(userId, parsed.data);
  if (!note) return { ok: false, error: "Not found" };
  const tag = (await listTags(userId)).find((t) => t.id === picked.data);
  if (!tag || !note.tagIds.includes(tag.id)) {
    return { ok: false, error: "The note no longer has that tag" };
  }
  if (isLifeTag(tag.name)) {
    return { ok: false, error: "Personal and Work are not groups" };
  }
  // Not an edit to what the note says, so "last edited" stays where it was.
  if (note.groupTagId !== picked.data) {
    const saved = await updateNote(userId, note.id, { groupTagId: picked.data });
    if (!saved) return { ok: false, error: "Not found" };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function deleteNoteAction(id: string): Promise<ActionResult> {
  const parsed = entityId.safeParse(id);
  if (!parsed.success) return { ok: false, error: "Invalid input" };
  const userId = await requireUserId();
  const note = await getNote(userId, parsed.data);
  if (!note) return { ok: false, error: "Not found" };
  await deleteNote(userId, parsed.data);
  revalidatePath("/", "layout");
  return {
    ok: true,
    undo: { type: "delete", entity: "note", snapshot: note },
  };
}

const typedWords = z
  .object({ title: title.optional(), body: noteBody.optional() })
  .optional();

/**
 * The note becomes a task and leaves Notes. `typed` is what its boxes hold
 * beyond the page: a save of it may be on its way or lost, and the note will
 * not be there to read it from again. A note other people read in a shared
 * project stays, because taking it out would take it from them.
 */
export async function convertNoteToTask(
  id: string,
  typed?: { title?: string; body?: string },
): Promise<ActionResult<{ staysIn: string | null }>> {
  const parsed = entityId.safeParse(id);
  if (!parsed.success) return { ok: false, error: "Invalid input" };
  const words = typedWords.safeParse(typed);
  if (!words.success) return { ok: false, error: refusal(words.error) };
  const userId = await requireUserId();
  const stored = await getNote(userId, parsed.data);
  if (!stored) return { ok: false, error: "Not found" };
  const note = {
    ...stored,
    title: words.data?.title ?? stored.title,
    body: words.data?.body ?? stored.body,
  };
  const { today: td } = await userToday();
  const [tags, projects] = await Promise.all([
    listTags(userId),
    listProjects(userId),
  ]);
  // A project other people are in takes only what is put there on purpose, so its tag stays off the task.
  const shared = new Set(projects.filter((p) => p.sharing).map((p) => p.id));
  const kept = note.tagIds.filter(
    (id) => !shared.has(tags.find((t) => t.id === id)?.projectId ?? ""),
  );
  // Filed like any task with those tags: in their project, wearing its tags and its side of life.
  const filed = projectIdFromTags(kept, tags);
  const project = projects.find((p) => p.id === filed) ?? null;
  if (!project && (await looseRefusal(userId))) {
    return {
      ok: false,
      error:
        "Every task needs a project. Put a project's tag on this note first, or switch that off in Settings.",
    };
  }
  const tagIds = withProjectLifeTags(
    withProjectTags(
      withSingleProjectTag(kept, project?.id ?? null, tags),
      project,
      tags,
    ),
    (project && lifeSideOfProject(project.title)) ?? project?.lifeArea,
    tags,
  );
  await insertTask({
    userId,
    title: note.title,
    // The note's content carries over as the task's description.
    description: note.body,
    tagIds,
    priority: "med",
    status: "todo",
    due: td,
    projectId: project?.id ?? null,
    goalId: null,
    lifeArea: deriveLifeAreaFromTags(tagIds, tags),
    order: -Date.now(),
    createdAt: td,
    completedAt: null,
    // What was shared from a phone stays that, with its link.
    ...(stored.guestText ? { guestText: true } : {}),
    ...(stored.sourceAt
      ? {
          sourceUrl: stored.sourceUrl,
          sourceAt: stored.sourceAt,
          sourceFrom: stored.sourceFrom,
          checkedAt: stored.checkedAt,
        }
      : {}),
  });
  if (project) await syncGoalsForProject(userId, project.id);
  // Only once the task holds its words.
  const staysIn = await noteReadIn(userId, stored);
  if (!staysIn) await deleteNote(userId, stored.id);
  revalidatePath("/", "layout");
  return { ok: true, data: { staysIn } };
}
