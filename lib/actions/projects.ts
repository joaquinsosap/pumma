"use server";

import { revalidatePath } from "next/cache";
import {
  listTags,
  detachTagFromProject,
  setTagProject,
} from "@/lib/db/tags";
import {
  isLifeTag,
} from "@/lib/life-area-sync";
import { z } from "zod";
import type { ActionResult } from "@/lib/types";
import type { Project } from "@/lib/schemas";
import {
  getProject,
  listProjects,
  updateProject,
  deleteProject,
} from "@/lib/db/projects";
import { listProjectPeople } from "@/lib/db/sharing";
import { listTasks } from "@/lib/db/tasks";
import * as access from "@/lib/sharing/access";
import { othersIn } from "@/lib/sharing/rules";
import { getSettings, updateSettings } from "@/lib/db/settings";
import { reorderWithin, sortProjects } from "@/lib/collection-sort";
import { cssColor, entityId, isoDate, refusal } from "@/lib/validation";
import { syncGoalProgress, syncGoalsForProject } from "@/lib/goal-sync-server";
import { setProjectLifeArea } from "@/lib/project-life-server";
import { fileTaggedTasksIntoProject } from "@/lib/project-filing-server";
import { requireUserId } from "@/lib/auth/session";
import { releaseProjectTags } from "@/lib/mutations/entities";
import {
  createProjectWithTag,
  type CreatedProject as MadeProject,
} from "@/lib/project-create-server";

const createProjectSchema = z.object({
  title: z.string().trim().min(1).max(120),
  lifeArea: z.enum(["personal", "work"]).optional(),
  color: cssColor.optional(),
});

export type CreatedProject = Pick<MadeProject, "project" | "adopted">;

export async function createProjectAction(
  input: z.infer<typeof createProjectSchema>,
): Promise<ActionResult<CreatedProject>> {
  const parsed = createProjectSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid input" };

  const userId = await requireUserId();
  const { project, adopted } = await createProjectWithTag(userId, parsed.data);
  revalidatePath("/", "layout");
  return { ok: true, data: { project, adopted } };
}

const projectTagSchema = z.object({
  projectId: z.string(),
  tagId: z.string(),
  /** Said yes to the tasks it brings in being seen by the others. */
  confirmShare: z.boolean().optional(),
});

export type AttachedTag =
  | { status: "attached"; filed: number }
  | { status: "needs-confirm"; tagName: string; filed: number; seenBy: string };

/**
 * Give an existing tag to a project.
 *
 * Refused if the tag already belongs to another project: a tag files things
 * into exactly one place, and letting two projects claim one would make "#ai"
 * ambiguous. Life tags are refused too — they mean the personal/work split,
 * not a project.
 *
 * The tag brings the tasks already under it. With other people in the project
 * that shows them those tasks, so it says how many first and waits for a yes.
 */
export async function attachTagToProjectAction(
  input: z.infer<typeof projectTagSchema>,
): Promise<ActionResult<AttachedTag>> {
  const parsed = projectTagSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid input" };

  const userId = await requireUserId();
  const project = await getProject(userId, parsed.data.projectId);
  if (!project) return { ok: false, error: "Project not found" };

  const tags = await listTags(userId);
  const tag = tags.find((t) => t.id === parsed.data.tagId);
  if (!tag) return { ok: false, error: "Tag not found" };
  if (isLifeTag(tag.name)) {
    return {
      ok: false,
      error: `"${tag.name}" is a life tag, not a project tag`,
    };
  }
  if (tag.projectId && tag.projectId !== project.id) {
    const owner = (await listProjects(userId)).find(
      (p) => p.id === tag.projectId,
    );
    return {
      ok: false,
      error: `"${tag.name}" already belongs to ${owner?.title ?? "another project"}`,
    };
  }

  const people = await listProjectPeople(userId, project.id);
  if (people.length && !parsed.data.confirmShare) {
    const coming = (await listTasks(userId)).filter(
      (t) => t.tagIds.includes(tag.id) && !t.projectId,
    ).length;
    const seenBy = othersIn(await access.getProject(userId, project.id));
    if (coming && seenBy) {
      return {
        ok: true,
        data: {
          status: "needs-confirm",
          tagName: tag.name,
          filed: coming,
          seenBy,
        },
      };
    }
  }

  await setTagProject(userId, tag.id, project.id);
  const filed = await fileTaggedTasksIntoProject(
    userId,
    project,
    tag.id,
    tags.map((t) => (t.id === tag.id ? { ...t, projectId: project.id } : t)),
  );

  revalidatePath("/", "layout");
  return { ok: true, data: { status: "attached", filed } };
}

