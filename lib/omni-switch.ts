import type { OmniType } from "@/lib/types";

/** What the capture bar is doing: filing something, or asking the assistant. */
export type OmniMode = "capture" | "assistant";

/** What holding Tab steps through, in order; the assistant keeps its own button and #ask. */
export const OMNI_SWITCH_ORDER: readonly OmniType[] = [
  "task",
  "habit",
  "goal",
  "note",
];

/**
 * The kind one step of a Tab hold lands on, from where the bar stands. From
 * the assistant, forwards is the first kind and backwards (Shift) the last.
 */
export function nextOmniKind(
  mode: OmniMode,
  type: OmniType,
  direction: 1 | -1,
): OmniType {
  const n = OMNI_SWITCH_ORDER.length;
  if (mode === "assistant") {
    return direction === 1 ? OMNI_SWITCH_ORDER[0] : OMNI_SWITCH_ORDER[n - 1];
  }
  const at = Math.max(0, OMNI_SWITCH_ORDER.indexOf(type));
  return OMNI_SWITCH_ORDER[(at + direction + n) % n];
}
