import { requireUserId } from "@/lib/auth/session";
import { dailyReport } from "@/lib/daily";
import { reviewDay, shiftDay } from "@/lib/daily-review/day";
import { loadReview } from "@/lib/daily-review/load-server";
import { loadImprovements } from "@/lib/improvements/load-server";
import { meetingsOnDay } from "@/lib/meetings";
import type { AgendaData } from "@/lib/data";
import { Daily } from "./Daily";

export async function Edition({
  data,
  cookie,
  asked,
}: {
  data: AgendaData;
  cookie: { name: string; last?: string };
  /** The day whose review the address asks for. */
  asked?: unknown;
}) {
  const { today, timezone, lifeView } = data;
  const date = reviewDay(asked, today);
  const userId = await requireUserId();
  const [review, improvements] = await Promise.all([
    loadReview(userId, date, { today, timezone, life: lifeView }),
    // An older day is read on its own.
    date === shiftDay(today, -1) ? loadImprovements(userId) : null,
  ]);
  const report = dailyReport({
    ...data,
    weekStart: data.settings?.weekStart ?? "mon",
  });
  const meetings = meetingsOnDay(data.agenda, today).map(({ item }) => ({
    id: item.id,
    title: item.title,
    time: item.time,
  }));
  return (
    <Daily
      report={report}
      meetings={meetings}
      review={review}
      asked={date === asked}
      improvements={improvements}
      life={lifeView}
      timezone={timezone}
      cookieName={cookie.name}
      auto={cookie.last !== "off"}
    />
  );
}
