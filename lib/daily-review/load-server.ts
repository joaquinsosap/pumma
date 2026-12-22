import "server-only";

import { getReview, listReviewDays } from "@/lib/db/daily-reviews";
import { getSettings } from "@/lib/db/settings";
import { LATELY, shiftDay } from "@/lib/daily-review/day";
import { reviewIsOn } from "@/lib/daily-review/switch";
import { reviewView, type ReviewView } from "@/lib/daily-review/view";
import { listProjects, listTags, listTasks } from "@/lib/sharing/access";
import type { LifeView } from "@/lib/types";

type Asked = { today: string; timezone: string; life: LifeView };

/** The lists come from the batch the page already made, so only the reviews are read here. */
async function around(userId: string, { today, timezone, life }: Asked) {
  const [days, tasks, projects, tags, settings] = await Promise.all([
    listReviewDays(userId, shiftDay(today, -LATELY), shiftDay(today, -1)),
    listTasks(userId),
    listProjects(userId),
    listTags(userId),
    getSettings(userId),
  ]);
  return {
    today,
    timezone,
    life,
    now: new Date().toISOString(),
    days,
    tasks,
    projects,
    tags,
    jira: Boolean(settings?.jiraTokenLast4),
  };
}

/** The review of one day. "off" when it is switched off, null when it can't be read: the paper goes out without it. */
export async function loadReview(
  userId: string,
  date: string,
  asked: Asked,
): Promise<ReviewView | null | "off"> {
  if (!reviewIsOn()) return "off";
  try {
    const [review, rest] = await Promise.all([
      getReview(userId, date),
      around(userId, asked),
    ]);
    return reviewView({ ...rest, date, review });
  } catch (err) {
    console.error("[daily-review] could not load a review", err);
    return null;
  }
}

/** What waits for an answer in The Daily, for the badge in the menu. */
export async function loadPending(
  userId: string,
  asked: Asked,
): Promise<number> {
  if (!reviewIsOn()) return 0;
  try {
    const rest = await around(userId, asked);
    const date = shiftDay(asked.today, -1);
    const review = rest.days.find((d) => d.date === date) ?? null;
    return reviewView({ ...rest, date, review }).pending;
  } catch {
    return 0;
  }
}
