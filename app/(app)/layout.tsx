import { TagMenuProvider } from "@/components/tags/TagMenuProvider";
import { SidebarWithTag } from "@/components/shell/SidebarWithTag";
import { OmniBox } from "@/components/shell/OmniBox";
import { SpaceShortcuts } from "@/components/shell/SpaceShortcuts";
import { TimeZoneProvider } from "@/components/shell/TimeZoneProvider";
import { TimezoneSync } from "@/components/shell/TimezoneSync";
import { SaveCatchUp } from "@/components/shell/SaveCatchUp";
import { SharedPulse } from "@/components/shell/SharedPulse";
import { ShellFrame } from "@/components/shell/ShellFrame";
import { RemovalProvider } from "@/components/shell/RemovalProvider";
import { AssistantProvider } from "@/components/assistant/AssistantProvider";
import { TaskTimerProvider } from "@/components/tasks/TaskTimerProvider";
import { JiraLinkProvider } from "@/components/tasks/JiraLinkProvider";
import { DemoBanner } from "@/components/shell/DemoBanner";
import { MobileDock } from "@/components/shell/MobileDock";
import { TutorialOverlay } from "@/components/tutorial/TutorialOverlay";
import { MobileCapture } from "@/components/shell/MobileCapture";
import { TagAutoCleanRunner } from "@/components/tags/TagAutoCleanRunner";
import { CalendarAutoSync } from "@/components/agenda/CalendarAutoSync";
import { ServiceWorkerBridge } from "@/components/notifications/ServiceWorkerBridge";
import { InstallNudge } from "@/components/pwa/InstallNudge";
import { QuickFindProvider } from "@/components/find/QuickFind";
import { NotifyNudge } from "@/components/pwa/NotifyNudge";
import { vapidPublicKey } from "@/lib/push";
import { loadShellData } from "@/lib/data";
import { tutorialDisabled } from "@/lib/tutorial";
import { displayName } from "@/lib/user-display";
import { resolveLifeView } from "@/lib/life-view-server";
import { isOnMyPlate } from "@/lib/sharing/rules";
import { getSessionUserId, isAuthEnabled } from "@/lib/auth/session";
import { jiraStatusMap } from "@/lib/jira/connection-server";
import { requireAccess } from "@/lib/auth/session";
import { Bar, Panel } from "@/components/shell/skeleton";
import { PagePlaceholder } from "@/components/shell/PagePlaceholder";
import type { Note, Task, ShellNote, ShellTask } from "@/lib/schemas";

export const dynamic = "force-dynamic";

function ShellFallback() {
  return (
    <div aria-busy="true" aria-label="Loading" className="flex h-dvh overflow-hidden bg-background text-ink">
      <aside className="hidden w-16 shrink-0 space-y-5 border-r border-border bg-surface2 px-4 pt-6 lg:block xl:w-[236px]">
        <Bar className="h-6 w-3/4" />
        <Bar className="mb-12 h-10" />
        {Array.from({ length: 9 }, (_, i) => (
          <Bar key={i} className="h-4" width={i % 2 ? "60%" : "78%"} />
        ))}
      </aside>
      <main className="app-shell flex min-w-0 flex-1 flex-col overflow-hidden px-3 pt-3 lg:px-6 lg:pt-5">
        <Panel className="mb-[18px] hidden shrink-0 space-y-5 p-5 lg:block">
          <Bar className="h-6 w-3/4" />
          <Bar className="h-5 w-1/2" />
          <Bar className="h-5 w-2/3" />
        </Panel>
        <PagePlaceholder />
      </main>
    </div>
  );
}

// Only the fields the shell reads. Keep one shared array per kind so
// React can reference it again instead of sending another copy.
function slimTasks(tasks: Task[]): ShellTask[] {
  return tasks.map((t) => ({
    id: t.id, title: t.title, status: t.status, due: t.due,
    projectId: t.projectId, tagIds: t.tagIds,
    createdAt: t.createdAt, updatedAt: t.updatedAt,
    timerStartedAt: t.timerStartedAt, timeSpentSec: t.timeSpentSec,
    shared: t.shared,
  }));
}

function slimNotes(notes: Note[]): ShellNote[] {
  return notes.map((n) => ({
    id: n.id, title: n.title, tagIds: n.tagIds, hidden: n.hidden,
    pinned: n.pinned, updatedAt: n.updatedAt, shared: n.shared,
  }));
}