/** Release a tag back to being an ordinary label. The flagship can't go. */
export async function detachTagFromProjectAction(
  tagId: string,
): Promise<ActionResult> {
  const userId = await requireUserId();
  const tag = (await listTags(userId)).find((t) => t.id === tagId);
  if (!tag) return { ok: false, error: "Tag not found" };
  if (tag.isProjectPrimary) {
    return {
      ok: false,
      error: "That's the project's own tag, so rename it instead",
    };
  }

  await detachTagFromProject(userId, tagId);
  revalidatePath("/", "layout");
  return { ok: true };
}

const updateProjectDetailSchema = z.object({
  id: z.string(),
  title: z.string().optional(),
  description: z.string().optional(),
  lifeArea: z.enum(["personal", "work", "both"]).optional(),
  color: cssColor.optional(),
  /** Null takes it off. */
  start: isoDate.nullable().optional(),
  due: isoDate.nullable().optional(),
});

export async function updateProjectDetail(
  input: z.infer<typeof updateProjectDetailSchema>,
): Promise<ActionResult<Project>> {
  const parsed = updateProjectDetailSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: refusal(parsed.error) };

  const { id, lifeArea, ...patch } = parsed.data;
  if (!Object.keys(parsed.data).length) {
    return { ok: false, error: "Nothing to update" };
  }

  const userId = await requireUserId();
  const existing = await getProject(userId, id);
  if (!existing) return { ok: false, error: "Not found" };

  // Switching sides rewrites the life tags — lifeArea is only ever their echo —
  // and carries the project's tasks across with it.
  if (lifeArea && lifeArea !== existing.lifeArea) {
    await setProjectLifeArea(
      userId,
      existing,
      lifeArea,
      await listTags(userId),
    );
  }

  // A project is not ready before it starts: the one just picked stays, the other goes along.
  const { start = existing.start, due = existing.due } = patch;
  if (start && due && due < start) {
    if (patch.start) patch.due = start;
    else patch.start = due;
  }

  const updated = await updateProject(userId, id, patch);
  if (!updated) return { ok: false, error: "Not found" };

  if (existing.goalId) await syncGoalsForProject(userId, id);
  revalidatePath("/", "layout");
  return { ok: true, data: updated };
}

export async function deleteProjectAction(
  id: string,
  opts: { deleteTasks?: boolean } = {},
): Promise<ActionResult> {
  const parsed = z
    .object({ id: z.string(), deleteTasks: z.boolean().optional() })
    .safeParse({ id, deleteTasks: opts.deleteTasks });
  if (!parsed.success) return { ok: false, error: "Invalid input" };

  const userId = await requireUserId();
  const existing = await getProject(userId, id);
  if (!existing) return { ok: false, error: "Not found" };

  const goalId = existing.goalId;
  const deleted = await deleteProject(userId, id, {
    deleteTasks: parsed.data.deleteTasks,
  });
  if (!deleted) return { ok: false, error: "Not found" };

  await releaseProjectTags(userId, id);

  if (goalId) await syncGoalProgress(userId, goalId);
  revalidatePath("/", "layout");
  return { ok: true };
}

/**
 * Persist a hand-arranged project order: the array is the arrangement of the
 * projects the view was showing.
 *
 * Merged into the whole order rather than written as is, because a view
 * filtered to one side of life sends only its own projects. Ids that are not
 * this user's are dropped.
 */
export async function reorderProjectsAction(
  ids: string[],
): Promise<ActionResult> {
  const parsed = z.array(entityId).min(1).max(500).safeParse(ids);
  if (!parsed.success) return { ok: false, error: "Invalid input" };

  const userId = await requireUserId();
  // The rail holds joined projects too; each one's place is kept on this person's own row for it.
  const all = sortProjects(await access.listProjects(userId), "custom").map(
    (p) => p.id,
  );
  await access.reorderProjects(userId, reorderWithin(all, parsed.data));
  // Custom AND forwards: this order was made by hand, and a standing
  // "reversed" would show the drop anywhere but where it landed.
  const current = await getSettings(userId);
  await updateSettings(userId, {
    projectSort: "custom",
    sortReversed: (current?.sortReversed ?? []).filter((k) => k !== "project"),
  });
  revalidatePath("/", "layout");
  return { ok: true };
}
