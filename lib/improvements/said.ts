// The improvements in words. Pure, so what the list promises is under test.
import { LETTERS, type Press } from "@/lib/improvements/rules";
import type { Improvement } from "@/lib/schemas/improvement";

const SIZES = {
  small: "Small change",
  medium: "Medium change",
  big: "Big change",
} as const;
export const sizeSaid = (size: Improvement["size"]) => (size ? SIZES[size] : null);

const quoted = (words: string) => `“${words}”`;

/** What they answered, for the list of what gets built. */
export function answerSaid(
  i: Pick<
    Improvement,
    "state" | "pick" | "options" | "words" | "saidIn" | "again"
  >,
): string {
  if (i.state === "refused") return "It won’t be suggested again.";
  if (i.again) return `To fix: ${quoted(i.words)}`;
  const picked =
    i.pick === null ? null : (i.options[i.pick]?.name ?? "Yes, as shown");
  if (!i.words) return picked ?? "";
  const how = i.saidIn === "chat" ? "You said in a chat" : "You said";
  return [picked, `${how}: ${quoted(i.words)}`].filter(Boolean).join(". ");
}

/** What came of a press, once it is saved. */
export function pressSaid(
  i: Pick<Improvement, "options">,
  press: Press,
): string {
  switch (press.kind) {
    case "pick":
      return `${i.options.length ? LETTERS[press.option] : "It"} goes on tonight’s list`;
    case "words":
      return "Sent. Tonight’s run builds it your way.";
    case "refuse":
      return "Turned down";
    case "good":
      return "Marked as good";
    case "fix":
      return "Sent. The next run fixes it first.";
    case "undo":
      return "Your answer is taken back";
  }
}

/** How something built stands, for the line beside it. */
export const releaseSaid = {
  live: "Live",
  next: "Ready for your next release",
} as const;
