import { blankReview } from "@/lib/daily-review/blank";
import { reviewId } from "@/lib/daily-review/id";
import { toDto } from "@/lib/schemas";
import {
  dailyReviewSchema,
  type DailyReview,
  type DailyReviewDoc,
} from "@/lib/schemas/daily-review";
import { getStore } from "@/lib/store/memory";

const read = (doc: DailyReviewDoc): DailyReview =>
  toDto(dailyReviewSchema.parse(structuredClone(doc)));

/** Mirrors the mongo layer: nothing that is sealed there comes with it. */
const wordless = (review: DailyReview): DailyReview => ({
  ...review,
  coverage: [],
  rows: review.rows.map((r) => ({
    ...r,
    title: "",
    why: "",
    mark: "",
    problem: "",
  })),
});

const find = (userId: string, date: string) =>
  getStore().dailyReviews.find((r) => r.userId === userId && r.date === date);

export async function getReview(
  userId: string,
  date: string,
): Promise<DailyReview | null> {
  const doc = find(userId, date);
  return doc ? read(doc) : null;
}

export async function listReviewDays(
  userId: string,
  from: string,
  to: string,
): Promise<DailyReview[]> {
  return getStore()
    .dailyReviews.filter(
      (r) => r.userId === userId && r.date >= from && r.date <= to,
    )
    .map((r) => wordless(read(r)))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** Mirrors the mongo layer's changeReview. */
export async function changeReview(
  userId: string,
  date: string,
  timezone: string,
  change: (review: DailyReview) => DailyReview | null,
): Promise<DailyReview | null> {
  const store = getStore();
  const stored = find(userId, date);
  const current = stored ? read(stored) : null;
  const next = change(current ?? blankReview(userId, date, timezone));
  if (!next) return current;
  const now = new Date().toISOString();
  const full = dailyReviewSchema.parse({
    ...next,
    _id: reviewId(userId, date),
    userId,
    date,
    rev: (current?.rev ?? 0) + 1,
    createdAt: current?.createdAt ?? now,
    updatedAt: now,
  });
  if (stored) store.dailyReviews[store.dailyReviews.indexOf(stored)] = full;
  else store.dailyReviews.push(full);
  return read(full);
}

/** Accounts that had PUMMA open on a day since this one. */
export async function usersOpenedSince(date: string): Promise<string[]> {
  return [
    ...new Set(
      getStore()
        .dailyReviews.filter((r) => r.opened && r.date >= date)
        .map((r) => r.userId),
    ),
  ];
}
