import { NextResponse } from "next/server";
import { z } from "zod";
import { sameSite } from "@/lib/same-site";
import { lookAtInvite } from "@/lib/sharing/people-server";

export const dynamic = "force-dynamic";

const asked = z.object({ token: z.string().max(200) });

/**
 * What an invite link opens, for the page that asks whether to join.
 *
 * Asked before signing in, so it needs no session: holding the link is what
 * lets somebody see this much. The token comes in the body, because an address
 * ends up in logs and a body does not.
 */
export async function POST(req: Request) {
  if (!sameSite(req)) {
    return NextResponse.json({ error: "Not from here" }, { status: 403 });
  }
  const body = asked.safeParse(await req.json().catch(() => null));
  const invite = body.success ? await lookAtInvite(body.data.token) : null;
  return NextResponse.json(
    { invite },
    { headers: { "Cache-Control": "no-store" } },
  );
}
