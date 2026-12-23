"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/types";
import { requireUserId } from "@/lib/auth/session";
import { userToday } from "@/lib/timezone-server";
import { entityId, noteBody, refusal, title } from "@/lib/validation";
import { getNote } from "@/lib/db/notes";
import {
  deleteNote,
  insertNote,
  insertTask,
  listProjects,
  updateNote,
} from "@/lib/sharing/access";
import { listTags, ensureLifeTags } from "@/lib/db/tags";
import {
  deriveLifeAreaFromTags,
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

export async function createNote(
  view: LifeView = "personal",
): Promise<ActionResult<{ id: string }>> {
  const userId = await requireUserId();
  const { today: td } = await userToday();
  await ensureLifeTags(userId);
  const tags = await listTags(userId);
  const tagIds = withLifeTags([], view, tags);
  const note = await insertNote({
    userId,
    title: "Untitled note",
    body: "",
    tagIds,
    pinned: false,
    lifeArea: deriveLifeAreaFromTags(tagIds, tags),
    createdAt: td,
    updatedAt: td,
  });
  revalidatePath("/", "layout");
  return { ok: true, data: { id: note.id } };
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

export async function convertNoteToTask(id: string): Promise<ActionResult> {
  const parsed = entityId.safeParse(id);
  if (!parsed.success) return { ok: false, error: "Invalid input" };
  const userId = await requireUserId();
  const note = await getNote(userId, parsed.data);
  if (!note) return { ok: false, error: "Not found" };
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
  });
  if (project) await syncGoalsForProject(userId, project.id);
  revalidatePath("/", "layout");
  return { ok: true };
}
