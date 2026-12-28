import {
  listNotes,
  listProjects,
  listTags,
  listTasks,
} from "@/lib/sharing/access";
import { listHabits } from "@/lib/db/habits";
import { listHabitEntries } from "@/lib/db/habitEntries";
import { listGoals } from "@/lib/db/goals";
import { listAgenda } from "@/lib/db/agenda";
import {
  listExternalEventBodies,
  listExternalEvents,
  listFeeds,
} from "@/lib/db/calendar-feeds";
import { externalToAgenda, type AgendaEntry } from "@/lib/linked-agenda";
import { getUser } from "@/lib/db/users";
import { getSettings } from "@/lib/db/settings";
import { LIFE_SPAN_DEFAULT } from "@/lib/life-constants";
import {
  dayDonePercent,
  openTaskCount,
  habitsDoneToday,
  topStreak,
} from "@/lib/metrics";
import { iso } from "@/lib/date";
import { isLate, isOn } from "@/lib/task-dates";
import { habitStreak, normalizeHabitFrequency } from "@/lib/habit-visibility";
import { resolveTimezoneFromSettings } from "@/lib/timezone-server";
import { withLiveProgress } from "@/lib/goal-sync";
import { sortProjects } from "@/lib/collection-sort";
import {
  DEFAULT_LIFE_VIEW,
  filterByLifeView,
  filterGoalsByLifeView,
  type LifeView,
} from "@/lib/life-area";
import { cache } from "react";
import { requireUserId } from "@/lib/auth/session";
import { sharedMark } from "@/lib/sharing/mark-server";
import { isOnMyPlate, notesPerProject } from "@/lib/sharing/rules";
import { countTagUse } from "@/lib/omni-suggest";
import type { Settings } from "@/lib/schemas";

export type LoadAppDataOptions = {
  lifeView?: LifeView;
};

type CoreCollections = {
  allTasks: Awaited<ReturnType<typeof listTasks>>;
  allHabits: Awaited<ReturnType<typeof listHabits>>;
  allHabitEntries: Awaited<ReturnType<typeof listHabitEntries>>;
  allGoals: Awaited<ReturnType<typeof listGoals>>;
  allProjects: Awaited<ReturnType<typeof listProjects>>;
  tags: Awaited<ReturnType<typeof listTags>>;
  allNotes: Awaited<ReturnType<typeof listNotes>>;
  calendarFeeds: Awaited<ReturnType<typeof listFeeds>>;
  user: Awaited<ReturnType<typeof getUser>>;
  settings: Awaited<ReturnType<typeof getSettings>>;
  sharedMark: string | null;
};

/**
 * Shared DB reads — deduped (React cache) across the layout shell + the page in
 * one request, and issued as a SINGLE parallel batch, so the page does no extra
 * round-trip after the layout. That matters over a high-latency link.
 *
 * Meetings are deliberately NOT here. Two of the ten pages render an agenda,
 * and the events are by far the heaviest thing we store, so the other eight
 * were paying for a megabyte they threw away. See fetchAgenda.
 */
const fetchCoreCollections = cache(
  async (userId: string): Promise<CoreCollections> => {
    if (process.env.DATA_SOURCE === "mongodb") {
      const { warmMongoConnection } = await import("@/lib/mongodb");
      await warmMongoConnection();
    }

    // Before the batch, never beside it: a change that lands in between is then
    // in the page and not in the mark, which costs a second look, not a miss.
    const mark = await sharedMark(userId);

    const [
      allTasks,
      allHabits,
      allHabitEntries,
      allGoals,
      allProjects,
      tags,
      allNotes,
      calendarFeeds,
      user,
      settings,
    ] = await Promise.all([
      listTasks(userId),
      listHabits(userId),
      listHabitEntries(userId),
      listGoals(userId),
      listProjects(userId),
      listTags(userId),
      listNotes(userId),
      listFeeds(userId),
      getUser(userId),
      getSettings(userId),
    ]);

    return {
      allTasks,
      allHabits,
      allHabitEntries,
      allGoals,
      allProjects,
      tags,
      allNotes,
      calendarFeeds,
      user,
      settings,
      sharedMark: mark,
    };
  },
);

