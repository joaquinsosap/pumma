"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUserId } from "@/lib/auth/session";
import { changeImprovement } from "@/lib/db/improvements";
import { asSeen, pressed } from "@/lib/improvements/rules";
import { MAX_OPTIONS } from "@/lib/schemas/improvement";
import type { ActionResult } from "@/lib/types";
import { entityId, refusal } from "@/lib/validation";

const words = z.string().trim().min(1).max(500);
const pressSchema = z.object({
  id: entityId,
  /** What was on the screen: see `asSeen`. */
  seen: z.string().min(1).max(2_000),
  press: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("pick"),
      option: z
        .number()
        .int()
        .min(0)
        .max(MAX_OPTIONS - 1),
    }),
    z.object({ kind: z.literal("words"), words }),
    z.object({ kind: z.literal("refuse") }),
    z.object({ kind: z.literal("undo") }),
    z.object({ kind: z.literal("good") }),
    z.object({ kind: z.literal("fix"), words }),
  ]),
});

/** An answer about something offered in The Daily. It only writes the answer down: whoever builds it reads it from there. */
export async function pressImprovement(
  input: z.infer<typeof pressSchema>,
): Promise<ActionResult> {
  const parsed = pressSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: refusal(parsed.error) };
  const { id, seen, press } = parsed.data;
  const userId = await requireUserId();

  let refused: string | null = null;
  await changeImprovement(userId, id, (i) => {
    const next = !i
      ? "This one is no longer here."
      : asSeen(i) !== seen
        ? "This one changed while you had it open. Look at it again."
        : pressed(i, press, new Date().toISOString());
    refused = typeof next === "string" ? next : null;
    return typeof next === "string" ? null : next;
  });
  // Also after a refusal: the page then shows why it was one.
  revalidatePath("/", "layout");
  return refused === null ? { ok: true } : { ok: false, error: refused };
}
