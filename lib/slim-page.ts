// The pages that take the whole window: the thin menu at any width, and a bar of one line until somebody writes.

/** The project a path is the own page of, or null. */
export function projectOnPath(pathname: string): string | null {
  return /^\/projects\/([^/]+)\/?$/.exec(pathname)?.[1] ?? null;
}

export function isSlimPage(pathname: string): boolean {
  return pathname === "/daily" || projectOnPath(pathname) !== null;
}
