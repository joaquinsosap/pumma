// First-login provisioning: every new account gets its own app-user doc,
// settings, life tags, and a thin set of examples — NOT the demo seed.
import "server-only";
import { insertUser } from "@/lib/db/users";
import { insertSettings, updateSettings } from "@/lib/db/settings";
import { ensureLifeTags, insertTag, listTags } from "@/lib/db/tags";
import { insertTask } from "@/lib/db/tasks";
import { insertNote } from "@/lib/db/notes";
import { insertHabit } from "@/lib/db/habits";
import { insertGoal } from "@/lib/db/goals";
import { insertProject } from "@/lib/db/projects";
import { buildStarterContent } from "@/lib/starter-content";
import { starterHash, type StarterEntry } from "@/lib/starter";
import { createSeedData } from "@/lib/seed";
import { insertAgendaItem } from "@/lib/db/agenda";
import { upsertNotification } from "@/lib/db/notifications";
import { LIFE_SPAN_DEFAULT } from "@/lib/life-constants";
import { iso } from "@/lib/date";
import { LIFE_TAG_COLORS } from "@/lib/life-area-sync";

/**
 * Load the big demo dataset instead of the thin starter set.
 *
 * A local switch, off everywhere else, so that a self-hosted install opens on
 * exactly what the hosted one does. Its reason to exist is development: a
 * heat grid with one day in it and a board with three cards tell you nothing
 * about how either behaves once they are full.
 */
function wantsSampleData(): boolean {
  const raw = (process.env.SAMPLE_DATA ?? "").trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes";
}

export async function bootstrapNewUser(user: {
  id: string;
  name?: string | null;
  email?: string | null;
}): Promise<void> {
  const today = iso();
  await insertUser({
    _id: user.id,
    name: user.name?.trim() || "there",
    email: user.email ?? undefined,
    createdAt: today,
  });
  await insertSettings({
    userId: user.id,
    theme: "light",
    look: null,
    defaultCaptureType: "task",
    defaultDueToday: true,
    taskNeedsProject: false,
    defaultTasksTab: "all" as const,
    defaultTasksGroup: "none" as const,
    defaultTasksStatus: [],
    defaultTasksPriority: [],
    defaultHabitFrequency: "daily" as const,
    nudgeHistory: {},
    nudgeAnswered: {},

    weekStart: "mon",
    birthDate: null,
    lifeSpanYears: LIFE_SPAN_DEFAULT,
    lifeCalendarFullView: false,
    showMeetingCodes: false,
    calendarLinkOffered: false,
    installOffered: false,
    notifyOffered: false,
    sortReversed: [],
    mcp: {
      enabled: false,
      allowCreate: true,
      allowUpdate: true,
      allowDelete: false,
      serveExternal: true,
    },
    notifications: {
      meetingsEnabled: true,
      meetingLeadMins: [10],
      tasksEnabled: true,
      taskLeadMins: 0,
      digestEnabled: false,
      digestTime: "09:00",
    },
    habitVisibleDays: 30,
    habitVisibleWeeks: 8,
    habitVisibleMonths: 3,
    timezone: "UTC", // refined by the client TimezoneSync cookie on first load
    aiApiKeyEnc: null,
    aiApiKeyLast4: null,
    jiraBaseUrlEnc: null,
    jiraTokenEnc: null,
    jiraTokenLast4: null,
    jiraStatusMapEnc: null,
    hiddenMeetingWordsEnc: null,
    aiProvider: "anthropic",
    aiModel: null,
    lifeAutoSwitch: false,
    workStart: "09:00",
    workEnd: "18:00",
    workDays: [1, 2, 3, 4, 5],
    lifeAutoOverrideMins: 60,
    spaceShortcuts: true,
    tagAutoClean: false,
    tagAutoCleanDays: 30,
    tagsCleanedAt: null,
    // Null: a brand-new account is exactly who the tour is for.
    dateOrder: "dmy" as const,
    tutorialSeenAt: null,
    // Filled in below, once there is something to record.
    starterManifest: null,
    taskSort: "priority",
    projectTaskSort: "priority",
    projectSort: "created",
    noteSort: "edited",
    tagSort: "custom",
  });
  await ensureLifeTags(user.id);
  await plantLifeProjects(user.id, today);

  const manifest = wantsSampleData()
    ? await plantSampleData(user.id)
    : await plantStarterContent(user.id);

  if (manifest.length) {
    await updateSettings(user.id, { starterManifest: manifest });
  }
}

