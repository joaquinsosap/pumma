// Next draws a page that comes late over whatever is open by then: go back, then on to another page while the first is still loading, and Tasks showed under the Projects address (its server patch never looks whether the page is still the one on screen, Next 15.5).
// So an answer for a page that was left waits here, and is asked for again once somebody is back there or on the way.

/** The page somebody is on, or headed to from the click on. */
let at: string | null = null;
let turns = 0;
let waiting: Array<{ path: string; go: () => void }> = [];

const pathOf = (href: string) => new URL(href, window.location.href).pathname;

function release(path: string) {
  const due = waiting.filter((one) => one.path === path);
  waiting = waiting.filter((one) => one.path !== path);
  for (const one of due) one.go();
}

function turnTo(path: string) {
  if (path !== at) {
    at = path;
    turns++;
  }
  release(path);
}

/** A link was clicked. It counts before the address moves: the click may be waiting for the very answer held here. */
export function headedTo(href: string) {
  const url = new URL(href, window.location.href);
  // Another site or a mail link leaves this page where it is.
  if (url.origin === window.location.origin) turnTo(url.pathname);
}

/** Back, forward, or the app wrote the address, which also ends a click still loading. */
export function addressTaken() {
  turnTo(pathOf(window.location.href));
}

/** Next wrote the address once a page was drawn. Not a turn: another click may be on its way by then, and its answer must not be held. */
export function pageDrawn() {
  at = pathOf(window.location.href);
  release(at);
}

/**
 * Call when a page is asked for, and call what it returns when the answer is
 * in: null when the answer still belongs on screen, or a wait that ends when
 * the page is wanted again. Only another page counts as leaving: a filter or
 * an open task in the address keeps the same one.
 */
export function watchLeaving(href: string): () => Promise<void> | null {
  const path = pathOf(href);
  const before = turns;
  return () =>
    turns === before || at === path
      ? null
      : new Promise<void>((go) => waiting.push({ path, go }));
}
