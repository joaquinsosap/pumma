// The improvements in words. Pure, so what the list promises is under test.
import type { Shown } from "@/lib/improvements/view";

const SIZES = {
  small: "Small change",
  medium: "Medium change",
  big: "Big change",
} as const;
export const sizeSaid = (size: Shown["size"]) => (size ? SIZES[size] : null);

const quoted = (words: string) => `“${words}”`;

/** What they answered, for the list of what gets built. */
export function answerSaid(
  i: Pick<
    Shown,
    "state" | "pick" | "options" | "words" | "saidIn" | "again"
  >,
): string {
  if (i.state === "refused") return "Turned down. It won’t be offered again.";
  if (i.again) return `To fix: ${quoted(i.words)}`;
  const picked =
    i.pick === null ? null : (i.options[i.pick]?.name ?? "Yes, as shown");
  if (!i.words) return picked ?? "";
  const how = i.saidIn === "chat" ? "You said in a chat" : "You said";
  return [picked, `${how}: ${quoted(i.words)}`].filter(Boolean).join(". ");
}

/** How something built stands, for the line beside it. */
export const releaseSaid = {
  live: "Live now",
  next: "In your next release",
} as const;
