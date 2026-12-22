import type { DailyReview } from "@/lib/schemas/daily-review";

/** A day nothing is known about yet. The repository gives it its id and its stamps. */
export function blankReview(
  userId: string,
  date: string,
  timezone: string,
): DailyReview {
  return {
    id: "",
    userId,
    date,
    timezone,
    rev: 0,
    opened: false,
    plan: null,
    draft: null,
    coverage: [],
    loose: [],
    rows: [],
    createdAt: "",
    updatedAt: "",
  };
}
