import { NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/auth/session";
import { listPhones } from "@/lib/share/phone-server";

export const dynamic = "force-dynamic";

/** The connected phones, for the Settings page that waits for a new one's first share. A route, because a timer asks it. */
export async function GET() {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ phones: [] }, { status: 401 });
  return NextResponse.json(
    { phones: await listPhones(userId) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
