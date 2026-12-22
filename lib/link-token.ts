// A link that lets somebody in. It holds 32 random bytes after the "#" of its
// address, which no server ever sees in a log, and only their fingerprint is
// stored, so a copy of the database opens nothing.
import "server-only";
import { createHash, randomBytes } from "node:crypto";

/** What a token looks like, so nothing else is ever looked up. */
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

export const newLinkToken = () => randomBytes(32).toString("base64url");
export const isLinkToken = (text: string) => TOKEN.test(text);
export const fingerprint = (text: string) =>
  createHash("sha256").update(text).digest("hex");
