import "server-only";
import { getSettings } from "@/lib/db/settings";
import { needsProject, NEEDS_PROJECT } from "@/lib/project-needed";
import { listProjects } from "@/lib/sharing/access";
import type { Settings } from "@/lib/schemas";

/** Why this person's task can't be without a project, or null when it can. Asked only of a task that would have none. */
export async function looseRefusal(
  userId: string,
  settings?: Settings | null,
): Promise<string | null> {
  const mine = settings === undefined ? await getSettings(userId) : settings;
  if (!mine?.taskNeedsProject) return null;
  return needsProject(true, await listProjects(userId)) ? NEEDS_PROJECT : null;
}
