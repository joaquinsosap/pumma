"use server";

// The accounts an owner gives, as Settings asks for them. The work and every
// rule are in lib/given/give-server.ts. Each of these asks who is signed in
// again, and no tool an assistant can call reaches any of them.

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getOwnerNow } from "@/lib/auth/owner";
import {
  endAccess,
  giveAccount,
  newAccountLink,
  openAgain,
  removeUnopened,
  switchOn,
} from "@/lib/given/give-server";
import type { ActionResult } from "@/lib/types";
import { entityId, refusal } from "@/lib/validation";

type Link = { token: string; expiresAt: string };

const NOT_YOURS = {
  ok: false as const,
  error: "Only the owner of this PUMMA can do that.",
};
/** The account changed between the page and the click. */
const CHANGED = {
  ok: false as const,
  error: "That changed since this page was drawn. Try again.",
};

const address = z.string().trim().toLowerCase().max(254).email();
const person = z.object({
  name: z.string().trim().min(1).max(64),
  email: address,
});

/** An address that is not one says so. "Invalid input" would leave you looking for the reason. */
function invalid(error: z.ZodError) {
  const badAddress = error.issues.some((i) => i.code === "invalid_string");
  return {
    ok: false as const,
    error: badAddress ? "That is not an email address." : refusal(error),
  };
}

/** `link` is null when the address has an account already: nothing was changed, and the owner is asked first. */
export async function giveAccountAction(input: {
  name: string;
  email: string;
}): Promise<ActionResult<{ link: Link | null }>> {
  const parsed = person.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const owner = await getOwnerNow();
  if (!owner) return NOT_YOURS;
  const res = await giveAccount(owner, parsed.data);
  if (!res.ok) return res;
  if (res.exists) return { ok: true, data: { link: null } };
  revalidatePath("/", "layout");
  return { ok: true, data: { link: res.link } };
}

export async function switchOnAction(email: string): Promise<ActionResult> {
  const parsed = address.safeParse(email);
  if (!parsed.success) return invalid(parsed.error);
  const owner = await getOwnerNow();
  if (!owner) return NOT_YOURS;
  const res = await switchOn(owner, parsed.data);
  if (!res.ok) return res;
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function newAccountLinkAction(
  id: string,
): Promise<ActionResult<{ link: Link }>> {
  const parsed = entityId.safeParse(id);
  if (!parsed.success) return CHANGED;
  if (!(await getOwnerNow())) return NOT_YOURS;
  const res = await newAccountLink(parsed.data);
  return res.ok ? { ok: true, data: { link: res.link } } : res;
}

/** One change to one account, by an owner. */
async function change(
  id: string,
  run: (id: string) => Promise<boolean>,
): Promise<ActionResult> {
  const parsed = entityId.safeParse(id);
  if (!parsed.success) return CHANGED;
  if (!(await getOwnerNow())) return NOT_YOURS;
  const worked = await run(parsed.data);
  // Drawn again either way: a list that asked for something gone is out of date.
  revalidatePath("/", "layout");
  return worked ? { ok: true } : CHANGED;
}

export async function endAccessAction(id: string): Promise<ActionResult> {
  return change(id, endAccess);
}

export async function giveBackAction(id: string): Promise<ActionResult> {
  return change(id, openAgain);
}

export async function removeUnopenedAction(id: string): Promise<ActionResult> {
  return change(id, removeUnopened);
}
