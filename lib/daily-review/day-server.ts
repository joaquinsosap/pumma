import "server-only";

import {
  changeReview,
  listReviewDays,
  usersOpenedSince,
} from "@/lib/db/daily-reviews";
import { getSettings } from "@/lib/db/settings";
import { LATELY, shiftDay } from "@/lib/daily-review/day";
import { followPlan, startPlan } from "@/lib/daily-review/plan";
import { reviewIsOn } from "@/lib/daily-review/switch";
import type { Task } from "@/lib/schemas";
import { listTasks } from "@/lib/sharing/access";
import { isOnMyPlate } from "@/lib/sharing/rules";
import { isoDateInTz, normalizeTimezone } from "@/lib/timezone";

/**
 * Save what today has planned, and follow it as the day goes. Called with the
 * tasks a page just read, so tomorrow's review can tell a task that was moved
 * from one that was never there. Writes nothing when nothing is different.
 */
export async function rememberDay(
  userId: string,
  tasks: Task[],
  timezone: string,
  { opened: here, now = new Date() }: { opened: boolean; now?: Date },
): Promise<void> {
  if (!reviewIsOn()) return;
  const date = isoDateInTz(now, timezone);
  const at = now.toISOString();
  const plate = tasks.filter(isOnMyPlate);
  await changeReview(userId, date, timezone, (review) => {
    const plan = review.plan
      ? followPlan(review.plan, plate, date, timezone)
      : startPlan(plate, date, at, timezone);
    const opened = review.opened || here;
    return plan === review.plan && opened === review.opened
      ? null
      : { ...review, timezone, plan, opened };
  });
}

/** The day each account's plan was last saved for, so a pass asks the database once a day per person. */
const SAVED = new Map<string, string>();

/** One pass of the clock: the plan of the day that just began, for everybody who used PUMMA lately. A page opened at ten finds it saved since midnight. */
export async function rememberDays(now = new Date()): Promise<void> {
  if (!reviewIsOn()) return;
  const lately = shiftDay(isoDateInTz(now, "UTC"), -LATELY);
  const users = await usersOpenedSince(lately);
  for (const id of SAVED.keys()) if (!users.includes(id)) SAVED.delete(id);
  for (const userId of users) {
    try {
      const settings = await getSettings(userId);
      const timezone = normalizeTimezone(settings?.timezone);
      const today = isoDateInTz(now, timezone);
      if (SAVED.get(userId) === today) continue;
      const [day] = await listReviewDays(userId, today, today);
      if (!day?.plan) {
        await rememberDay(userId, await listTasks(userId), timezone, {
          opened: false,
          now,
        });
      }
      SAVED.set(userId, today);
    } catch {
      // One account's trouble is not everybody's. The next pass tries again.
    }
  }
}
