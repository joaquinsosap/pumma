// The meeting words sealed at rest, the way the Jira status map is.
import "server-only";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { normalizeMeetingWords } from "@/lib/meeting-words";

/**
 * The words as stored: sealed, or null when there are none.
 *
 * Sealed because a word picked to hide a meeting names it ("Therapy", a
 * client's name), which is content for the same reason a calendar's label is.
 */
export function sealMeetingWords(words: string[]): string | null {
  const clean = normalizeMeetingWords(words);
  return clean.length ? encryptSecret(JSON.stringify(clean)) : null;
}

/** The words back from the stored value. Empty when there are none or it cannot be read. */
export function openMeetingWords(sealed: string | null | undefined): string[] {
  if (!sealed) return [];
  const raw = decryptSecret(sealed);
  if (!raw) return [];
  try {
    return normalizeMeetingWords(JSON.parse(raw));
  } catch {
    return [];
  }
}
