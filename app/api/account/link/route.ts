import { NextResponse } from "next/server";
import { z } from "zod";
import { lookAtAccountLink } from "@/lib/given/give-server";
import { sameSite } from "@/lib/same-site";

export const dynamic = "force-dynamic";

const asked = z.object({ token: z.string().max(200) });

/**
 * What the link into a given account opens, for the page that asks for a
 * password.
 *
 * Asked before anybody can sign in, so it needs no session: holding the link is
 * what lets somebody see this much. The token comes in the body, because an
 * address ends up in logs and a body does not.
 */
export async function POST(req: Request) {
  if (!sameSite(req)) {
    return NextResponse.json({ error: "Not from here" }, { status: 403 });
  }
  const body = asked.safeParse(await req.json().catch(() => null));
  const account = body.success
    ? await lookAtAccountLink(body.data.token)
    : null;
  return NextResponse.json(
    { account },
    { headers: { "Cache-Control": "no-store" } },
  );
}
