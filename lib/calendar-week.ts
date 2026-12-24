// The week behind the calendar's week view. Pure, on plain YYYY-MM-DD strings.

/** Where this device remembers month or week. A cookie, so the server draws the right one on a reload. */
export const CALENDAR_WEEK_COOKIE = "pumma-calendar-week";

export function calendarWeekCookie(weekly: boolean): string {
  return `${CALENDAR_WEEK_COOKIE}=${weekly ? 1 : 0}; path=/; max-age=31536000; SameSite=Lax`;
}

/** What a page's cookies say, or null when nothing was chosen on this device yet. */
export function weeklyFromCookies(cookies: string): boolean | null {
  const value = cookies.match(
    new RegExp(`(?:^|;\\s*)${CALENDAR_WEEK_COOKIE}=([^;]*)`),
  )?.[1];
  return value === undefined ? null : value === "1";
}

/** Monday to Sunday around a day, moved by whole weeks. */
export function calendarWeek(day: string, offset = 0) {
  const [year, month, date] = day.split("-").map(Number);
  const start = new Date(Date.UTC(year, month - 1, date));
  start.setUTCDate(
    start.getUTCDate() - ((start.getUTCDay() + 6) % 7) + offset * 7,
  );
  const days = Array.from({ length: 7 }, (_, index) => {
    const at = new Date(start);
    at.setUTCDate(start.getUTCDate() + index);
    return { ds: at.toISOString().slice(0, 10), day: at.getUTCDate() };
  });
  const name = (ds: string, options: Intl.DateTimeFormatOptions) =>
    new Date(`${ds}T00:00:00Z`).toLocaleDateString("en-US", {
      timeZone: "UTC",
      ...options,
    });
  const first = days[0].ds;
  const last = days[6].ds;
  const sameMonth = first.slice(0, 7) === last.slice(0, 7);
  const label = `${name(first, { month: "short", day: "numeric" })} to ${name(
    last,
    sameMonth ? { day: "numeric" } : { month: "short", day: "numeric" },
  )}, ${last.slice(0, 4)}`;
  return { label, days };
}

/** How many months from today's a day is, which is where the month grid stands. */
export function monthsFrom(today: string, day: string): number {
  const [y1, m1] = today.split("-").map(Number);
  const [y2, m2] = day.split("-").map(Number);
  return (y2 - y1) * 12 + (m2 - m1);
}

const DAY_MINS = 24 * 60;
/** Anything shorter is drawn this long, or its name would not fit. */
const SHORTEST = 30;

/**
 * Where something stands in its day, in minutes. Null without a clock time:
 * an all-day event belongs above the hours. What runs past midnight is cut
 * there, and what starts just before it still gets room for its name.
 */
export function placeInDay(
  time: string,
  durationMins: number,
): { start: number; end: number } | null {
  const [, hours, mins] = /^(\d{1,2}):(\d{2})/.exec(time) ?? [];
  if (!hours) return null;
  const start = Math.min(
    Number(hours) * 60 + Number(mins),
    DAY_MINS - SHORTEST,
  );
  return {
    start,
    end: Math.min(start + Math.max(SHORTEST, durationMins || 0), DAY_MINS),
  };
}

/** Side by side places for things that overlap: each gets its lane and how many share the row. */
export function lanes<T extends { start: number; end: number }>(items: T[]) {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end);
  const out: { item: T; lane: number; of: number }[] = [];
  let group: typeof out = [];
  let groupEnd = -1;
  const close = () => {
    const of = Math.max(0, ...group.map((g) => g.lane)) + 1;
    for (const g of group) g.of = of;
    out.push(...group);
    group = [];
  };
  for (const item of sorted) {
    if (group.length && item.start >= groupEnd) close();
    const taken = new Set(
      group.filter((g) => g.item.end > item.start).map((g) => g.lane),
    );
    let lane = 0;
    while (taken.has(lane)) lane++;
    group.push({ item, lane, of: 1 });
    groupEnd = Math.max(group.length === 1 ? item.end : groupEnd, item.end);
  }
  if (group.length) close();
  return out;
}
