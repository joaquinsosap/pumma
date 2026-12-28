"use client";
import { LookPicker } from "@/components/shell/LookPicker";
import { DeleteButton } from "@/components/ui/delete-button";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import type { CalendarFeed, Settings, Tag } from "@/lib/schemas";
import {
  PRIORITY_LABELS,
  STATUS_LABELS,
  TASK_PRIORITIES,
  TASK_STATUSES,
  toggleFilterValue,
} from "@/lib/task-filters";
import {
  updateSettingsAction,
  addTagAction,
  updateUserNameAction,
} from "@/lib/actions/settings";
import {
  deleteTagAction,
  reorderTagsAction,
  updateTagAction,
} from "@/lib/actions/tags";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical } from "@/components/icons";
import {
  setReversedIn,
  sortTags,
  TAG_SORTS,
  type TagSort,
} from "@/lib/collection-sort";
import { isBuiltInTag, tagDeleteBlock } from "@/lib/tag-protection";
import { SortMenu } from "@/components/ui/sort-menu";
import { CleanTagsButton } from "@/components/tags/CleanTagsButton";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { SignOutButton } from "@/components/auth/SignOutButton";
import { toast } from "sonner";
import { TAG_PALETTE } from "@/lib/types";
import { Topbar } from "@/components/shell/Topbar";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useCallback, useState, useEffect, useRef, type ReactNode } from "react";
import { useAutosaveDraft } from "@/lib/use-autosave-draft";
import type { OmniType } from "@/lib/types";
import { LIFE_SPAN_DEFAULT, LIFE_SPAN_MAX } from "@/lib/date";
import {
  DEFAULT_HABIT_VISIBILITY,
  HABIT_VISIBILITY_DEFAULTS,
} from "@/lib/habit-visibility";
import { SettingsNumberField } from "@/components/settings/SettingsNumberField";
import { TimezoneSelect } from "@/components/settings/TimezoneSelect";
import { SubscriptionCard } from "@/components/settings/SubscriptionCard";
import { AssistantProviderFields } from "@/components/settings/AssistantProviderFields";
import { DataSection } from "@/components/settings/DataSection";
import { ReplayTutorialButton } from "@/components/settings/ReplayTutorialButton";
import type { DeleteAccountBlock } from "@/lib/actions/account";
import type { StarterStatus } from "@/lib/actions/starter";
import { DueQuickPick } from "@/components/shell/DueQuickPick";
import { CalendarFeeds } from "@/components/settings/CalendarFeeds";
import { MeetingWordsField } from "@/components/settings/MeetingWordsField";
import { McpSettings, type McpPrefs } from "@/components/settings/McpSettings";
import { JiraConnection } from "@/components/settings/JiraConnection";
import { JiraStatusMap } from "@/components/settings/JiraStatusMap";
import type { JiraStatusMap as StatusMap } from "@/lib/jira/status-map";
import type { McpAuditRow } from "@/lib/mcp/audit-types";
import type { ConnectedClient } from "@/lib/mcp/connections";
import { GivenAccounts } from "@/components/settings/GivenAccounts";
import { SharePhones } from "@/components/settings/SharePhones";
import type { SharePhone } from "@/lib/share/phone-server";
import { NotificationSettings } from "@/components/settings/NotificationSettings";
import { InstallCard } from "@/components/pwa/InstallCard";
import { DEFAULT_NOTIFICATION_SETTINGS } from "@/lib/notifications";
import type { GivenAccount } from "@/lib/given/rules";
import { cn } from "@/lib/utils";
import { trySave } from "@/lib/try-save";
import { removalKey, useRemoval } from "@/components/shell/RemovalProvider";
import {
  SettingsGroupBlock,
  SettingsNav,
  type SettingsGroup,
} from "@/components/settings/SettingsNav";
import { paint } from "@/lib/themes";

type Props = {
  settings: Settings | null;
  userName: string;
  userEmail: string | null;
  authEnabled: boolean;
  // Hosted deployments with an active subscription show the billing card.
  showSubscription?: boolean;
  /** The accounts this owner gave. Null for everybody else, which hides the part. */
  given?: GivenAccount[] | null;
  /** Set when a live subscription has to be cancelled before deleting. */
  deletionBlock?: DeleteAccountBlock | null;
  /** Null once the day-one examples are gone, which hides the offer. */
  starter?: StarterStatus | null;
  /** Uses per tag, for the "Most used" sort. */
  tagCounts?: Record<string, number>;
  tags: Tag[];
  stats: { dayPct: number; habitsLabel: string; topStreak: number };
  /** Subscribed calendars, managed here and nowhere else. */
  calendarFeeds?: CalendarFeed[];
  /** Empty when the server has no VAPID keys — push is then simply not offered. */
  pushPublicKey?: string;
  /** The MCP server URL to paste into a client. Empty when not served here. */
  mcpEndpoint?: string;
  /** The saved Jira connection, as much of it as the screen may see. */
  jira?: {
    address: string | null;
    tokenLast4: string | null;
    /** Null until a Jira is connected: the tables need one to mean anything. */
    statusMap: StatusMap | null;
  };
  /** The phones that share into this account. */
  sharePhones?: SharePhone[];
  /** Last few MCP tool calls, newest first. */
  mcpActivity?: McpAuditRow[];
  /** Apps this account has approved, newest first. */
  mcpClients?: ConnectedClient[];
};

