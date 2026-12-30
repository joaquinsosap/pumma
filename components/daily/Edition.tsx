import { requireUserId } from "@/lib/auth/session";
import { dailyReport } from "@/lib/daily";
import { reviewDay, shiftDay } from "@/lib/daily-review/day";
import { loadReview } from "@/lib/daily-review/load-server";
import { tasksNamed } from "@/lib/daily-review/screen";
import { loadImprovements } from "@/lib/improvements/load-server";
import { meetingsOnDay } from "@/lib/meetings";
import { listTasks } from "@/lib/sharing/access";
import type { AgendaData } from "@/lib/data";
import { tiesTo } from "@/lib/news-work";
import { Daily } from "./Daily";

export async function Edition({
  data,
  cookie,
  asked,
  task,
}: {
  data: AgendaData;
  cookie: { name: string; last?: string };
  /** The day whose review the address asks for. */
  asked?: unknown;
  /** The task the address opens over the page. */
  task?: unknown;
}) {
  const { today, timezone, lifeView } = data;
  const date = reviewDay(asked, today);
  const userId = await requireUserId();
  const [review, improvements, all] = await Promise.all([
    loadReview(userId, date, { today, timezone, life: lifeView }),
    // An older day is read on its own.
    date === shiftDay(today, -1) ? loadImprovements(userId) : null,
    // Both sides of life, as the review has them. The page read them already.
    listTasks(userId),
  ]);
  const report = dailyReport({
    ...data,
    weekStart: data.settings?.weekStart ?? "mon",
  });
  const looked = typeof task === "string" ? task : null;
  // Only these go out in full. The backlog can be hundreds, so its one suggestion is fetched when it is opened.
  const named = new Set([
    looked,
    ...[...report.plan, ...report.late, ...report.completed].map((t) => t.id),
    ...(review && review !== "off" ? tasksNamed(review) : []),
  ]);
  const meetings = meetingsOnDay(data.agenda, today).map(({ item }) => ({
    id: item.id,
    title: item.title,
    time: item.time,
  }));
  return (
    <Daily
      report={report}
      tasks={all.filter((t) => named.has(t.id))}
      looked={looked}
      meetings={meetings}
      review={review}
      asked={date === asked}
      improvements={improvements}
      ties={tiesTo(data)}
      life={lifeView}
      timezone={timezone}
      cookieName={cookie.name}
      auto={cookie.last !== "off"}
    />
  );
}
