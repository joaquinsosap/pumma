"use server";

// The phones that share into PUMMA, and the page an Android phone lands on.
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { requireAccess, requireUserId } from "@/lib/auth/session";
import { SHARE_TEXT_MAX } from "@/lib/share/link";
import { MAX_PHONES } from "@/lib/share/keys";
import { addPhone, removePhone, type SharePhone } from "@/lib/share/phone-server";
import { placeShare, saveShare } from "@/lib/share/save-server";
import type { ActionResult } from "@/lib/types";
import { entityId } from "@/lib/validation";

export async function addPhoneAction(): Promise<
  ActionResult<{ phone: SharePhone; token: string }>
> {
  const userId = await requireUserId();
  if ((await requireAccess()) === "demo") {
    return { ok: false, error: "A demo has no phone to connect." };
  }
  const agent = (await headers()).get("user-agent") ?? "";
  const made = await addPhone(userId, agent);
  if (!made) {
    return {
      ok: false,
      error: `You have ${MAX_PHONES} phones connected. Turn one off first.`,
    };
  }
  revalidatePath("/settings");
  return { ok: true, data: made };
}

export async function removePhoneAction(id: string): Promise<ActionResult> {
  const parsed = entityId.safeParse(id);
  if (!parsed.success) return { ok: false, error: "Invalid input" };
  const userId = await requireUserId();
  await removePhone(userId, parsed.data);
  revalidatePath("/settings");
  return { ok: true };
}

const sharedSchema = z.object({
  text: z.string().max(SHARE_TEXT_MAX * 2),
  /** The rows picked, as the phone's list names them. */
  picks: z.array(z.string().max(200)).max(50),
  words: z.string().max(5_000),
});

/** Saves what was handed to the share page, with what was picked there. One press does both. */
export async function saveSharedAction(
  input: z.infer<typeof sharedSchema>,
): Promise<ActionResult<{ say: string }>> {
  const parsed = sharedSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That is too long to keep." };
  const { text, picks, words } = parsed.data;
  const userId = await requireUserId();
  const saved = await saveShare(userId, { text, from: "Android" });
  if (!saved.ok) return { ok: false, error: saved.say };
  let say = saved.again ? saved.say : "Saved in PUMMA.";
  if (picks.length || words.trim()) {
    const placed = await placeShare(userId, { id: saved.id, picks, words });
    if (!placed.ok) {
      return { ok: false, error: `It is saved, but without that. ${placed.say}` };
    }
    say = placed.say;
  }
  revalidatePath("/", "layout");
  return { ok: true, data: { say } };
}