/**
 * Your meetings AND the ones mirrored from subscribed calendars.
 *
 * Merged here rather than per page: every surface that already knows how to
 * draw a meeting then draws these too without being told they exist, which is
 * the whole point of mirroring them into the same shape.
 *
 * Separate from the core batch because it is the expensive read and almost
 * nothing needs it. `calendarFeeds` comes from the core batch, which is
 * already in flight by the time this runs, so asking for it again costs
 * nothing — React's cache hands back the same promise.
 */
const fetchAgenda = cache(async (userId: string): Promise<AgendaEntry[]> => {
  const [ownAgenda, externalEvents, core] = await Promise.all([
    listAgenda(userId),
    listExternalEvents(userId),
    fetchCoreCollections(userId),
  ]);
  return [
    ...ownAgenda,
    ...externalToAgenda(
      externalEvents,
      core.calendarFeeds,
      core.settings?.hiddenMeetingWords ?? [],
    ),
  ];
});

function shellFromCore(
  core: CoreCollections,
  lifeView: LifeView,
  timezone: string,
) {
  const tasks = filterByLifeView(core.allTasks, lifeView);
  const habits = filterByLifeView(core.allHabits, lifeView);
  // One order everywhere a project is listed: the rail, the home widget, the
  // pickers and Tasks grouped by project all read this. Sorted on the tasks
  // in view, the same ones the rail counts its progress from, so a project
  // shared by both sides of life sits where its visible work puts it.
  const projects = sortProjects(
    filterByLifeView(core.allProjects, lifeView),
    core.settings?.projectSort ?? "created",
    (core.settings?.sortReversed ?? []).includes("project"),
    tasks,
  );
  const notes = filterByLifeView(core.allNotes, lifeView);
  // Goals were the one collection left out of this, so switching to Work still
  // showed every personal goal. They filter on their category rather than the
  // shared lifeArea field — see goalLifeArea.
  const goals = filterGoalsByLifeView(core.allGoals, lifeView);
  // Somebody else's tasks this person can only look at show on their board and in search, not in a day or a list to do.
  const plate = tasks.every(isOnMyPlate) ? tasks : tasks.filter(isOnMyPlate);

  return {
    tasks: plate,
    allTasks: tasks,
    habits,
    goals,
    projects,
    // Every project, whatever side of life is showing: what decides whether a tag still has one.
    allProjectIds: core.allProjects.map((p) => p.id),
    tags: core.tags,
    notes,
    user: core.user,
    settings: core.settings,
    calendarFeeds: core.calendarFeeds,
    lifeView,
    timezone,
    sharedMark: core.sharedMark,
    // Counted over every note, whatever side of life is showing: the switch that shares them says how many go.
    noteCounts: notesPerProject(core.allNotes, core.tags),
    // Over every task and note too: a tag typed on the phone can name a project from the other side of life.
    tagUse: countTagUse(core.allTasks, core.allNotes, core.tags),
    counts: {
      openTasks: openTaskCount(plate),
      notes: notes.filter((n) => !n.hidden).length,
      habits: habits.length,
      goals: goals.length,
      projects: projects.length,
    },
    birthDate: core.settings?.birthDate ?? null,
    lifeSpanYears: core.settings?.lifeSpanYears ?? LIFE_SPAN_DEFAULT,
  };
}

/** Lightweight data for the app shell (sidebar, omnibar). Skips habit entries, agenda, stats. */
/**
 * The goals in view with the progress they add up to now, the number the Goals
 * page shows. It rolls up from every linked project, habit and task, so a work
 * project feeding a personal goal still counts while you look at Personal. A
 * followed tag deleted in another tab must not count as a 0% part.
 */
