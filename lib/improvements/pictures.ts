// How much room the pictures get, and when they leave. Pure.
import type {
  Improvement,
  ImprovementPictureDoc,
} from "@/lib/schemas/improvement";

/** One picture. A page shows several at once. */
export const MAX_PICTURE = 1024 * 1024;
/** All of an account's. They are in every backup too. */
export const MAX_ACCOUNT = 25 * 1024 * 1024;

const DAY = 86_400_000;
/** By then it is off the page for a week. */
const KEPT_AFTER = 14 * DAY;
/** Longer than an upload takes to be written down beside its improvement. */
const LOOSE_AFTER = 3600_000;

export type Held = Omit<ImprovementPictureDoc, "bytes">;

/** When it was built or turned down. Null while its pictures are still needed. */
const settledAt = (i: Improvement): string | null =>
  i.state === "built"
    ? i.builtAt
    : i.state === "refused"
      ? i.refusedAt
      : null;

/** Which improvements give their pictures up, and which files nobody shows. */
export function tooOld(
  held: Held[],
  improvements: Improvement[],
  now: string,
): { clear: string[]; drop: string[] } {
  const isOver = (at: string | null, after: number) =>
    at !== null && Date.parse(now) - Date.parse(at) > after;
  const clear = improvements
    .filter((i) => i.pictures.length > 0 && isOver(settledAt(i), KEPT_AFTER))
    .map((i) => i.id);
  const shown = new Set(
    improvements.flatMap((i) => i.pictures.map((p) => p.id)),
  );
  const drop = held.filter(
    (p) => !shown.has(p._id) && isOver(p.createdAt, LOOSE_AFTER),
  );
  return { clear, drop: drop.map((p) => p._id) };
}

/** Which improvements give theirs up to make room for so many bytes: the ones settled longest ago. Null when that is not enough. */
export function roomFrom(
  held: Held[],
  improvements: Improvement[],
  need: number,
): string[] | null {
  const settled = improvements
    .filter((i) => settledAt(i) !== null)
    .sort((a, b) => settledAt(a)!.localeCompare(settledAt(b)!));
  const from: string[] = [];
  let left = need;
  for (const i of settled) {
    if (left <= 0) break;
    const size = held
      .filter((p) => p.improvementId === i.id)
      .reduce((sum, p) => sum + p.size, 0);
    if (!size) continue;
    from.push(i.id);
    left -= size;
  }
  return left <= 0 ? from : null;
}
