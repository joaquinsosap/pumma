import { createHash } from "node:crypto";

/** The id of somebody's review of one day. The same every time, so the database itself refuses a second one. */
export function reviewId(userId: string, date: string): string {
  return createHash("sha256")
    .update(`${userId}|${date}`)
    .digest("hex")
    .slice(0, 24);
}
