"use server";

// Letting people into a project and out of it, as the screens ask for it. The
// work and every rule are in lib/sharing/people-server.ts. No tool an
// assistant can call reaches any of these: sharing is a click of the user's.

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUserId } from "@/lib/auth/session";
import type { ProjectInvite } from "@/lib/schemas";
import {
  cancelInvite,
  joinProject,
  leaveProject,
  makeInvite,
  removePerson,
  setJoinedSide,
  setNotesShared,
  setPersonRole,
} from "@/lib/sharing/people-server";
import type { ActionResult } from "@/lib/types";
import { entityId } from "@/lib/validation";

const role = z.enum(["viewer", "editor"]);
const side = z.enum(["personal", "work", "both"]);

const INVALID = { ok: false as const, error: "Invalid input" };
/** The person or the project went between the page and the click. */
const CHANGED = {
  ok: false as const,
  error: "That changed since this page was drawn. Try again.",
};

function done(worked: boolean): ActionResult {
  // Drawn again either way: a page that asked for something gone is out of date.
  revalidatePath("/", "layout");
  return worked ? { ok: true } : CHANGED;
}

/** A link for one person. `token` goes in the address after the "#", and is never shown again. */
export async function makeInviteAction(input: {
  projectId: string;
  role: ProjectInvite["role"];
}): Promise<ActionResult<{ token: string; expiresAt: string }>> {
  const parsed = z.object({ projectId: entityId, role }).safeParse(input);
  if (!parsed.success) return INVALID;
  const userId = await requireUserId();
  const res = await makeInvite(userId, parsed.data.projectId, parsed.data.role);
  if (!res.ok) return res;
  revalidatePath("/", "layout");
  return {
    ok: true,
    data: { token: res.token, expiresAt: res.invite.expiresAt },
  };
}

export async function cancelInviteAction(id: string): Promise<ActionResult> {
  const parsed = entityId.safeParse(id);
  if (!parsed.success) return INVALID;
  return done(await cancelInvite(await requireUserId(), parsed.data));
}

export async function joinProjectAction(input: {
  token: string;
  lifeArea: "personal" | "work" | "both";
}): Promise<ActionResult<{ projectId: string; tagName: string }>> {
  const parsed = z
    .object({ token: z.string().max(200), lifeArea: side })
    .safeParse(input);
  if (!parsed.success) return INVALID;
  const userId = await requireUserId();
  const res = await joinProject(userId, parsed.data.token, parsed.data.lifeArea);
  if (!res.ok) return res;
  revalidatePath("/", "layout");
  return { ok: true, data: { projectId: res.projectId, tagName: res.tagName } };
}

export async function setPersonRoleAction(input: {
  memberId: string;
  role: ProjectInvite["role"];
}): Promise<ActionResult> {
  const parsed = z.object({ memberId: entityId, role }).safeParse(input);
  if (!parsed.success) return INVALID;
  const userId = await requireUserId();
  return done(
    await setPersonRole(userId, parsed.data.memberId, parsed.data.role),
  );
}

export async function removePersonAction(id: string): Promise<ActionResult> {
  const parsed = entityId.safeParse(id);
  if (!parsed.success) return INVALID;
  return done(await removePerson(await requireUserId(), parsed.data));
}

export async function leaveProjectAction(
  projectId: string,
): Promise<ActionResult> {
  const parsed = entityId.safeParse(projectId);
  if (!parsed.success) return INVALID;
  return done(await leaveProject(await requireUserId(), parsed.data));
}

export async function setJoinedSideAction(input: {
  projectId: string;
  lifeArea: "personal" | "work" | "both";
}): Promise<ActionResult> {
  const parsed = z
    .object({ projectId: entityId, lifeArea: side })
    .safeParse(input);
  if (!parsed.success) return INVALID;
  const userId = await requireUserId();
  return done(
    await setJoinedSide(userId, parsed.data.projectId, parsed.data.lifeArea),
  );
}

/** Each person's own switch. Turning it on shows the others that person's notes under the project's tag. */
export async function shareNotesAction(input: {
  projectId: string;
  on: boolean;
}): Promise<ActionResult> {
  const parsed = z
    .object({ projectId: entityId, on: z.boolean() })
    .safeParse(input);
  if (!parsed.success) return INVALID;
  const userId = await requireUserId();
  const res = await setNotesShared(userId, parsed.data.projectId, parsed.data.on);
  if (!res.ok) return res;
  revalidatePath("/", "layout");
  return { ok: true };
}