async function renderShell({ children }: { children: React.ReactNode }) {
  // Paywall gate (no-op unless BILLING_ENABLED=1): unpaid accounts → /billing.
  await requireAccess();
  const lifeView = await resolveLifeView();
  // The status map is a small read of its own, asked beside the shell's batch so the page waits no longer for it.
  const [data, statusMap] = await Promise.all([
    loadShellData({ lifeView }),
    getSessionUserId().then((id) => (id ? jiraStatusMap(id) : null)),
  ]);
  const s = data.settings;
  // Only a connected Jira sends moves or marks tickets.
  const jiraMap = s?.jiraTokenLast4 ? statusMap : null;
  const lifeAuto = {
    enabled: s?.lifeAutoSwitch ?? false,
    workStart: s?.workStart ?? "09:00",
    workEnd: s?.workEnd ?? "18:00",
    workDays: s?.workDays ?? [1, 2, 3, 4, 5],
    overrideMins: s?.lifeAutoOverrideMins ?? 60,
  };
  const shellTasks = slimTasks(data.allTasks);
  // The same array when nothing is left out, so the page carries one copy.
  const plateTasks = shellTasks.every(isOnMyPlate)
    ? shellTasks
    : shellTasks.filter(isOnMyPlate);
  const shellNotes = slimNotes(data.notes);
  const demo = data.user?.isDemo
    ? { expiresAt: data.user.demoExpiresAt ?? null }
    : null;

  const sidebar = (
    <SidebarWithTag
      counts={data.counts}
      tags={data.tags}
      tasks={plateTasks}
      notes={shellNotes}
      userName={displayName(data.user)}
      authEnabled={isAuthEnabled()}
      lifeAuto={lifeAuto}
      demo={demo}
      spaceShortcuts={s?.spaceShortcuts ?? true}
      tagSort={s?.tagSort ?? "custom"}
    />
  );

  return (
    <TimeZoneProvider timezone={data.timezone}>
      <TimezoneSync />
      <SaveCatchUp />
      <SharedPulse mark={data.sharedMark} />
      <RemovalProvider>
      <TagMenuProvider tags={data.tags} tasks={shellTasks} notes={shellNotes}>
        <TaskTimerProvider tasks={shellTasks}>
          <JiraLinkProvider map={jiraMap}>
          {/* Quick find (⌘F) reads what the shell already holds for the instant pass, and asks /api/search for the text. */}
          <QuickFindProvider
            tags={data.tags}
            tasks={shellTasks}
            notes={shellNotes}
            projects={data.projects}
            goals={data.goals}
            habits={data.habits}
            lifeView={lifeView}
          >
          <div className="app-frame flex h-dvh overflow-hidden bg-background text-ink">
            <div className="app-sidebar hidden shrink-0 lg:block">{sidebar}</div>
            <AssistantProvider>
              <main className="app-shell flex min-w-0 flex-1 flex-col overflow-hidden px-3 pt-3 lg:px-6 lg:pt-5">
                <SpaceShortcuts enabled={s?.spaceShortcuts ?? true} />
                {demo && <DemoBanner expiresAt={demo.expiresAt} className="mb-2 self-end lg:hidden" />}
                <TagAutoCleanRunner enabled={s?.tagAutoClean ?? false} />
                <ServiceWorkerBridge />
                <InstallNudge offered={s?.installOffered ?? false} />
                <NotifyNudge
                  offered={s?.notifyOffered ?? false}
                  installOffered={s?.installOffered ?? false}
                  // Reminders fire for timed tasks and meetings; own meetings are not in the shell's batch, feeds are.
                  hasReason={
                    plateTasks.some(
                      (t) => t.status !== "done" && t.due?.includes("T"),
                    ) || data.calendarFeeds.some((f) => f.enabled)
                  }
                  pushPublicKey={vapidPublicKey()}
                />
                {/* Renders nothing. Refreshes subscribed calendars only
                    while somebody is looking at the app — see the component
                    for why that is not a cron. */}
                <CalendarAutoSync
                  feedCount={
                    data.calendarFeeds.filter((f) => f.enabled).length
                  }
                />
                <div className="hidden lg:block">
                  <OmniBox
                    tags={data.tags}
                    tasks={shellTasks}
                    notes={shellNotes}
                    projects={data.projects}
                    defaultType={data.settings?.defaultCaptureType ?? "task"}
                    defaultDueToday={data.settings?.defaultDueToday ?? true}
                    dateOrder={data.settings?.dateOrder}
                  />
                </div>
                <MobileCapture
                  defaultDueToday={s?.defaultDueToday ?? true}
                  tags={data.tags}
                  projects={data.projects}
                  defaultType={data.settings?.defaultCaptureType ?? "task"}
                  dateOrder={data.settings?.dateOrder}
                />
                <div className="app-page relative flex min-h-0 flex-1 flex-col overflow-hidden">
                  {children}
                </div>
                <MobileDock lifeAuto={lifeAuto} />
                {/* Always mounted; it decides for itself whether to appear.
                    The gate used to live here, which meant any refresh during
                    the tour re-evaluated it — and since the tour is recorded
                    the moment it starts, that unmounted it mid-run. `settings`
                    being null means the read failed rather than that someone is
                    new, so that isn't a reason to show it either. */}
                <TutorialOverlay
                  seen={
                    // SKIP_TUTORIAL=1 treats every account as having seen it.
                    // For development and automated testing, where the tour
                    // sits on top of whatever is actually being worked on and
                    // has to be dismissed by hand on every fresh account.
                    // Off unless set, so a real install always gets the tour.
                    tutorialDisabled() ||
                    (data.settings ? data.settings.tutorialSeenAt != null : true)
                  }
                />
              </main>
            </AssistantProvider>
          </div>
          </QuickFindProvider>
          </JiraLinkProvider>
        </TaskTimerProvider>
      </TagMenuProvider>
      </RemovalProvider>
    </TimeZoneProvider>
  );
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // Flushing a fallback for a fast read can hold ready content behind
  // React's 300 ms reveal delay. Give the shell a short head start. A fast
  // read wins immediately, a slow one keeps running under the placeholder.
  const shell = renderShell({ children });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const ready = await Promise.race([
      shell,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), 80);
      }),
    ]);
    return (
      <ShellFrame waiting={!ready} placeholder={<ShellFallback />}>
        {ready ?? shell}
      </ShellFrame>
    );
  } finally {
    clearTimeout(timer);
  }
}
