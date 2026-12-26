// The way in for pictures. A helper can't put a file in a tool call, so it gets
// a key and sends each one with it over plain HTTP. A key opens the pictures of
// the improvements it was made for, in one account, for a quarter of an hour.
// Only its fingerprint is stored.
import "server-only";
import { fingerprint, isLinkToken, newLinkToken } from "@/lib/link-token";

export const UPLOAD_MINUTES = 15;
const TTL_MS = UPLOAD_MINUTES * 60_000;
const COLLECTION = "mcpConfirm";
/** Tells these rows from a delete waiting for its yes, which are kept there too. */
const ENTITY = "improvement-pictures";

/** What a key opens, and the connection it was given to. */
export type Grant = {
  userId: string;
  clientId: string;
  improvementIds: string[];
};

/** In-process stand-in for memory mode. */
const memory = new Map<string, Grant & { at: number }>();

export async function newUploadKey(grant: Grant): Promise<string> {
  const { userId, clientId, improvementIds } = grant;
  const key = newLinkToken();
  const handle = fingerprint(key);
  const at = Date.now();
  if (process.env.DATA_SOURCE !== "mongodb") {
    memory.set(handle, { userId, clientId, improvementIds, at });
    return key;
  }
  const { getDb } = await import("@/lib/mongodb");
  await (await getDb()).collection(COLLECTION).insertOne({
    handle,
    userId,
    clientId,
    entity: ENTITY,
    entityId: "",
    improvementIds,
    at: new Date(at),
  });
  return key;
}

/** What a key opens, or null for one that is unknown or over. */
export async function openUploadKey(key: string): Promise<Grant | null> {
  if (!isLinkToken(key)) return null;
  const handle = fingerprint(key);
  const isOver = (at: number) => Date.now() - at > TTL_MS;
  if (process.env.DATA_SOURCE !== "mongodb") {
    const row = memory.get(handle);
    if (!row || isOver(row.at)) return null;
    const { userId, clientId, improvementIds } = row;
    return { userId, clientId, improvementIds };
  }
  const { getDb } = await import("@/lib/mongodb");
  const row = await (await getDb())
    .collection(COLLECTION)
    .findOne({ handle, entity: ENTITY });
  // The database clears old ones by itself, up to a minute late.
  if (!row || !(row.at instanceof Date) || isOver(row.at.getTime())) return null;
  return {
    userId: String(row.userId),
    clientId: String(row.clientId),
    improvementIds: (row.improvementIds as unknown[]).map(String),
  };
}
