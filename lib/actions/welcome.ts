"use server";

import { z } from "zod";
import { signInHere } from "@/lib/auth/sign-ins";
import { openAccount } from "@/lib/given/give-server";
import type { ActionResult } from "@/lib/types";

const asked = z.object({
  token: z.string().max(200),
  // Longer than any password may be, so the rule that knows the limit is the one to say so.
  password: z.string().max(1_000),
});

/** Open an account somebody was given, with the password they picked, and sign them in. It needs no session: holding the link is what lets them. */
export async function openAccountAction(input: {
  token: string;
  password: string;
}): Promise<ActionResult> {
  const parsed = asked.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid input" };
  const res = await openAccount(parsed.data.token, parsed.data.password);
  if (!res.ok) return res;
  await signInHere(res.email, parsed.data.password);
  return { ok: true };
}
