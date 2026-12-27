import "server-only";

import { listImprovements } from "@/lib/db/improvements";
import { lastMcpCall } from "@/lib/db/mcp-audit";
import {
  isOnPage,
  type ForProject,
  type ImprovementsData,
} from "@/lib/improvements/view";
import type { Improvement } from "@/lib/schemas/improvement";
import { getTasksByIds, listProjects } from "@/lib/sharing/access";

/** Longer than anything settled stays on the page. */
const BACK_MS = 8 * 86_400_000;

/** The projects these are for, by the task each one comes from. */
export async function projectsFor(
  userId: string,
  items: Pick<Improvement, "taskId">[],
): Promise<ForProject[]> {
  const ids = [...new Set(items.flatMap((i) => i.taskId ?? []))];
  if (!ids.length) return [];
  const [tasks, projects] = await Promise.all([
    getTasksByIds(userId, ids),
    listProjects(userId),
  ]);
  return projects
    .map(({ id, title, color }) => ({
      id,
      title,
      color,
      tasks: tasks.filter((t) => t.projectId === id).map((t) => t.id),
    }))
    .filter((p) => p.tasks.length);
}

/** What the paper shows of the improvements. Null with nothing to show, and when it can't be read: the paper goes out without them. */
export async function loadImprovements(
  userId: string,
): Promise<ImprovementsData | null> {
  try {
    const now = new Date().toISOString();
    const since = new Date(Date.now() - BACK_MS).toISOString();
    const items = (await listImprovements(userId, since)).filter((i) =>
      isOnPage(i, now),
    );
    if (!items.length) return null;
    const [projects, lastRead] = await Promise.all([
      projectsFor(userId, items),
      items.some((i) => i.state === "picked")
        ? lastMcpCall(userId, "get_improvements")
        : null,
    ]);
    const running = process.env.BUILT_AT || null;
    return { items, projects, lastRead, running, now };
  } catch (err) {
    console.error("[improvements] could not load them", err);
    return null;
  }
}
