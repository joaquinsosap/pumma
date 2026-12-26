import { createHash } from "node:crypto";

/** The id of what a helper offers under this key. The same every time, so sending it twice makes one. */
export const improvementId = (userId: string, key: string): string =>
  createHash("sha256")
    .update(`improvement|${userId}|${key}`)
    .digest("hex")
    .slice(0, 24);
