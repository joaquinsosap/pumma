// Which days can be reviewed. Pure.
import { addDaysToIsoDate } from "@/lib/timezone";
import { isoDate } from "@/lib/validation";

/** How far back a day still counts as lately: for the badge, and for whether a helper is sending. */
export const LATELY = 14;
/** The oldest day that can be opened. */
const OLDEST = 60;

export const shiftDay = (date: string, days: number) =>
  addDaysToIsoDate(date, days, "UTC");

/** A finished day not too long ago. */
export function isReviewable(date: string, today: string): boolean {
  return (
    isoDate.safeParse(date).success &&
    // "2026-02-31" has the shape of a date and is none.
    new Date(`${date}T00:00:00Z`).toJSON()?.slice(0, 10) === date &&
    date < today &&
    date >= shiftDay(today, -OLDEST)
  );
}

/** The day under review: the one the address asks for when it can be reviewed, else yesterday. */
export function reviewDay(asked: unknown, today: string): string {
  return typeof asked === "string" && isReviewable(asked, today)
    ? asked
    : shiftDay(today, -1);
}
