// Keeping a picture a helper sent, and letting old ones go.
import "server-only";
import { oid } from "@/lib/date";
import {
  addPicture,
  changeImprovement,
  deletePictures,
  getImprovements,
  listPictures,
  usersWithPictures,
} from "@/lib/db/improvements";
import { pictureIn } from "@/lib/improvements/picture";
import {
  MAX_ACCOUNT,
  MAX_PICTURE,
  roomFrom,
  tooOld,
  type Held,
} from "@/lib/improvements/pictures";
import { slotsOf, takesPicture } from "@/lib/improvements/rules";
import type { PictureSlot } from "@/lib/schemas/improvement";

export type Kept = { ok: true; id: string } | { ok: false; error: string };

const no = (error: string): Kept => ({ ok: false, error });
const inMb = (bytes: number) => `${Math.round(bytes / 1024 / 1024)} MB`;
export const TOO_BIG = `That is more than ${inMb(MAX_PICTURE)}. Make it smaller.`;

const ownersOf = (userId: string, held: Held[]) =>
  getImprovements(userId, [...new Set(held.map((p) => p.improvementId))]);

/** Takes the pictures off some improvements, then the files behind them. */
async function clear(userId: string, held: Held[], ids: string[]) {
  for (const id of ids) {
    await changeImprovement(
      userId,
      id,
      (now) => now && { ...now, pictures: [] },
    );
  }
  const files = held.filter((p) => ids.includes(p.improvementId));
  await deletePictures(
    userId,
    files.map((p) => p._id),
  );
}

/** One picture into its place, instead of the one that was there. */
export async function keepPicture(
  userId: string,
  improvementId: string,
  { slot, still }: { slot: PictureSlot; still: boolean },
  bytes: Uint8Array,
): Promise<Kept> {
  if (bytes.length > MAX_PICTURE) return no(TOO_BIG);
  const found = pictureIn(bytes);
  if (!found) return no("That is no jpeg, png, webp or gif.");

  const [[improvement], held] = await Promise.all([
    getImprovements(userId, [improvementId]),
    listPictures(userId),
  ]);
  if (!improvement) return no("There is no such improvement.");
  if (!slotsOf(improvement).includes(slot)) {
    return no(
      `It has no "${slot}". It takes ${slotsOf(improvement).join(", ")}.`,
    );
  }
  const isThere = (p: { slot: PictureSlot; still: boolean }) =>
    p.slot === slot && p.still === still;
  const replaced = improvement.pictures.filter(isThere).map((p) => p.id);
  const used = held
    .filter((p) => !replaced.includes(p._id))
    .reduce((sum, p) => sum + p.size, 0);
  const over = used + bytes.length - MAX_ACCOUNT;
  if (over > 0) {
    const others = held.filter((p) => p.improvementId !== improvementId);
    const from = roomFrom(others, await ownersOf(userId, others), over);
    if (!from) {
      return no(`The pictures of this account fill their ${inMb(MAX_ACCOUNT)}.`);
    }
    await clear(userId, others, from);
  }

  const id = oid();
  const { type, w, h } = found;
  const size = bytes.length;
  const createdAt = new Date().toISOString();
  // The bytes first: a picture on the page always has something to show.
  await addPicture({
    _id: id,
    userId,
    improvementId,
    type,
    size,
    bytes,
    createdAt,
  });
  let gone: string[] = [];
  let taken = false;
  await changeImprovement(userId, improvementId, (now) => {
    taken = now !== null && takesPicture(now, slot, still);
    if (!now || !taken) return null;
    gone = now.pictures.filter(isThere).map((p) => p.id);
    return {
      ...now,
      pictures: [
        ...now.pictures.filter((p) => !isThere(p)),
        { id, slot, still, w, h, bytes: size },
      ],
    };
  });
  await deletePictures(userId, taken ? gone : [id]);
  if (taken) return { ok: true, id };
  return no(
    slot === "after"
      ? "It is not built yet. Report it built first."
      : "The user answered this one, so its pictures stay as they are.",
  );
}

/** Old pictures go: they would be in every backup for good. */
export async function dropOldPictures(userId: string): Promise<void> {
  const held = await listPictures(userId);
  if (!held.length) return;
  const old = tooOld(
    held,
    await ownersOf(userId, held),
    new Date().toISOString(),
  );
  await clear(userId, held, old.clear);
  await deletePictures(userId, old.drop);
}

/** The same for everybody who has some. */
export async function dropAllOldPictures(): Promise<void> {
  for (const userId of await usersWithPictures()) {
    // One account's trouble is not everybody's. The next pass tries again.
    await dropOldPictures(userId).catch(() => {});
  }
}