function SettingRow({
  label,
  description,
  children,
}: {
  label: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    // Capped, and the control sits at the end of the TEXT rather than the far
    // edge of the panel. Full width, a toggle ended up an inch of white away
    // from the sentence it belongs to, and on a wide screen you genuinely
    // cannot tell whether it lines up with this row or the next one.
    <div className="flex max-w-2xl items-center justify-between gap-6 border-b border-border/60 py-3 first:pt-0 last:border-0 last:pb-0">
      <div className="min-w-0 flex-1">
        <div className="text-sm text-ink">{label}</div>
        {description ? (
          <p className="mt-0.5 text-[12px] leading-snug text-faint">
            {description}
          </p>
        ) : null}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function SettingsSection({
  title,
  description,
  children,
  className,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "rounded-[13px] border border-border bg-surface p-5",
        className,
      )}
    >
      <h3 className="text-sm font-bold">{title}</h3>
      {description ? (
        <p className="mt-1 mb-3 text-[12px] text-faint">{description}</p>
      ) : (
        <div className="mb-4" />
      )}
      {children}
    </section>
  );
}

export function SettingsView({
  settings,
  userName,
  userEmail,
  authEnabled,
  showSubscription = false,
  given = null,
  deletionBlock = null,
  starter = null,
  tags,
  tagCounts = {},
  stats,
  calendarFeeds = [],
  pushPublicKey = "",
  mcpEndpoint = "",
  sharePhones = [],
  mcpActivity = [],
  mcpClients = [],
  jira = { address: null, tokenLast4: null, statusMap: null },
}: Props) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const groups = given ? OWNER_GROUPS : SETTINGS_GROUPS;

  // Defaults filled in here so the panel always has a complete object to send
  // back: a settings row written before MCP existed has no `mcp` key at all.
  const mcpPrefs: McpPrefs = {
    enabled: settings?.mcp?.enabled ?? false,
    allowCreate: settings?.mcp?.allowCreate ?? true,
    allowUpdate: settings?.mcp?.allowUpdate ?? true,
    allowDelete: settings?.mcp?.allowDelete ?? false,
    serveExternal: settings?.mcp?.serveExternal ?? true,
  };
  const scrollerRef = useRef<HTMLDivElement>(null);

  // Arriving at one panel by link, e.g. /settings#calendars from the offer
  // made on somebody's first meeting.
  //
  // Hand-rolled because the browser's own hash jump cannot work here: the
  // page body does not scroll, an inner pane does, so a native jump has
  // nothing to move and :target would flash a panel nobody was taken to.
  useEffect(() => {
    // Also on hashchange, not just on mount: the Reminders panel links to
    // #install, and the pane does not scroll itself, so an in-page anchor
    // would otherwise change the URL and move nothing.
    const run = () => landOnHash();
    window.addEventListener("hashchange", run);
    const cleanup = landOnHash();
    return () => {
      window.removeEventListener("hashchange", run);
      cleanup?.();
    };
  }, []);

  function landOnHash() {
    const id = window.location.hash.slice(1);
    if (!id) return;

    // Polled rather than looked up once. The panels are client-rendered from
    // data that arrives after this effect runs, so a single lookup finds
    // nothing and silently gives up — which is exactly what happened: the
    // same code worked or did not depending on how fast the page had settled.
    //
    // On a timeout rather than requestAnimationFrame throughout: rAF is
    // frozen while a tab is in the background, so opening one of these links
    // in a new tab would leave the pane at the top having done nothing.
    let timer = 0;
    let el: HTMLElement | null = null;
    let tries = 0;
    const done = () => el?.classList.remove("settings-landed");

    const attempt = () => {
      el = document.getElementById(id);
      if (!el) {
        // ~6 seconds of trying. The panels are client-rendered from data
        // that can take a moment on a cold load, and giving up at two
        // seconds meant the link worked on a warm page and silently did
        // nothing on a fresh one. Past six, the anchor is wrong, not late.
        if (tries++ > 120) return;
        timer = window.setTimeout(attempt, 50);
        return;
      }
      // Smooth only when somebody is actually watching. A hidden or
      // background tab drops smooth scrolling entirely — the call returns
      // having moved nothing — so a link opened in a new tab would land at
      // the top of Settings with no idea where it was meant to go. Reduced
      // motion gets the same instant jump, for the obvious reason.
      const watching =
        document.visibilityState === "visible" &&
        !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.scrollIntoView({
        behavior: watching ? "smooth" : "auto",
        block: "start",
      });
      el.classList.add("settings-landed");
      el.addEventListener("animationend", done);
    };
    attempt();

    return () => {
      window.clearTimeout(timer);
      el?.removeEventListener("animationend", done);
      done();
    };
  }
  const [tagName, setTagName] = useState("");
  const [name, setName, flushName, cancelName] = useAutosaveDraft(
    userName,
    "display-name",
    useCallback((_key: string, next: string) => updateUserNameAction(next), []),
    { delay: null, required: true },
  );

  // Tag ordering. The chosen sort applies instantly and persists behind; a
  // drag both rearranges and IS the act of choosing "custom", so it flips the
  // menu without a click. `draggedIds` holds the arrangement the hand just
  // made until the server echoes it back.
  const [tagSort, setTagSortState] = useState<TagSort>(
    settings?.tagSort ?? "custom",
  );
  useEffect(() => {
    setTagSortState(settings?.tagSort ?? "custom");
  }, [settings?.tagSort]);
  const [draggedIds, setDraggedIds] = useState<string[] | null>(null);
  const [tagReversed, setTagReversed] = useState(
    (settings?.sortReversed ?? []).includes("tag"),
  );
  const changeTagSort = (next: TagSort) => {
    setTagSortState(next);
    setTagReversed(false);
    void updateSettingsAction({
      tagSort: next,
      sortReversed: setReversedIn(settings?.sortReversed ?? [], "tag", false),
    });
  };
  const changeTagReversed = (next: boolean) => {
    setTagReversed(next);
    void updateSettingsAction({
      sortReversed: setReversedIn(settings?.sortReversed ?? [], "tag", next),
    });
  };

  const countsMap = new Map(Object.entries(tagCounts));
  // Less any a delete has just taken off.
  const { gone: removed } = useRemoval();
  const sortedTags = (() => {
    const base = sortTags(
      // A joined project's other tags are its owner's to change.
      tags.filter((t) => !t.shared && !removed.has(removalKey.tag(t.id))),
      tagSort,
      countsMap,
      tagReversed,
    );
    if (tagSort !== "custom" || !draggedIds) return base;
    const rank = new Map(draggedIds.map((id, i) => [id, i]));
    return [...base].sort(
      (a, b) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9),
    );
  })();

  const tagDragSensors = useSensors(
    // A little travel before a drag starts, so clicking the name to rename or
    // the dot to recolour stays a click.
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  );
  const handleTagDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const ids = sortedTags.map((t) => t.id);
    const from = ids.indexOf(String(active.id));
    const to = ids.indexOf(String(over.id));
    if (from < 0 || to < 0) return;
    const next = arrayMove(ids, from, to);
    setDraggedIds(next);
    setTagSortState("custom");
    // Forwards: the hand just wrote this exact order, and rendering it
    // reversed would put the tag anywhere but where it was dropped.
    setTagReversed(false);
    startTransition(async () => {
      const res = await trySave(
        () => reorderTagsAction(next),
        () => setDraggedIds(null),
      );
      if (res) router.refresh();
    });
  };

  const update = (patch: Parameters<typeof updateSettingsAction>[0]) => {
    startTransition(async () => {
      const res = await trySave(() => updateSettingsAction(patch));
      if (res) router.refresh();
    });
  };

  return (
    <>
      <Topbar
        title="Settings"
        mobileAction={
          <select
            aria-label="Jump to settings section"
            className="h-9 max-w-full rounded-lg border border-border bg-surface px-2 text-muted"
            value=""
            onChange={(e) => {
              const target = document.getElementById(e.target.value);
              target?.scrollIntoView({ block: "start" });
            }}
          >
            <option value="" disabled>
              Jump to…
            </option>
            {groups.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        }
        dayPct={stats.dayPct}
        habitsLabel={stats.habitsLabel}
        topStreak={stats.topStreak}
        birthDate={settings?.birthDate ?? null}
        lifeSpanYears={settings?.lifeSpanYears}
      />
      <div
        ref={scrollerRef}
        className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden pb-6 animate-pumma-view"
      >
        {/* Masonry, not a grid. These panels have wildly different heights
            (General and Life areas are tall, Habits and Life calendar are
            short), and a two-column GRID makes every row as tall as its
            tallest cell, so a short panel next to a tall one left half a
            screen of white. CSS columns let the short ones stack up under
            each other and fill it. break-inside-avoid keeps a panel whole,
            and the margin lives on the children because columns have no
            row-gap. One column below lg, where the question does not arise. */}
        <div className="lg:grid lg:grid-cols-[40px_minmax(0,1fr)] lg:gap-8">
          {/* Sticky, because the point of an index is being reachable
              from anywhere in the thing it indexes. Hidden below lg,
              where the page is one column and short enough to scroll. */}
          <SettingsNav
            groups={groups}
            scrollerRef={scrollerRef}
            className="sticky top-2 hidden self-start lg:block"
          />
          <div className="flex flex-col gap-8">
            <SettingsGroupBlock id="account" label="Account">
          <SettingsSection title="Profile" className="mb-6">
              <div className="grid gap-6 lg:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block text-sm text-muted">
                    Display name
                  </span>
                  <Input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    onBlur={flushName}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur();
                      if (e.key === "Escape") {
                        cancelName();
                        e.currentTarget.blur();
                      }
                    }}
                    placeholder="Your name"
                    maxLength={64}
                  />
                  <p className="mt-1.5 text-[12px] text-faint">
                    Used in the sidebar and home greeting.
                  </p>
                </label>
                <div className="flex flex-col rounded-lg border border-border/70 bg-background/40 p-4">
                  <p className="text-[12px] font-medium text-muted">Account</p>
                  {authEnabled ? (
                    <>
                      <p className="mt-2 truncate text-sm text-ink">
                        {userEmail ?? userName}
                      </p>
                      <p className="mt-1 text-[12px] leading-relaxed text-faint">
                        Signed in. Ending your session returns you to the login
                        screen.
                      </p>
                      <SignOutButton variant="button" className="mt-3 w-full" />
                    </>
                  ) : (
                    <>
                      <p className="mt-2 text-sm text-ink">{userName}</p>
                      <p className="mt-1 text-[12px] leading-relaxed text-faint">
                        Local demo profile. Name updates apply across the app
                        immediately.
                      </p>
                    </>
                  )}
                </div>
              </div>
          </SettingsSection>

            <div className="gap-6 lg:columns-2 [&>*]:mb-6 [&>*]:break-inside-avoid">
            <SettingsSection
              title="Assistant"
              description="Plan and Ask call the AI provider you choose, with your own key. It's stored encrypted and used only for your requests."
            >
              <AssistantProviderFields
                provider={settings?.aiProvider ?? null}
                model={settings?.aiModel ?? null}
                last4={settings?.aiApiKeyLast4 ?? null}
              />
            </SettingsSection>

            <SettingsSection
              title="Tour"
              description="The sixty seconds you watched on your first day. Worth another look after a while away, since it covers the things that aren't buttons."
            >
              <ReplayTutorialButton />
            </SettingsSection>

            {showSubscription && (
              <SettingsSection
                title="Subscription"
                description="Your hosted PUMMA plan. Payments are handled by the billing provider, and this app never sees your card."
                >
                <SubscriptionCard />
              </SettingsSection>
            )}

            </div>
            </SettingsGroupBlock>

            {given && (
              <SettingsGroupBlock id="people" label="People">
                <SettingsSection
                  title="Accounts you give"
                  description="The whole app, with no subscription. You send the link, they pick their own password."
                >
                  <GivenAccounts accounts={given} />
                </SettingsSection>
              </SettingsGroupBlock>
            )}

            <SettingsGroupBlock id="appearance" label="Appearance">
            <SettingsSection
              title="General"
              description="App-wide preferences for appearance, calendar, and quick capture."
            >
              {/* Not a SettingRow: the picker is too wide to sit beside its text on a phone, so there it goes under it. */}
              <div className="flex max-w-2xl flex-col gap-3 border-b border-border/60 py-3 first:pt-0 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
                <div className="min-w-0 flex-1">
                  <div className="text-sm text-ink">Look</div>
                  <p className="mt-0.5 text-[12px] leading-snug text-faint">
                    The colors of the whole app. On a computer, the bulb in the
                    sidebar opens the same choices.
                  </p>
                </div>
                <LookPicker className="w-full max-w-[292px] shrink-0 sm:w-[292px]" />
              </div>
              <SettingRow
                label="Week starts on Sunday"
                description="Affects the tasks calendar and week-based views."
              >
                <Switch
                  checked={settings?.weekStart === "sun"}
                  onCheckedChange={(v) =>
                    update({ weekStart: v ? "sun" : "mon" })
                  }
                />
              </SettingRow>
              <SettingRow
                label="Type dates month-first"
                description={
                  settings?.dateOrder === "mdy"
                    ? "“8/7” in the capture bar means 7 August."
                    : "“8/7” in the capture bar means 8 July."
                }
              >
                <Switch
                  checked={settings?.dateOrder === "mdy"}
                  onCheckedChange={(v) =>
                    update({ dateOrder: v ? "mdy" : "dmy" })
                  }
                />
              </SettingRow>
              <div className="border-t border-border/60 py-3">
                <label className="mb-1.5 block text-sm text-ink">Timezone</label>
                <p className="mb-2 text-[12px] text-faint">
                  Used for today, due dates, habits, calendar, and greetings
                  across the app.
                </p>
                <TimezoneSelect
                  value={settings?.timezone ?? "UTC"}
                  onChange={(timezone) => update({ timezone })}
                />
              </div>
            </SettingsSection>

            </SettingsGroupBlock>

            <SettingsGroupBlock id="defaults" label="Defaults">
          <SettingsSection
            className="mb-6"
            title="Defaults"
            description="Where each surface starts. A link that names a view, like Home’s Today, still wins."
          >
            <SettingRow
              label="Default due today"
              description="New tasks from quick capture default to today."
            >
              <Switch
                checked={settings?.defaultDueToday ?? true}
                onCheckedChange={(v) => update({ defaultDueToday: v })}
              />
            </SettingRow>
            <SettingRow
              label="Every task needs a project"
              description="With no project named, the capture bar asks which one before it saves. Tasks that have none today stay as they are."
            >
              <Switch
                checked={settings?.taskNeedsProject ?? false}
                onCheckedChange={(v) => update({ taskNeedsProject: v })}
              />
            </SettingRow>
            {/* Across the width, not down a narrow column. This panel is
                full width because its copy needs the room, and stacking
                four short controls under that copy just moved the empty
                space from beside the panel to inside it. */}
            <div className="grid gap-x-8 gap-y-5 border-t border-border/60 pt-4 sm:grid-cols-2 xl:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-sm text-ink">
                  Default capture type
                </label>
                <p className="mb-2 text-[12px] text-faint">
                  What the omnibar creates when you don&apos;t pick a type.
                </p>
                <select
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm"
                  value={settings?.defaultCaptureType ?? "task"}
                  onChange={(e) =>
                    update({ defaultCaptureType: e.target.value as OmniType })
                  }
                >
                  <option value="task">Task</option>
                  <option value="habit">Habit</option>
                  <option value="goal">Goal</option>
                  <option value="note">Note</option>
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-sm text-ink">
                  Tasks page opens on
                </label>
                <p className="mb-2 text-[12px] text-faint">
                  Links that name a view (Home&apos;s &quot;Today&quot;) still
                  win.
                </p>
                <div className="flex flex-wrap gap-4">
                  <select
                    aria-label="Default tasks view"
                    className="rounded-lg border border-border bg-surface px-3 py-2 text-sm"
                    value={settings?.defaultTasksTab ?? "all"}
                    onChange={(e) =>
                      update({
                        defaultTasksTab: e.target
                          .value as Settings["defaultTasksTab"],
                      })
                    }
                  >
                    <option value="today">Today</option>
                    <option value="upcoming">Upcoming</option>
                    <option value="all">All</option>
                  </select>
                  <select
                    aria-label="Default grouping"
                    className="rounded-lg border border-border bg-surface px-3 py-2 text-sm"
                    value={settings?.defaultTasksGroup ?? "none"}
                    onChange={(e) =>
                      update({
                        defaultTasksGroup: e.target
                          .value as Settings["defaultTasksGroup"],
                      })
                    }
                  >
                    <option value="none">No grouping</option>
                    <option value="tag">Group by tag</option>
                    <option value="project">Group by project</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1.5 block text-sm text-ink">
                  Tasks page starts filtered by
                </label>
                <p className="mb-2 text-[12px] text-faint">
                  Leave both empty to show everything. Tag filters stay
                  per-visit: they change too often to be a default.
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {TASK_STATUSES.map((v) => (
                    <FilterDefaultChip
                      key={v}
                      label={STATUS_LABELS[v]}
                      on={(settings?.defaultTasksStatus ?? []).includes(v)}
                      onClick={() =>
                        update({
                          defaultTasksStatus: toggleFilterValue(
                            settings?.defaultTasksStatus ?? [],
                            v,
                            TASK_STATUSES,
                          ),
                        })
                      }
                    />
                  ))}
                  <span className="mx-1 w-px self-stretch bg-border" />
                  {TASK_PRIORITIES.map((v) => (
                    <FilterDefaultChip
                      key={v}
                      label={PRIORITY_LABELS[v]}
                      on={(settings?.defaultTasksPriority ?? []).includes(v)}
                      onClick={() =>
                        update({
                          defaultTasksPriority: toggleFilterValue(
                            settings?.defaultTasksPriority ?? [],
                            v,
                            TASK_PRIORITIES,
                          ),
                        })
                      }
                    />
                  ))}
                </div>
              </div>
              <div>
                <label className="mb-1.5 block text-sm text-ink">
                  New habits repeat
                </label>
                <p className="mb-2 text-[12px] text-faint">
                  The cadence a freshly captured habit starts with.
                </p>
                <select
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm"
                  value={settings?.defaultHabitFrequency ?? "daily"}
                  onChange={(e) =>
                    update({
                      defaultHabitFrequency: e.target
                        .value as Settings["defaultHabitFrequency"],
                    })
                  }
                >
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                  <option value="monthly">Monthly</option>
                </select>
              </div>
            </div>
          </SettingsSection>

            </SettingsGroupBlock>

            <SettingsGroupBlock id="workspace" label="Workspace">
            {/* First, because it is the prerequisite for the panel under it
                on iPhone: Apple only allows notifications for a site that has
                been added to the Home Screen. */}
            <div id="install" className="mb-6 scroll-mt-4">
              <SettingsSection
                title="Install PUMMA"
                description="Its own icon and window, without the browser around it."
              >
                <InstallCard />
              </SettingsSection>
            </div>

            {/* Beside the calendars it reminds you about, because the two
                questions arrive together: somebody who just linked a work
                calendar is the same person wondering whether it will tell
                them anything. */}
            <div id="notifications" className="mb-6 scroll-mt-4">
              <SettingsSection
                title="Reminders"
                description="Before a meeting starts, or a task falls due. They appear in the bell, and on this device too once you allow it."
              >
                <NotificationSettings
                  prefs={{
                    ...DEFAULT_NOTIFICATION_SETTINGS,
                    ...(settings?.notifications ?? {}),
                  }}
                  pushPublicKey={pushPublicKey}
                />
              </SettingsSection>
            </div>

            {/* Full width: a list of subscriptions plus the "where do I find
                the link" answer needs the room, and it is the one panel here
                somebody arrives at with a task in hand.

                Its own id, because it is the only panel something LINKS to:
                the first-meeting offer sends people here, and dropping them
                at the top of a long Settings page to hunt for the thing they
                just said yes to is how a good offer turns into a dead end. */}
            <div id="calendars" className="mb-6 scroll-mt-4">
              <SettingsSection
                title="Linked calendars"
                description="Read events from Google, Outlook, Office 365, Apple or anything else that publishes an .ics link."
              >
                <CalendarFeeds feeds={calendarFeeds} />
                <div className="mt-4 border-t border-border2 pt-3">
                  <SettingRow
                    label="Show meeting ID and passcode"
                    description="Under each meeting, for dialling in by phone or reading a code out. Off by default: the join button already carries both."
                  >
                    <Switch
                      checked={settings?.showMeetingCodes ?? false}
                      onCheckedChange={(v) => update({ showMeetingCodes: v })}
                    />
                  </SettingRow>
                  <MeetingWordsField
                    initial={settings?.hiddenMeetingWords ?? []}
                  />
                </div>
              </SettingsSection>
            </div>

            {/* Explicit columns, not a packer. CSS columns balance by
                height, so it kept putting Habits beside Life calendar and
                Life areas underneath. These three have an arrangement that
                is meant: the two short view settings stack together, and
                the tall schedule sits beside them. */}
            <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
              <div className="flex flex-col gap-6">
              <SettingsSection
                title="Life calendar"
                description="Birth date, span, and how the life grid is displayed."
              >
                <SettingRow
                  label="Full view"
                  description="Fit your entire life grid in the viewport with a simplified two-color layout."
                >
                  <Switch
                    checked={settings?.lifeCalendarFullView ?? false}
                    onCheckedChange={(v) => update({ lifeCalendarFullView: v })}
                  />
                </SettingRow>
                <div className="mt-3 grid gap-4 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-1 block text-sm text-muted">
                      Birth date
                    </span>
                    <DueQuickPick
                      mode="birth"
                      value={settings?.birthDate ?? null}
                      onChange={(next) => {
                        if (next) update({ birthDate: next });
                      }}
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-sm text-muted">
                      Life span (years, max {LIFE_SPAN_MAX})
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={LIFE_SPAN_MAX}
                      className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm"
                      value={settings?.lifeSpanYears ?? LIFE_SPAN_DEFAULT}
                      onChange={(e) =>
                        update({
                          lifeSpanYears: Math.min(
                            LIFE_SPAN_MAX,
                            Math.max(
                              1,
                              Number(e.target.value) || LIFE_SPAN_DEFAULT,
                            ),
                          ),
                        })
                      }
                    />
                  </label>
                </div>
              </SettingsSection>

              <SettingsSection
                title="Habits"
                description="How many squares each habit heatmap shows, by cadence."
              >
                <div className="grid gap-4 sm:grid-cols-3">
                  <div>
                    <span className="mb-1 block text-sm text-muted">
                      Daily habits
                    </span>
                    <SettingsNumberField
                      value={
                        settings?.habitVisibleDays ??
                        DEFAULT_HABIT_VISIBILITY.dailyDays
                      }
                      suffix="days"
                      hint={`Default ${HABIT_VISIBILITY_DEFAULTS.dailyDays.default} days`}
                      onSave={(habitVisibleDays) => update({ habitVisibleDays })}
                    />
                  </div>
                  <div>
                    <span className="mb-1 block text-sm text-muted">
                      Weekly habits
                    </span>
                    <SettingsNumberField
                      value={
                        settings?.habitVisibleWeeks ??
                        DEFAULT_HABIT_VISIBILITY.weeklyWeeks
                      }
                      suffix="weeks"
                      hint={`Default ${HABIT_VISIBILITY_DEFAULTS.weeklyWeeks.default} weeks (2 months)`}
                      onSave={(habitVisibleWeeks) => update({ habitVisibleWeeks })}
                    />
                  </div>
                  <div>
                    <span className="mb-1 block text-sm text-muted">
                      Monthly habits
                    </span>
                    <SettingsNumberField
                      value={
                        settings?.habitVisibleMonths ??
                        DEFAULT_HABIT_VISIBILITY.monthlyMonths
                      }
                      suffix="months"
                      hint={`Default ${HABIT_VISIBILITY_DEFAULTS.monthlyMonths.default} months`}
                      onSave={(habitVisibleMonths) =>
                        update({ habitVisibleMonths })
                      }
                    />
                  </div>
                </div>
              </SettingsSection>

              </div>
              <div className="flex flex-col gap-6">
              <SettingsSection
                title="Life areas"
                description="Automatically switch the sidebar Personal/Work toggle with your working hours."
              >
                <SettingRow
                  label="Auto switch"
                  description="Work during working hours, Personal outside them. A manual pick holds for the override window below."
                >
                  <Switch
                    checked={settings?.lifeAutoSwitch ?? false}
                    onCheckedChange={(v) => update({ lifeAutoSwitch: v })}
                  />
                </SettingRow>
                <div className="grid gap-4 border-t border-border/60 pt-3 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-1 block text-sm text-muted">
                      Work starts
                    </span>
                    <input
                      type="time"
                      value={settings?.workStart ?? "09:00"}
                      onChange={(e) => {
                        if (e.target.value) update({ workStart: e.target.value });
                      }}
                      className="w-full rounded-lg border border-border bg-surface px-3 py-2 font-mono text-sm"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-sm text-muted">Work ends</span>
                    <input
                      type="time"
                      value={settings?.workEnd ?? "18:00"}
                      onChange={(e) => {
                        if (e.target.value) update({ workEnd: e.target.value });
                      }}
                      className="w-full rounded-lg border border-border bg-surface px-3 py-2 font-mono text-sm"
                    />
                  </label>
                </div>
                <div className="mt-4">
                  <span className="mb-1.5 block text-sm text-muted">Work days</span>
                  <WorkDaysPicker
                    value={settings?.workDays ?? [1, 2, 3, 4, 5]}
                    onChange={(workDays) => update({ workDays })}
                  />
                </div>
                <div className="mt-4 max-w-[220px]">
                  <span className="mb-1 block text-sm text-muted">
                    Manual override lasts
                  </span>
                  <SettingsNumberField
                    value={settings?.lifeAutoOverrideMins ?? 60}
                    suffix="min"
                    hint="Then the schedule takes back over"
                    onSave={(lifeAutoOverrideMins) =>
                      update({ lifeAutoOverrideMins })
                    }
                  />
                </div>
              </SettingsSection>
              </div>
            </div>
            </SettingsGroupBlock>

            <SettingsGroupBlock id="connections" label="Connections">
            <div id="phone" className="mb-6 scroll-mt-4">
              <SettingsSection
                title="Share from your phone"
                description="Press Share in any app, pick PUMMA, and it is saved. On an iPhone it takes these steps once, in Safari on the iPhone itself. On Android, install PUMMA and it is in the share menu."
              >
                <SharePhones phones={sharePhones} />
              </SettingsSection>
            </div>
            <div id="mcp" className="mb-6 scroll-mt-4">
              <SettingsSection
                title="AI clients (MCP)"
                description="Connect PUMMA to an AI assistant so it can work with your tasks, projects, goals, habits, notes and agenda. These switches are enforced by PUMMA on every request, not left to the assistant to respect."
              >
                {mcpEndpoint ? (
                  <McpSettings
                    prefs={mcpPrefs}
                    endpoint={mcpEndpoint}
                    activity={mcpActivity}
                    clients={mcpClients}
                    // The whole object goes back every time, not the one key
                    // that changed. `updateSettings` writes with $set, which
                    // replaces a nested object wholesale, so sending a partial
                    // here would quietly reset every other switch to its
                    // default: turning MCP on would silently re-enable
                    // creating and editing. Same reason the reminders panel
                    // sends its full object.
                    onChange={(patch) => update({ mcp: { ...mcpPrefs, ...patch } })}
                  />
                ) : (
                  <p className="text-[12px] text-faint">
                    This PUMMA instance does not serve MCP.
                  </p>
                )}
              </SettingsSection>
            </div>
            <div id="jira" className="mb-6 scroll-mt-4">
              <SettingsSection
                title="Jira"
                description="Connect your own Jira so a task can be linked to its ticket by number. PUMMA reads from Jira when you ask it to, and when you open a project that holds tickets, to see where they stand. It writes to Jira only to move a ticket, after you choose below what each column sends."
              >
                <JiraConnection
                  address={jira.address}
                  tokenLast4={jira.tokenLast4}
                />
                {jira.statusMap && <JiraStatusMap map={jira.statusMap} />}
              </SettingsSection>
            </div>
            </SettingsGroupBlock>

            <SettingsGroupBlock id="tags" label="Tags">
            <SettingsSection title="Tags" className="mb-6">
              <div className="mb-3 flex items-center justify-between gap-3">
                <p className="m-0 text-[12px] text-faint">
                  Click the dot to change a tag&apos;s color, click the name to
                  rename. Drag the handle to arrange them yourself, and the
                  sidebar follows this order.
                </p>
                <SortMenu
                  options={TAG_SORTS}
                  value={tagSort}
                  onChange={changeTagSort}
                  reversed={tagReversed}
                  onReversedChange={changeTagReversed}
                />
              </div>
            <DndContext
              id="settings-tags"
              sensors={tagDragSensors}
              collisionDetection={closestCenter}
              onDragEnd={handleTagDragEnd}
            >
              <SortableContext
                items={sortedTags.map((t) => t.id)}
                strategy={rectSortingStrategy}
              >
                <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {sortedTags.map((t) => (
                    <SortableTagRow key={t.id} tag={t} />
                  ))}
                </div>
              </SortableContext>
            </DndContext>
            <div className="flex max-w-xl gap-2">
              <Input
                value={tagName}
                onChange={(e) => setTagName(e.target.value)}
                placeholder="New tag name"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && tagName.trim()) {
                    startTransition(async () => {
                      const res = await trySave(() => addTagAction(tagName));
                      if (!res) return;
                      setTagName("");
                      router.refresh();
                    });
                  }
                }}
              />
              <Button
                onClick={() =>
                  startTransition(async () => {
                    const res = await trySave(() => addTagAction(tagName));
                    if (!res) return;
                    setTagName("");
                    router.refresh();
                  })
                }
              >
                Add
              </Button>
            </div>

            <div className="mt-5 border-t border-border/60 pt-4">
              <SettingRow
                label="Number keys jump between spaces"
                description="1 Home, 2 Tasks, 3 Notes, and on down the sidebar to 8. While this is on, a capture cannot start with 1 to 8, the key goes to the sidebar instead. Everything after the first character still goes to the bar."
              >
                <Switch
                  checked={settings?.spaceShortcuts ?? true}
                  onCheckedChange={(v) => update({ spaceShortcuts: v })}
                />
              </SettingRow>

              <p className="mb-3 mt-4 font-mono text-[10px] font-semibold uppercase tracking-widest text-faint2">
                Housekeeping
              </p>
              <SettingRow
                label="Auto-clean unused tags"
                description="Once a day, remove tags that nothing references and that are older than the window below. Off by default."
              >
                <Switch
                  checked={settings?.tagAutoClean ?? false}
                  onCheckedChange={(v) => update({ tagAutoClean: v })}
                />
              </SettingRow>
              {settings?.tagAutoClean && (
                <div className="border-t border-border/60 py-3">
                  <label className="mb-1.5 block text-sm text-ink">
                    Only clean tags unused for
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={1}
                      max={365}
                      className="w-24 rounded-lg border border-border bg-surface px-3 py-2 text-sm"
                      value={settings?.tagAutoCleanDays ?? 30}
                      onChange={(e) =>
                        update({
                          tagAutoCleanDays: Math.min(
                            365,
                            Math.max(1, Number(e.target.value) || 30),
                          ),
                        })
                      }
                    />
                    <span className="text-sm text-muted">days</span>
                  </div>
                </div>
              )}
              <div className="border-t border-border/60 pt-3">
                <p className="mb-2 text-[12px] leading-relaxed text-faint">
                  Or clean once, right now. You can undo it straight after.
                </p>
                <CleanTagsButton />
              </div>
            </div>
          </SettingsSection>
            </SettingsGroupBlock>

            <SettingsGroupBlock id="data" label="Data">
          <SettingsSection
            className="mb-6"
            title="Data"
            description="Take a copy with you, or close the account for good."
          >
            <DataSection
              userEmail={userEmail}
              deletionBlock={deletionBlock}
              starter={starter}
            />
          </SettingsSection>

            </SettingsGroupBlock>

          </div>
        </div>
      </div>
    </>
  );
}

