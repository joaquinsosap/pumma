import { NextResponse } from "next/server";
import { apiUserId } from "@/lib/auth/api-user";
import { sharedMark } from "@/lib/sharing/mark-server";

export const dynamic = "force-dynamic";

/**
 * Whether anything shared changed since the page was drawn: one short mark,
 * to compare with the one the page carries.
 *
 * A route, not a server action, because an open page keeps asking.
 * An action that renews the session cookie makes Next send the whole page
 * back, and actions run one at a time, so a save would wait behind it.
 */
export async function GET(req: Request) {
  const who = await apiUserId(req);
  if (!who.ok) return who.response;
  return NextResponse.json(
    { mark: await sharedMark(who.userId) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
