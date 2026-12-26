/** Taken off on purpose: this task has no day, whatever the page or the setting would give it. */
export const NO_DAY = "none";

/** The day the capture bar shows and saves: a typed one, else the picked one, else the page's own. */
export function dayToSave(day: {
  typed: string | null;
  /** A day, `NO_DAY`, or null when nothing was picked. */
  picked: string | null;
  /** Days of work were typed: only a day picked on top of them counts. */
  planned: boolean;
  byDefault: string | null;
}): string | null {
  if (day.typed) return day.typed;
  if (day.picked === NO_DAY) return null;
  return day.picked ?? (day.planned ? null : day.byDefault);
}

/** What a tap on a day picks: the day that is on comes off. */
export const tapDay = (tapped: string | null, on: string | null): string =>
  tapped === null || tapped === on ? NO_DAY : tapped;
