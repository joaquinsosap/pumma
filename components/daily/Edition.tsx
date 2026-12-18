import { dailyReport } from "@/lib/daily";
import { meetingsOnDay } from "@/lib/meetings";
import type { AgendaData } from "@/lib/data";
import { Daily } from "./Daily";

export function Edition({
  data,
  cookie,
}: {
  data: AgendaData;
  cookie: { name: string; last?: string };
}) {
  const { today, timezone, lifeView } = data;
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
      life={lifeView}
      timezone={timezone}
      cookieName={cookie.name}
      auto={cookie.last !== "off"}
    />
  );
}
