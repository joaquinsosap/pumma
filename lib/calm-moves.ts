/** Where a row was drawn, from the top left of the window. */
export type Place = { left: number; top: number };

export type Row<K> = {
  /** The row itself, the same one before and after. */
  key: K;
  /** The task it shows. A list by tag shows one task in several rows. */
  task: string | null;
  place: Place;
  /** The box it sits in, when that box may move too. */
  inside: K | null;
};

export type Move<K> = {
  key: K;
  /** Glides from where it was, comes up where it now is, or fades where it stood. */
  how: "glide" | "arrive" | "leave";
  /** For a glide: how far back its old place is, less what its box glides. */
  from: Place;
};

/** Under this a row is where it was; borders and rounding move it by less. */
const STILL = 2;
const NO_WAY: Place = { left: 0, top: 0 };

/** What each row does when a change from the menu lands: the changed task fades over, the rest slide. */
export function planMoves<K>(
  before: Row<K>[],
  after: Row<K>[],
  changed: ReadonlySet<string>,
): Move<K>[] {
  const was = new Map(before.map((r) => [r.key, r]));
  const now = new Map(after.map((r) => [r.key, r]));
  const shift = (key: K | null): Place => {
    const a = key === null ? undefined : was.get(key);
    const b = key === null ? undefined : now.get(key);
    if (!a || !b) return NO_WAY;
    return {
      left: a.place.left - b.place.left,
      top: a.place.top - b.place.top,
    };
  };

  const moves: Move<K>[] = [];
  for (const row of after) {
    const isChanged = row.task !== null && changed.has(row.task);
    if (!was.has(row.key)) {
      if (isChanged) moves.push({ key: row.key, how: "arrive", from: NO_WAY });
      continue;
    }
    const own = shift(row.key);
    const box = shift(row.inside);
    const from = { left: own.left - box.left, top: own.top - box.top };
    if (Math.abs(from.left) < STILL && Math.abs(from.top) < STILL) continue;
    moves.push(
      isChanged
        ? { key: row.key, how: "arrive", from: NO_WAY }
        : { key: row.key, how: "glide", from },
    );
  }
  for (const row of before) {
    if (row.task !== null && changed.has(row.task) && !now.has(row.key)) {
      moves.push({ key: row.key, how: "leave", from: NO_WAY });
    }
  }
  return moves;
}

/** The list as it stood: the same rows in the same order, each with its newest words. */
export function inPlace<T extends { id: string }>(before: T[], list: T[]): T[] {
  const newest = new Map(list.map((t) => [t.id, t]));
  return before.map((old) => newest.get(old.id) ?? old);
}
