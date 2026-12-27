// What a phone sends and what it gets back. The phone runs an Apple Shortcut,
// which can't see a status code and stops at one it does not like, so every
// answer is a 200 and says inside what happened.
import "server-only";

/** Room for a long text, whatever its letters take. */
const MAX_BODY = 200_000;

/**
 * What the shortcut does next:
 * - choose: it is saved, show the list
 * - done: say it, nothing left to do
 * - no: not saved, say why and copy it
 */
export type PhoneState = "choose" | "done" | "no";

export function answerPhone(
  state: PhoneState,
  body: { say: string } & Record<string, unknown>,
): Response {
  const ok = state === "choose" || state === "done";
  return Response.json(
    { ok, state, ...body },
    { headers: { "Cache-Control": "no-store" } },
  );
}

/** A body read no further than `MAX_BODY`, whatever its header says. Null when it is longer. */
export async function smallBody(req: Request): Promise<Buffer<ArrayBuffer> | null> {
  if (Number(req.headers.get("content-length")) > MAX_BODY) return null;
  const reader = req.body?.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BODY) {
      await reader.cancel();
      return null;
    }
    parts.push(value);
  }
  return Buffer.concat(parts);
}

/** The body as fields, whatever was sent. The code is in it because an address ends up in logs and a body does not. */
export async function phoneBody(
  req: Request,
): Promise<Record<string, unknown> | null> {
  const bytes = await smallBody(req);
  if (!bytes) return null;
  try {
    const body: unknown = JSON.parse(bytes.toString("utf8"));
    return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** A field as text. Shortcuts sends an empty one as null. */
export const textOf = (value: unknown): string =>
  typeof value === "string" ? value : "";

/** Whether a link is this site's own Settings page: the "try it" step shares that. */
export function isOwnSettings(req: Request, link: string | null): boolean {
  if (!link) return false;
  const url = new URL(link);
  const hosts = [req.headers.get("x-forwarded-host"), req.headers.get("host")];
  return hosts.includes(url.host) && /^\/settings\/?$/.test(url.pathname);
}
