// Two people wrote in the same text box. Puts both texts together from the one
// they each started with, so nothing either of them wrote is dropped. Pure.

/** Pairs the comparison may look at before it gives up and keeps both texts whole. */
const MAX_PAIRS = 1_000_000;

/** What one person did to the old pieces: which they took out, and what they put in at each gap. Gap i is right before piece i. */
type Edit = { gone: boolean[]; put: string[][] };

/** The shortest way from the old pieces to the new ones. */
function editOf(old: string[], next: string[]): Edit {
  const gone = old.map(() => false);
  const put: string[][] = Array.from({ length: old.length + 1 }, () => []);
  // An edit is usually in one place: what is the same before and after it needs no comparing.
  let start = 0;
  while (start < Math.min(old.length, next.length) && old[start] === next[start]) {
    start++;
  }
  let oldEnd = old.length;
  let nextEnd = next.length;
  while (oldEnd > start && nextEnd > start && old[oldEnd - 1] === next[nextEnd - 1]) {
    oldEnd--;
    nextEnd--;
  }
  const rows = oldEnd - start;
  const cols = nextEnd - start;
  const width = cols + 1;
  // same[i][j]: how many pieces the rest of both have in common from here on.
  const same =
    rows * cols <= MAX_PAIRS ? new Uint32Array((rows + 1) * width) : null;
  if (same) {
    for (let i = rows - 1; i >= 0; i--) {
      for (let j = cols - 1; j >= 0; j--) {
        same[i * width + j] =
          old[start + i] === next[start + j]
            ? same[(i + 1) * width + j + 1] + 1
            : Math.max(same[(i + 1) * width + j], same[i * width + j + 1]);
      }
    }
  }
  let i = 0;
  let j = 0;
  let gap = start;
  while (i < rows || j < cols) {
    if (same && i < rows && j < cols && old[start + i] === next[start + j]) {
      i++;
      j++;
      gap = start + i;
    } else if (
      j < cols &&
      (i === rows ||
        !same ||
        same[i * width + j + 1] >= same[(i + 1) * width + j])
    ) {
      put[gap].push(next[start + j++]);
    } else {
      gone[start + i++] = true;
    }
  }
  return { gone, put };
}

const alike = (a: string[], b: string[]) =>
  a.length === b.length && a.every((piece, i) => piece === b[i]);

/** Both edits on the old pieces, theirs first where both put something in. `clash` decides when both rewrote the same single piece. */
function together(
  old: string[],
  theirs: Edit,
  mine: Edit,
  clash?: (old: string, theirs: string, mine: string) => string[],
): string[] {
  const out: string[] = [];
  for (let i = 0; i <= old.length; i++) {
    const a = theirs.put[i];
    const b = mine.put[i];
    if (alike(a, b)) out.push(...a);
    else if (
      clash &&
      a.length === 1 &&
      b.length === 1 &&
      theirs.gone[i] &&
      mine.gone[i]
    ) {
      out.push(...clash(old[i], a[0], b[0]));
    } else out.push(...a, ...b);
    if (i < old.length && !theirs.gone[i] && !mine.gone[i]) out.push(old[i]);
  }
  return out;
}

/** One line both of them changed. Changes in different places of it both go in; otherwise the line stays twice, theirs first. */
function bothInLine(old: string, theirs: string, mine: string): string[] {
  const words = (line: string) => line.split(/(\s+)/);
  const before = words(old);
  const a = editOf(before, words(theirs));
  const b = editOf(before, words(mine));
  const touches = (x: Edit, y: Edit, i: number) =>
    x.put[i].length > 0 &&
    (y.put[i].length > 0 || y.gone[i - 1] || y.gone[i]);
  const apart = a.put.every((_, i) => !touches(a, b, i) && !touches(b, a, i));
  return apart
    ? [together(before, a, b).join("")]
    : [theirs, mine].filter((line) => line.trim());
}

const plain = (text: string) => text.replace(/\r\n?/g, "\n");

/** `theirs` and `mine` in one text, both written over `old`. */
export function mergeText(old: string, theirs: string, mine: string): string {
  const lines = (text: string) => plain(text).split("\n");
  const before = lines(old);
  return together(
    before,
    editOf(before, lines(theirs)),
    editOf(before, lines(mine)),
    bothInLine,
  ).join("\n");
}

/** Whether what is stored now is one of the texts these words were written over. */
export function wasSeen(stored: string, over: string[]): boolean {
  const now = plain(stored).trim();
  return over.some((text) => plain(text).trim() === now);
}

/** Where the caret goes when the text under it changes: beside the words it was beside. */
export function caretAfter(before: string, after: string, at: number): number {
  if (after.startsWith(before.slice(0, at))) return at;
  // The most words around it that are still there, and of several copies the nearest.
  for (const reach of [80, 40, 20, 10, 5, 2, 1]) {
    const left = before.slice(Math.max(0, at - reach), at);
    const around = left + before.slice(at, at + reach);
    let nearest = -1;
    for (
      let found = after.indexOf(around);
      found >= 0;
      found = after.indexOf(around, found + 1)
    ) {
      const spot = found + left.length;
      if (nearest < 0 || Math.abs(spot - at) < Math.abs(nearest - at)) {
        nearest = spot;
      }
    }
    if (nearest >= 0) return nearest;
  }
  return Math.min(at, after.length);
}
