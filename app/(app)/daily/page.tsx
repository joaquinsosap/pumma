import { dailyCookie } from "@/lib/daily-cookie";
import { loadAgendaPageData } from "@/lib/page-data";
import { Edition } from "@/components/daily/Edition";

export default async function DailyPage({
  searchParams,
}: {
  searchParams: Promise<{ life?: string; review?: string }>;
}) {
  const [data, cookie, { review }] = await Promise.all([
    loadAgendaPageData(searchParams),
    dailyCookie(),
    searchParams,
  ]);
  return <Edition data={data} cookie={cookie} asked={review} />;
}