/** Personal and Work, which "#personal" and "#work" file into; deletable, and outside the starter manifest so clearing examples keeps them. */
async function plantLifeProjects(userId: string, today: string) {
  const tags = await listTags(userId);
  for (const side of ["personal", "work"] as const) {
    const lifeTag = tags.find((t) => t.name === side);
    await insertProject({
      userId,
      title: side === "personal" ? "Personal" : "Work",
      description: "",
      color: LIFE_TAG_COLORS[side],
      progress: 0,
      label: "0/0",
      goalId: null,
      tagIds: lifeTag ? [lifeTag.id] : [],
      lifeArea: side,
      createdAt: today,
      ticketUrl: null,
    });
  }
}

/** The thin set: one real example per space. */
async function plantStarterContent(userId: string): Promise<StarterEntry[]> {
  const tags = await listTags(userId);
  const personal = tags.filter((t) => t.name === "personal").map((t) => t.id);
  const bundle = buildStarterContent(userId, personal);

  for (const doc of bundle.projects) await insertProject(doc);
  for (const doc of bundle.goals) await insertGoal(doc);
  for (const doc of bundle.habits) await insertHabit(doc);
  for (const doc of bundle.tasks) await insertTask(doc);
  for (const doc of bundle.notes) await insertNote(doc);

  return bundle.manifest;
}

/**
 * The demo dataset, for a local install with SAMPLE_DATA on.
 *
 * Reuses the seed the demo accounts get, minus its user and settings rows —
 * this account already has its own. Recorded in the manifest too, so the same
 * one-click clear empties it when you are done poking at it.
 */
async function plantSampleData(userId: string): Promise<StarterEntry[]> {
  const seed = createSeedData(userId);
  const manifest: StarterEntry[] = [];
  const record = (kind: StarterEntry["kind"], doc: { _id: string }) => {
    manifest.push({
      kind,
      id: doc._id,
      hash: starterHash(kind, doc as unknown as Record<string, unknown>),
    });
  };

  // The account already has its life tags, and a new tag gets a new id, so the seed's ids are swapped for real ones.
  const mine = await listTags(userId);
  const tagIdFor = new Map<string, string>();
  for (const tag of seed.tags) {
    const real =
      mine.find((t) => t.name === tag.name) ??
      (await insertTag(userId, tag.name, {
        projectId: tag.projectId,
        isProjectPrimary: tag.isProjectPrimary,
        color: tag.color,
      }));
    if (real) tagIdFor.set(tag._id, real.id);
  }
  const retagged = <T extends { tagIds: string[] }>(docs: T[]): T[] =>
    docs.map((doc) => ({
      ...doc,
      tagIds: doc.tagIds.flatMap((id) => tagIdFor.get(id) ?? []),
    }));

  for (const doc of retagged(seed.projects)) {
    await insertProject(doc);
    record("project", doc);
  }
  for (const doc of retagged(seed.goals)) {
    await insertGoal(doc);
    record("goal", doc);
  }
  for (const doc of retagged(seed.habits)) {
    await insertHabit(doc);
    record("habit", doc);
  }
  for (const doc of retagged(seed.tasks)) {
    await insertTask(doc);
    record("task", doc);
  }
  for (const doc of retagged(seed.notes)) {
    await insertNote(doc);
    record("note", doc);
  }
  for (const doc of seed.agenda) {
    await insertAgendaItem(doc);
    record("agenda", doc);
  }
  // Notifications are planted but NOT recorded. The manifest exists to offer
  // "remove the starter content you have not made your own", which is a
  // question about authored things — nobody writes a notification, and these
  // expire on their own within days anyway. Tracking them would mean asking
  // whether somebody had edited a record that is not editable.
  //
  // They are here at all so the bell is not empty on a first look: an empty
  // tray teaches nothing about what a notification is or that rows can be
  // opened and thrown away.
  for (const doc of seed.notifications) {
    await upsertNotification(doc);
  }
  return manifest;
}