function withLiveGoals<G extends { id: string; progress: number; trackTagIds: string[] }>(
  core: Awaited<ReturnType<typeof fetchCoreCollections>>,
  goals: G[],
): G[] {
  const tagIds = new Set(core.tags.map((t) => t.id));
  return withLiveProgress(
    goals.map((g) => ({
      ...g,
      trackTagIds: g.trackTagIds.filter((id) => tagIds.has(id)),
    })),
    core.allProjects,
    core.allHabits,
    core.allHabitEntries,
    core.allTasks,
  );
}

const loadShellDataForView = cache(async (lifeView: LifeView) => {
  const userId = await requireUserId();
  const core = await fetchCoreCollections(userId);
  const timezone = await resolveTimezoneFromSettings(core.settings);
  const shell = shellFromCore(core, lifeView, timezone);
  // Quick find shows a goal's percent: the same live one as the Goals page.
  return { ...shell, goals: withLiveGoals(core, shell.goals) };
});

const loadAppDataForView = cache(async (lifeView: LifeView) => {
  const userId = await requireUserId();
  // Reuse the filtered, sorted collections and goal rollups from the layout.
  const [shell, core] = await Promise.all([
    loadShellDataForView(lifeView),
    fetchCoreCollections(userId),
  ]);
  const { tasks, habits, timezone } = shell;
  const { allHabitEntries } = core;

  const habitIds = new Set(habits.map((h) => h.id));
  const habitEntries = allHabitEntries.filter((e) => habitIds.has(e.habitId));

  const td = iso(new Date(), timezone);
  const carryover = filterByLifeView(
    core.allTasks.filter(
      (t) =>
        isOnMyPlate(t) &&
        isLate(t, td) &&
        // Worked on today: it is on today's list already.
        !isOn(t, td),
    ),
    lifeView,
  );

  return {
    ...shell,
    habitEntries,
    today: td,
    todayTasks: tasks.filter((t) => isOn(t, td)),
    carryover,
    stats: {
      dayPct: dayDonePercent(tasks, habits, habitEntries, td),
      habitsLabel: habitsDoneToday(habits, habitEntries, td).label,
      topStreak: topStreak(habits, habitEntries, (set, h) =>
        // Compare like with like: a weekly habit's streak counts weeks.
        habitStreak(
          normalizeHabitFrequency(h.frequency.type),
          set,
          core.settings?.weekStart ?? "mon",
          td,
          h.frequency,
        ),
      ),
    },
  };
});

/**
 * Everything loadAppData has, plus the meetings — for the two surfaces that
 * draw an agenda.
 *
 * `bodies` holds the invite text for `bodyDate` only, keyed by event id: a
 * body is two or three kilobytes and only the day on screen ever renders one.
 * The rest arrive from meetingBodiesAction as the user moves between days.
 */
const loadAgendaDataForView = cache(
  async (lifeView: LifeView, bodyDate: string) => {
    const userId = await requireUserId();
    const page = loadAppDataForView(lifeView);
    const [base, all, bodies] = await Promise.all([
      page,
      fetchAgenda(userId),
      page.then(({ today }) => {
        const day = bodyDate || today;
        return listExternalEventBodies(userId, day, day);
      }),
    ]);
    return {
      ...base,
      agenda: filterByLifeView(all, lifeView),
      bodies,
    };
  },
);

export async function loadShellData(options: LoadAppDataOptions = {}) {
  return loadShellDataForView(options.lifeView ?? DEFAULT_LIFE_VIEW);
}

export async function loadAppData(options: LoadAppDataOptions = {}) {
  return loadAppDataForView(options.lifeView ?? DEFAULT_LIFE_VIEW);
}

export async function loadAgendaData(
  options: LoadAppDataOptions & { bodyDate?: string } = {},
) {
  return loadAgendaDataForView(
    options.lifeView ?? DEFAULT_LIFE_VIEW,
    options.bodyDate ?? "",
  );
}

export type ShellData = Awaited<ReturnType<typeof loadShellData>>;
export type AppData = Awaited<ReturnType<typeof loadAppData>>;
export type AgendaData = Awaited<ReturnType<typeof loadAgendaData>>;
export type AppSettings = Settings | null;
