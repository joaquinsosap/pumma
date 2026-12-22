/**
 * Fields that must never appear in an export, whatever collection they sit in.
 *
 * Two backends and one route handler all need this list, and a field that is
 * redacted in one place and forgotten in another is not redacted at all. It
 * lives on its own, free of imports, so the memory store, the Mongo layer and
 * the download route can each read it without dragging the others in.
 *
 * `dekWrapped` / `dekKeyId` are the user's data key, sealed by the master key
 * and stored on their own profile row. Opening it needs the master key, which
 * is deliberately not in the database — but a copy in a Downloads folder
 * turns "an attacker needs the master key too" into "anyone who ever obtains
 * the master key can read every export that was ever taken". It is also of no
 * use to the person downloading their own notes.
 *
 * `aiApiKeyEnc` is their provider key. It is theirs, but a plaintext-adjacent
 * copy on disk is a liability they did not ask for, and it cannot be restored
 * from a file anyway.
 *
 * `jiraTokenEnc` / `jiraBaseUrlEnc` are their employer's Jira token and where
 * it works: the same reasoning, with somebody else's system on the other end.
 * `jiraStatusMapEnc` goes with them: it is that Jira's workflow, and no use without it.
 *
 * `hiddenMeetingWordsEnc` is sealed by the server's secret, so a copy in a file
 * is a blob nobody can open, the person downloading it included.
 */
export const NEVER_EXPORT = [
  "dekWrapped",
  "dekKeyId",
  "aiApiKeyEnc",
  "jiraTokenEnc",
  "jiraBaseUrlEnc",
  "jiraStatusMapEnc",
  "hiddenMeetingWordsEnc",
] as const;

/**
 * Fields kept out of one collection only. A calendar feed's address reads the
 * whole calendar to anyone holding it. A task somebody added to a shared
 * project holds that person's account id, which is theirs and no use in a file,
 * and so does the mark on an account somebody was given.
 */
export const NEVER_EXPORT_IN: Partial<Record<string, readonly string[]>> = {
  calendarFeeds: ["url"],
  tasks: ["addedBy"],
  users: ["given"],
};

/** A copy of `rows` with every never-export field removed, for the collection they came from. */
export function redactForExport<T>(collection: string, rows: T[]): T[] {
  const scoped = NEVER_EXPORT_IN[collection] ?? [];
  return rows.map((row) => {
    if (!row || typeof row !== "object") return row;
    const copy = { ...(row as Record<string, unknown>) };
    for (const field of NEVER_EXPORT) delete copy[field];
    for (const field of scoped) delete copy[field];
    return copy as T;
  });
}