/**
 * The order Settings reads in, top to bottom.
 *
 * Grouped by what you are trying to change rather than by which component
 * owns it: who you are, how it looks, where things start, the shape of the
 * workspace, then the two that are their own errands. Eleven panels in one
 * undifferentiated scroll meant the only way to find anything was to read
 * everything.
 */
const SETTINGS_GROUPS: SettingsGroup[] = [
  { id: "account", label: "Account", short: "Account" },
  { id: "appearance", label: "Appearance", short: "Appearance" },
  { id: "defaults", label: "Defaults", short: "Defaults" },
  { id: "workspace", label: "Workspace", short: "Workspace" },
  { id: "connections", label: "Connections", short: "Connections" },
  { id: "tags", label: "Tags", short: "Tags" },
  { id: "data", label: "Data", short: "Data" },
];

/** The same, with the part only an owner has. */
const OWNER_GROUPS: SettingsGroup[] = [
  SETTINGS_GROUPS[0],
  { id: "people", label: "People", short: "People" },
  ...SETTINGS_GROUPS.slice(1),
];

/** Mon-first weekday toggles for the auto-switch schedule (values = JS getDay). */
const WORKDAY_ORDER: { day: number; label: string }[] = [
  { day: 1, label: "M" },
  { day: 2, label: "T" },
  { day: 3, label: "W" },
  { day: 4, label: "T" },
  { day: 5, label: "F" },
  { day: 6, label: "S" },
  { day: 0, label: "S" },
];

