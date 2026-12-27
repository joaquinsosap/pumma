import { revalidatePath } from "next/cache";
import { findLink } from "@/lib/share/link";
import {
  answerPhone,
  isOwnSettings,
  phoneBody,
  textOf,
} from "@/lib/share/phone-request";
import { phoneAsking } from "@/lib/share/phone-server";
import { saveShare } from "@/lib/share/save-server";

export const dynamic = "force-dynamic";

/**
 * Something shared from a phone. It has no cookie: the code it was set up with
 * says whose it is, and is checked here (see middleware.ts).
 * `text` is what the app handed over, untouched.
 */
export async function POST(req: Request) {
  const body = await phoneBody(req);
  if (!body) return answerPhone("no", { say: "That is too long to keep." });
  const phone = await phoneAsking(req, body.code);
  if (!phone.ok) return answerPhone("no", { say: phone.say });
  const { userId, name: from } = phone;

  const text = textOf(body.text);
  if (isOwnSettings(req, findLink(text).url)) {
    return answerPhone("done", { say: "It works. This phone is connected to PUMMA." });
  }
  const saved = await saveShare(userId, { text, from });
  if (!saved.ok) return answerPhone("no", { say: saved.say });
  revalidatePath("/", "layout");
  const { id, again, say, rows, all } = saved;
  return answerPhone("choose", { id, again, say, rows, all });
}
