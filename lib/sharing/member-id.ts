import { createHash } from "node:crypto";

/**
 * The id of "this person in that project". Made from the two, so nobody can be
 * in a project twice, and hashed, so a screen that names it never holds the
 * other account's id. The length of every other id here, so the same check
 * (`entityId`) lets it in.
 */
export function memberRowId(projectId: string, userId: string): string {
  return createHash("sha256")
    .update(`${projectId}\n${userId}`)
    .digest("hex")
    .slice(0, 24);
}
