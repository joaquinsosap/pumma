// A phone's code, as pure rules. It is one line to copy: where this PUMMA is,
// and a key that only adds things to it.

import { isLinkToken } from "@/lib/link-token";

/** Codes one account can have. */
export const MAX_PHONES = 10;
/** A code nobody used is taken off after this many days, when the next one is made. */
export const UNUSED_DAYS = 30;

/** The key in a pasted code, which is "https://pumma.app#key". Null when there is none. */
export function tokenIn(code: unknown): string | null {
  if (typeof code !== "string" || code.length > 500) return null;
  const token = code.trim().split("#").at(-1) ?? "";
  return isLinkToken(token) ? token : null;
}

/** What a phone is called in the list, by the browser its code was made in: "iPhone", then "iPhone 2". */
export function phoneName(userAgent: string, taken: string[]): string {
  const name = /iPad/.test(userAgent)
    ? "iPad"
    : /iPhone/.test(userAgent)
      ? "iPhone"
      : "Phone";
  let next = name;
  for (let n = 2; taken.includes(next); n++) next = `${name} ${n}`;
  return next;
}
