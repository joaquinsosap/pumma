import { dailyCookie } from "@/lib/daily-cookie";
import { loadAgendaPageData } from "@/lib/page-data";
import { Edition } from "@/components/daily/Edition";

export default async function DailyPage({
  searchParams,
}: {
  searchParams: Promise<{ life?: string }>;
}) {
  const [data, cookie] = await Promise.all([
    loadAgendaPageData(searchParams),
    dailyCookie(),
  ]);
  return <Edition data={data} cookie={cookie} />;
}
