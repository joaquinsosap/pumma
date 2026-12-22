import { blankReview } from "@/lib/daily-review/blank";
import { reviewId } from "@/lib/daily-review/id";
import { decryptFor, encryptFor } from "@/lib/db/mongo/encrypted";
import { getDb } from "@/lib/mongodb";
import { toDto } from "@/lib/schemas";
import {
  dailyReviewSchema,
  type DailyReview,
  type DailyReviewDoc,
} from "@/lib/schemas/daily-review";

async function col() {
  const db = await getDb();
  return db.collection<DailyReviewDoc>("dailyReviews");
}

export async function getReview(
  userId: string,
  date: string,
): Promise<DailyReview | null> {
  const doc = await (
    await col()
  ).findOne({
    _id: reviewId(userId, date),
    userId,
  });
  if (!doc) return null;
  return toDto(
    dailyReviewSchema.parse(await decryptFor("dailyReviews", userId, doc)),
  );
}

/**
 * The days in a span, oldest first, without anything that is sealed: the badge
 * asks on every page and only counts.
 */
export async function listReviewDays(
  userId: string,
  from: string,
  to: string,
): Promise<DailyReview[]> {
  const docs = await (
    await col()
  )
    .find({ userId, date: { $gte: from, $lte: to } })
    .project<DailyReviewDoc>({
      coverage: 0,
      "rows.title": 0,
      "rows.why": 0,
      "rows.mark": 0,
      "rows.problem": 0,
    })
    .sort({ date: 1 })
    .toArray();
  return docs.map((d) => toDto(dailyReviewSchema.parse(d)));
}

const isTaken = (err: unknown) =>
  (err as { code?: unknown } | null)?.code === 11000;

/**
 * Change one day, made on the spot when it is not there yet. `change` gets the
 * day as it is stored now and runs again whenever another write got in first,
 * so two tabs, a phone and a helper never write over each other. It returns
 * null to leave the day as it is. Gives back the day as it is stored.
 */
export async function changeReview(
  userId: string,
  date: string,
  timezone: string,
  change: (review: DailyReview) => DailyReview | null,
): Promise<DailyReview | null> {
  const c = await col();
  const _id = reviewId(userId, date);
  for (let attempt = 0; attempt < 8; attempt++) {
    const raw = await c.findOne({ _id, userId });
    const current = raw
      ? toDto(
          dailyReviewSchema.parse(
            await decryptFor("dailyReviews", userId, raw),
          ),
        )
      : null;
    const next = change(current ?? blankReview(userId, date, timezone));
    if (!next) return current;
    const now = new Date().toISOString();
    const full = dailyReviewSchema.parse({
      ...next,
      _id,
      userId,
      date,
      rev: (current?.rev ?? 0) + 1,
      createdAt: current?.createdAt ?? now,
      updatedAt: now,
    });
    const sealed = await encryptFor("dailyReviews", userId, full);
    if (current) {
      const res = await c.replaceOne({ _id, userId, rev: current.rev }, sealed);
      if (res.matchedCount) return toDto(full);
      continue;
    }
    try {
      await c.insertOne(sealed);
      return toDto(full);
    } catch (err) {
      // Somebody else made the day first: read theirs and change that.
      if (!isTaken(err)) throw err;
    }
  }
  throw new Error(
    "This review kept changing while it was being saved. Try again.",
  );
}

/** Accounts that had PUMMA open on a day since this one. */
export async function usersOpenedSince(date: string): Promise<string[]> {
  return (await col()).distinct("userId", {
    date: { $gte: date },
    opened: true,
  });
}