function WorkDaysPicker({
  value,
  onChange,
}: {
  value: number[];
  onChange: (days: number[]) => void;
}) {
  const toggle = (day: number) => {
    const next = value.includes(day)
      ? value.filter((d) => d !== day)
      : [...value, day];
    onChange(next.sort((a, b) => a - b));
  };
  return (
    <div className="flex gap-1">
      {WORKDAY_ORDER.map(({ day, label }, i) => {
        const active = value.includes(day);
        return (
          <button
            key={`${day}-${i}`}
            type="button"
            onClick={() => toggle(day)}
            aria-pressed={active}
            className={cn(
              "h-8 w-8 rounded-lg border font-mono text-[11px] font-bold transition-colors",
              active
                ? "border-ink bg-ink text-background"
                : "border-border bg-surface2 text-faint hover:border-faint hover:text-ink",
            )}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

/** Editable tag row: cycle color via the dot, rename inline, delete (non-default). */
/**
 * A TagRow that can be picked up. The handle is the only drag surface, so the
 * rename input and colour dot keep working as plain clicks; while a row is in
 * flight it goes translucent and its neighbours shuffle around it.
 */
function SortableTagRow({ tag }: { tag: Tag }) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: tag.id });
  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition: transition ?? undefined,
      }}
      className={cn(isDragging && "z-10 opacity-60")}
    >
      <TagRow
        tag={tag}
        handle={
          <button
            type="button"
            aria-label={`Reorder ${tag.name}`}
            className="-ml-1 shrink-0 cursor-grab touch-none rounded p-0.5 text-faint2 transition-colors hover:text-faint active:cursor-grabbing"
            {...attributes}
            {...listeners}
          >
            <GripVertical className="h-3.5 w-3.5" />
          </button>
        }
      />
    </div>
  );
}

