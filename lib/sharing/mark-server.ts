import "server-only";

import { createHash } from "node:crypto";
import {
  listInvites,
  listMemberships,
  listPeopleOf,
  listProjectPeople,
  projectStamps,
} from "@/lib/db/sharing";

/**
 * One short text that differs when anything shared with this person, or by
 * them, changed. Null when nothing is.
 *
 * The page carries the one it was drawn with and keeps asking for a new one
 * (SharedPulse). Both come from here, so two that differ always mean something
 * changed, and a page drawn again always catches up. It reads counts and
 * stamps, never a title or a text.
 */
export async function sharedMark(userId: string): Promise<string | null> {
  const [joined, people, links] = await Promise.all([
    listMemberships(userId),
    listPeopleOf(userId),
    listInvites(userId, new Date().toISOString()),
  ]);
  if (!joined.length && !people.length && !links.length) return null;
  const own = [...new Set(people.map((m) => m.projectId))];
  const [stamps, others] = await Promise.all([
    projectStamps([
      ...joined.map(({ ownerId, projectId }) => ({ ownerId, projectId })),
      ...own.map((projectId) => ({ ownerId: userId, projectId })),
    ]),
    Promise.all(joined.map((m) => listProjectPeople(m.ownerId, m.projectId))),
  ]);
  const rows = [
    ...stamps.map((s) => `${s.projectId} ${s.stamp}`),
    ...[...joined, ...people, ...others.flat()].map((m) =>
      [m.id, m.role, m.shareNotes, m.userId === userId && m.lifeArea].join(" "),
    ),
    ...links.map((l) => l.id),
  ];
  return createHash("sha256")
    .update([...new Set(rows)].sort().join("\n"))
    .digest("hex")
    .slice(0, 16);
}
