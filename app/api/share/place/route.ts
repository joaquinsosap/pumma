import { revalidatePath } from "next/cache";
import { answerPhone, phoneBody, textOf } from "@/lib/share/phone-request";
import { phoneAsking } from "@/lib/share/phone-server";
import { placeShare } from "@/lib/share/save-server";
import { entityId } from "@/lib/validation";

export const dynamic = "force-dynamic";

/** The row somebody pressed after sharing, or the words they typed. It reaches things that were shared and nothing else. */
export async function POST(req: Request) {
  const body = await phoneBody(req);
  const phone = body
    ? await phoneAsking(req, body.code)
    : ({ ok: false, say: "That is too long." } as const);
  if (!body || !phone.ok) {
    return answerPhone("no", { say: `${phone.ok ? "" : phone.say} It is saved, with no tag.`.trim() });
  }
  const id = entityId.safeParse(body.id);
  if (!id.success) return answerPhone("no", { say: "That one is not in PUMMA any more." });
  const placed = await placeShare(phone.userId, {
    id: id.data,
    picks: [textOf(body.pick)],
    words: textOf(body.words),
  });
  if (placed.ok) revalidatePath("/", "layout");
  return answerPhone(placed.ok ? "done" : "no", { say: placed.say });
}