function TagRow({ tag, handle }: { tag: Tag; handle?: ReactNode }) {
  const blocked = tagDeleteBlock(tag);
  const [, startTransition] = useTransition();
  const { remove } = useRemoval();
  const confirm = useConfirm();
  const [draft, setDraft, flushName, cancelName] = useAutosaveDraft(
    tag.name,
    tag.id,
    useCallback(
      (id: string, name: string) => updateTagAction({ id, name }),
      [],
    ),
    { delay: null, required: true },
  );

  const cycleColor = () => {
    const idx = TAG_PALETTE.indexOf(tag.color as (typeof TAG_PALETTE)[number]);
    const next = TAG_PALETTE[(idx + 1) % TAG_PALETTE.length];
    startTransition(async () => {
      await trySave(() => updateTagAction({ id: tag.id, color: next }));
    });
  };

  const handleDelete = async () => {
    const ok = await confirm({
      title: `Delete tag "${tag.name}"?`,
      description: "It will be removed from every task and note that uses it.",
      confirmLabel: "Delete",
      destructive: true,
    });
    if (!ok) return;
    // Gone from the list at once; a refused or lost delete brings it back.
    remove(
      removalKey.tag(tag.id),
      () => deleteTagAction(tag.id),
      () => toast.success("Tag deleted"),
    );
  };

  return (
    <div className="group flex items-center gap-2 rounded-lg border border-border/70 bg-background/40 px-3 py-2 text-sm">
      {handle}
      <button
        type="button"
        onClick={cycleColor}
        className="h-3.5 w-3.5 shrink-0 rounded-full ring-offset-1 transition-transform hover:scale-125 focus-visible:ring-2 focus-visible:ring-faint"
        style={{ background: paint(tag.color) }}
        aria-label={`Change color of ${tag.name}`}
        title="Click to change color"
      />
      <input
        value={draft}
        onChange={(e) => {
          // Written to the box here, or React moves the caret to the end when a capital changes the text.
          const box = e.target;
          const caret = box.selectionStart;
          box.value = box.value.toLowerCase();
          box.setSelectionRange(caret, caret);
          setDraft(box.value);
        }}
        onBlur={flushName}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            cancelName();
            e.currentTarget.blur();
          }
        }}
        maxLength={40}
        aria-label={`Rename tag ${tag.name}`}
        className="min-w-0 flex-1 truncate rounded border border-transparent bg-transparent px-1 py-0.5 lowercase outline-none transition-colors hover:border-border focus:border-faint"
      />
      {/* One rule for the button and the server: a tag that cannot be
          deleted says why instead of offering a button that then refuses. */}
      {blocked ? (
        <span
          className="ml-auto shrink-0 font-mono text-[10px] text-faint"
          title={blocked}
        >
          {isBuiltInTag(tag) ? "built in" : "project"}
        </span>
      ) : (
        <DeleteButton
          onClick={handleDelete}
          label={`Delete tag ${tag.name}`}
          revealOnHover
          className="ml-auto"
        />
      )}
    </div>
  );
}

/**
 * One filter value, on or off, as a default rather than a live filter.
 *
 * Deliberately the same shape as the chips in the Filter menu: this sets
 * where that menu starts, so it should look like the thing it configures.
 */
function FilterDefaultChip({
  label,
  on,
  onClick,
}: {
  label: string;
  on: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "rounded-[7px] border px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors",
        on
          ? "border-primary bg-primary/[0.12] text-primary"
          : "border-border bg-surface text-muted hover:border-faint",
      )}
    >
      {label}
    </button>
  );
}
