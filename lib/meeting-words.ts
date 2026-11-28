/**
 * Words that hide a subscribed calendar's meeting, set in Settings, Calendars.
 *
 * A meeting is hidden when its title contains one of them, ignoring case,
 * accents and extra spaces: "lunch" hides "Team Lunch" and "Almuerzo" would
 * need its own word. Only meetings mirrored from a feed: your own meetings are
 * yours, and hiding them by a word you typed for somebody else's calendar would
 * be a surprise. Plain rules with no imports, so the client can show the same
 * list it saves.
 */

export const MAX_MEETING_WORDS = 30;
export const MAX_MEETING_WORD_LENGTH = 60;

/** One spelling for comparing: no accents, lower case, single spaces. */
function fold(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The list as stored: trimmed, single-spaced, each word once whatever its
 * case, at most MAX_MEETING_WORDS of at most MAX_MEETING_WORD_LENGTH
 * characters. Anything that is not a list of strings reads as empty.
 */
export function normalizeMeetingWords(words: unknown): string[] {
  if (!Array.isArray(words)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const word of words) {
    if (typeof word !== "string") continue;
    const clean = word
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, MAX_MEETING_WORD_LENGTH)
      .trim();
    const key = fold(clean);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length === MAX_MEETING_WORDS) break;
  }
  return out;
}

/** Whether a meeting with this title is hidden by any of the words. */
export function meetingHidden(title: string, words: string[]): boolean {
  if (!words.length) return false;
  const t = fold(title);
  return words.some((w) => {
    const f = fold(w);
    return f !== "" && t.includes(f);
  });
}
