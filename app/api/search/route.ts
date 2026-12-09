import { NextResponse } from "next/server";
import { apiUserId } from "@/lib/auth/api-user";
import { listTasks } from "@/lib/db/tasks";
import { listNotes } from "@/lib/db/notes";
import { listProjects } from "@/lib/db/projects";
import { listGoals } from "@/lib/db/goals";
import { listHabits } from "@/lib/db/habits";
import { listTags } from "@/lib/db/tags";
import {
  filterByLifeView,
  filterGoalsByLifeView,
  parseLifeView,
} from "@/lib/life-area";
import {
  FIND_KINDS,
  findItemsFrom,
  quickFind,
  type FindKind,
} from "@/lib/quick-find";

export const dynamic = "force-dynamic";

/** What a group shows at most; the chip's count says how many there are. */
const PER_KIND = 30;

/**
 * Quick find's second pass: the same rules as the one that answers as you
 * type, over the text no page carries (note bodies, descriptions, subtasks).
 *
 * A route, not a server action: it is asked while typing, and actions run one
 * at a time, so a save would queue behind every keystroke.
 */
export async function GET(req: Request) {
  const who = await apiUserId(req);
  if (!who.ok) return who.response;

  const url = new URL(req.url);
  const query = (url.searchParams.get("q") ?? "").slice(0, 200);
  const view = parseLifeView(url.searchParams.get("life"));
  const includeDone = url.searchParams.get("done") === "1";
  const counts = Object.fromEntries(FIND_KINDS.map((k) => [k, 0])) as Record<
    FindKind,
    number
  >;
  if (!query.trim()) return NextResponse.json({ hits: [], counts });

  const userId = who.userId;
  const [tasks, notes, projects, goals, habits, tags] = await Promise.all([
    listTasks(userId),
    listNotes(userId),
    listProjects(userId),
    listGoals(userId),
    listHabits(userId),
    listTags(userId),
  ]);

  const hits = quickFind(
    findItemsFrom({
      tasks: filterByLifeView(tasks, view),
      notes: filterByLifeView(notes, view),
      projects: filterByLifeView(projects, view),
      goals: filterGoalsByLifeView(goals, view),
      habits: filterByLifeView(habits, view),
    }),
    query,
    {
      tagNames: new Map(tags.map((t) => [t.id, t.name])),
      projectTitles: new Map(projects.map((p) => [p.id, p.title])),
    },
    { includeDone, snippetsPerKind: PER_KIND },
  );

  const kept = hits.filter((hit) => ++counts[hit.item.kind] <= PER_KIND);
  return NextResponse.json({
    counts,
    hits: kept.map((hit) => ({
      kind: hit.item.kind,
      id: hit.item.id,
      title: hit.item.title,
      field: hit.field,
      titleRanges: hit.titleRanges,
      snippet: hit.snippet,
    })),
  });
}
