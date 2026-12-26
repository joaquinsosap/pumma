import "server-only";

import { listImprovements } from "@/lib/db/improvements";
import { lastMcpCall } from "@/lib/db/mcp-audit";
import { isOnPage, type ImprovementsData } from "@/lib/improvements/view";

/** Longer than anything settled stays on the page. */
const BACK_MS = 8 * 86_400_000;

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
    const lastRead = items.some((i) => i.state === "picked")
      ? await lastMcpCall(userId, "get_improvements")
      : null;
    return { items, lastRead, running: process.env.BUILT_AT || null, now };
  } catch (err) {
    console.error("[improvements] could not load them", err);
    return null;
  }
}
