import "server-only";
import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { requireUserId } from "@/lib/auth/session";

// Browser preference only. No email, account id or work in the cookie.
export async function dailyCookie() {
  const account = createHash("sha256")
    .update(await requireUserId())
    .digest("hex")
    .slice(0, 16);
  const name = "pumma-daily-" + account;
  return { name, last: (await cookies()).get(name)?.value };
}
