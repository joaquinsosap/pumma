import { dailyCookie } from "@/lib/daily-cookie";
import { dailyReport } from "@/lib/daily";
import { loadAgendaPageData } from "@/lib/page-data";
import { meetingsOnDay } from "@/lib/meetings";
import { Daily } from "@/components/daily/Daily";

export default async function DailyPage({
  searchParams,
}: {
  searchParams: Promise<{ life?: string }>;
}) {
  const [data, cookie] = await Promise.all([
    loadAgendaPageData(searchParams),
    dailyCookie(),
  ]);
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
