// Where signing in may send somebody afterwards. A list, not a rule about what
// a safe address looks like: a link to this site's own sign-in page must never
// end somewhere its sender picked.

const NEXT_PATHS = ["/join", "/share"];

/** The page asked for in `?next=`, when it is one of ours to go back to. Null for anything else. */
export function nextPath(asked: unknown): string | null {
  return NEXT_PATHS.find((path) => path === asked) ?? null;
}
