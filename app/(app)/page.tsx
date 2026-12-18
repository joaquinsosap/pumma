import { OpenDaily } from "@/components/daily/OpenDaily";
import { dailyCookie } from "@/lib/daily-cookie";
import { showEdition } from "@/lib/daily";
import { tutorialDisabled } from "@/lib/tutorial";
import { loadAgendaPageData, loadPageData } from "@/lib/page-data";
import { Topbar } from "@/components/shell/Topbar";
import { AgendaPanel } from "@/components/home/AgendaPanel";
import { HomeTasksProjects } from "@/components/home/HomeTasksProjects";
import { HomeHabitsGoals } from "@/components/home/HomeHabitsGoals";
import { displayName } from "@/lib/user-display";

type Props = {
  searchParams: Promise<{ life?: string; day?: string }>;
};

export default async function HomePage({ searchParams }: Props) {
  // The edition opens in its own route, so a save cannot close it.
  // Share Home's cached base read but skip a second set of meeting queries.
  const [base, { last }] = await Promise.all([
    loadPageData(searchParams),
    dailyCookie(),
  ]);
  const { lifeView } = base;
  const ready = tutorialDisabled() || !!base.settings?.tutorialSeenAt;
  if (showEdition(base.today, last, await searchParams, ready)) {
    return <OpenDaily life={lifeView} />;
  }
  const data = await loadAgendaPageData(searchParams);
  const weekStart = data.settings?.weekStart ?? "mon";

  return (
    <>
      <Topbar
        title=""
        showGreeting
        userName={displayName(data.user)}
        dayPct={data.stats.dayPct}
        habitsLabel={data.stats.habitsLabel}
        topStreak={data.stats.topStreak}
        birthDate={data.birthDate}
        lifeSpanYears={data.lifeSpanYears}
      />
      <div className="flex min-h-0 flex-1 flex-col gap-4 max-lg:gap-3 overflow-y-auto pb-5 animate-pumma-view md:grid md:grid-cols-2 md:[&>*]:min-w-0 md:[&>*:nth-child(3)]:col-span-2 xl:grid-cols-[304px_1fr_340px] xl:overflow-hidden xl:[&>*:nth-child(3)]:col-span-1">
        <AgendaPanel
          agenda={data.agenda}
          meetingBodies={data.bodies}
          tasks={data.allTasks}
          lifeView={lifeView}
          weekStart={weekStart}
          feedCount={data.calendarFeeds.filter((f) => f.enabled).length}
          showMeetingCodes={data.settings?.showMeetingCodes ?? false}
          calendarLinkOffered={data.settings?.calendarLinkOffered ?? false}
        />
        <HomeTasksProjects
          projects={data.projects}
          allTasks={data.allTasks}
          carryover={data.carryover}
          tags={data.tags}
          lifeView={lifeView}
          today={data.today}
          allProjectIds={data.allProjectIds}
          habits={data.habits}
          habitEntries={data.habitEntries}
        />
        <HomeHabitsGoals
          habits={data.habits}
          habitEntries={data.habitEntries}
          goals={data.goals}
          topStreak={data.stats.topStreak}
          lifeView={lifeView}
          weekStart={weekStart}
        />
      </div>
    </>
  );
}
