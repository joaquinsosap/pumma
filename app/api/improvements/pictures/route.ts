import { recordMcpCall } from "@/lib/db/mcp-audit";
import { improvementId } from "@/lib/improvements/id";
import { MAX_PICTURE } from "@/lib/improvements/pictures";
import { keepPicture, TOO_BIG } from "@/lib/improvements/pictures-server";
import { openUploadKey } from "@/lib/improvements/upload-key";
import { mcpAvailable } from "@/lib/mcp/config";
import {
  McpAccessError,
  resolveMcpCaller,
  type McpCaller,
} from "@/lib/mcp/context";
import { assertMcpAllowed, McpPolicyError } from "@/lib/mcp/policy";
import { PICTURE_SLOTS } from "@/lib/schemas/improvement";

export const dynamic = "force-dynamic";

const answer = (status: number, body: { ok: boolean; error?: string }) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const no = (status: number, error: string) =>
  answer(status, { ok: false, error });

/** The body, or null once it is over the limit: what somebody sends is counted, whatever they said it would be. */
async function read(req: Request, max: number): Promise<Uint8Array | null> {
  if (Number(req.headers.get("content-length")) > max) return null;
  const reader = req.body?.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    parts.push(value);
  }
  return Buffer.concat(parts);
}

/**
 * A picture from a helper, for something it offered. A file does not fit in a
 * tool call, so offer_improvements hands out a key and the file comes here.
 *
 * The key says whose account it is and which improvements it is for. Everything
 * a tool call is asked is asked again, so switching helpers off stops this too.
 */
export async function POST(req: Request) {
  if (!mcpAvailable()) return no(404, "This PUMMA does not take pictures.");
  const [, key = ""] =
    /^Bearer (\S+)$/i.exec(req.headers.get("authorization") ?? "") ?? [];
  const grant = await openUploadKey(key);
  if (!grant) {
    return no(401, "That key is unknown or over. Offer it again for a new one.");
  }
  let caller: McpCaller;
  try {
    caller = await resolveMcpCaller({
      sub: grant.userId,
      client_id: grant.clientId,
    });
    assertMcpAllowed(caller.settings, "create");
  } catch (err) {
    if (err instanceof McpPolicyError) return no(403, err.message);
    if (!(err instanceof McpAccessError)) throw err;
    return no(err.code === "rate_limited" ? 429 : 403, err.message);
  }

  const { userId, clientId } = caller;
  const asked = new URL(req.url).searchParams;
  const slot = PICTURE_SLOTS.find((s) => s === asked.get("slot"));
  if (!slot) return no(400, `Name a slot: ${PICTURE_SLOTS.join(", ")}.`);
  const id = improvementId(userId, asked.get("improvement") ?? "");
  if (!grant.improvementIds.includes(id)) {
    return no(403, "That key is not for this improvement.");
  }

  const started = Date.now();
  const bytes = await read(req, MAX_PICTURE);
  const still = asked.get("still") === "1";
  const kept = bytes
    ? await keepPicture(userId, id, { slot, still }, bytes)
    : ({ ok: false, error: TOO_BIG } as const);
  await recordMcpCall({
    userId,
    clientId,
    tool: "send_picture",
    opClass: "create",
    ok: kept.ok,
    entityIds: [id],
    tookMs: Date.now() - started,
    at: new Date().toISOString(),
  });
  if (kept.ok) return answer(200, { ok: true });
  return no(bytes ? 400 : 413, kept.error);
}
