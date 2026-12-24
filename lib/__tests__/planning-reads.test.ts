// The reminder planner reads only its window. These hold the narrow reads to
// one rule: they plan exactly the reminders the whole collections would.
import { beforeEach, describe, expect, it } from "vitest";
import { getStore, resetStore, getCurrentUserId } from "@/lib/store/memory";
import { listTasks, listTasksForPlanning, insertTask } from "@/lib/db/memory/tasks";
import {
  insertFeed,
  listExternalEventsBetween,
  replaceFeedEvents,
} from "@/lib/db/memory/calendar-feeds";
import { DEFAULT_NOTIFICATION_SETTINGS, planNotifications } from "@/lib/notifications";

const userId = getCurrentUserId();
const FROM = "2026-12-01";
const TO = "2026-12-03";

function task(title: string, due: string | null, status: "todo" | "done" = "todo") {
  return insertTask({
    userId,
    title,
    description: "long text the planner never reads",
    subtasks: [{ id: "s1", title: "a step", done: false }],
    tagIds: [],
    priority: "med",
    status,
    due,
    projectId: null,
    goalId: null,
    lifeArea: "personal",
    order: 0,
    createdAt: "2026-11-01",
    completedAt: null,
  });
}

beforeEach(async () => {
  resetStore();
  getStore().tasks = [];
  await task("before", "2026-11-30T23:00");
  await task("first day, timed", "2026-12-01T09:00");
  await task("first day, no time", "2026-12-01");
  await task("last day, late", "2026-12-03T23:59");
  await task("last day, no time", "2026-12-03");
  await task("after", "2026-12-04");
  await task("finished", "2026-12-02T10:00", "done");
  await task("no date", null);
});

describe("listTasksForPlanning", () => {
  it("keeps open tasks due inside the window, both ends included", async () => {
    const titles = (await listTasksForPlanning(userId, FROM, TO)).map((t) => t.title);
    expect(titles.sort()).toEqual([
      "first day, no time",
      "first day, timed",
      "last day, late",
      "last day, no time",
    ]);
  });

  it("keeps a task that starts or runs inside the window, whenever it is due", async () => {
    const long = await task("long one", "2026-12-20");
    const { updateTask } = await import("@/lib/db/memory/tasks");
    const inWindow = async (start: string, end: string | null) => {
      await updateTask(userId, long.id, { start, end });
      return (await listTasksForPlanning(userId, FROM, TO)).some(
        (t) => t.id === long.id,
      );
    };
    expect(await inWindow("2026-12-02T09:00", null)).toBe(true);
    expect(await inWindow("2026-11-20", "2026-12-10")).toBe(true);
    expect(await inWindow("2026-12-05", "2026-12-10")).toBe(false);
  });

  it("leaves the long text behind", async () => {
    for (const t of await listTasksForPlanning(userId, FROM, TO)) {
      expect(t.description).toBe("");
      expect(t.subtasks).toEqual([]);
    }
  });

  it("plans the same reminders as every task would", async () => {
    const plan = (tasks: Awaited<ReturnType<typeof listTasks>>) =>
      planNotifications({
        userId,
        timeZone: "UTC",
        now: new Date("2026-12-01T00:00:00Z"),
        today: FROM,
        horizonEnd: TO,
        settings: { ...DEFAULT_NOTIFICATION_SETTINGS, tasksEnabled: true, digestEnabled: true },
        agenda: [],
        tasks,
      });
    const narrow = plan(await listTasksForPlanning(userId, FROM, TO));
    expect(narrow.length).toBeGreaterThan(0);
    expect(narrow).toEqual(plan(await listTasks(userId)));
  });
});

describe("listExternalEventsBetween", () => {
  it("returns the window's events with their invite bodies", async () => {
    getStore().externalEvents = [];
    const feed = await insertFeed({
      userId,
      label: "Work",
      url: "https://example.test/a.ics",
      lifeArea: "work",
      color: "var(--calendar)",
      enabled: true,
      lastSyncedAt: null,
      lastError: "",
      etag: "",
      lastModified: "",
      contentHash: "",
      createdAt: "2026-11-01",
    });
    const event = (date: string) => ({
      key: date,
      title: date,
      date,
      time: "09:00",
      durationMins: 30,
      allDay: false,
      location: "",
      notes: `join ${date}`,
    });
    await replaceFeedEvents(
      userId,
      feed.id,
      ["2026-11-30", FROM, TO, "2026-12-04"].map(event),
    );
    const got = await listExternalEventsBetween(userId, FROM, TO);
    expect(got.map((e) => [e.date, e.notes])).toEqual([
      [FROM, `join ${FROM}`],
      [TO, `join ${TO}`],
    ]);
  });
});
