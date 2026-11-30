// Publishers that never answer "not modified" send the whole calendar every
// time. The rule: the same events are not written twice, and not counted as a
// change.
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as feeds from "@/lib/db/memory/calendar-feeds";
import { getStore, resetStore, getCurrentUserId } from "@/lib/store/memory";
import { addDays, iso } from "@/lib/date";

const replaced = vi.fn();
vi.mock("@/lib/db/calendar-feeds", async () => {
  const memory = await import("@/lib/db/memory/calendar-feeds");
  return {
    ...memory,
    replaceFeedEvents: (...args: Parameters<typeof memory.replaceFeedEvents>) => {
      replaced();
      return memory.replaceFeedEvents(...args);
    },
  };
});
vi.mock("@/lib/outbound-guard", () => ({ resolvesToPublicAddress: async () => true }));
const refreshed = vi.fn();
vi.mock("@/lib/notifications-server", () => ({
  refreshNotifications: async () => refreshed(),
}));

const { syncFeed, syncStaleFeeds } = await import("@/lib/ics-sync");

const userId = getCurrentUserId();
const day = iso(addDays(1)).replaceAll("-", "");

function calendar(title: string, stamp: string) {
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:one@example.test",
    `DTSTAMP:${stamp}`,
    `DTSTART:${day}T090000Z`,
    `DTEND:${day}T093000Z`,
    `SUMMARY:${title}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
}

let body = "";
let status = 200;
vi.stubGlobal("fetch", async () => new Response(status === 304 ? null : body, { status }));

let feedId = "";
beforeEach(async () => {
  resetStore();
  getStore().calendarFeeds = [];
  getStore().externalEvents = [];
  replaced.mockClear();
  refreshed.mockClear();
  status = 200;
  feedId = (
    await feeds.insertFeed({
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
    })
  ).id;
  body = calendar("Standup", "20261101T000000Z");
});

describe("a calendar that has not changed", () => {
  it("is written once, even when the publisher restamps the file", async () => {
    expect(await syncFeed(userId, feedId, "UTC")).toMatchObject({ ok: true, unchanged: false });
    const ids = getStore().externalEvents.map((e) => e._id);
    body = calendar("Standup", "20261102T000000Z");
    expect(await syncFeed(userId, feedId, "UTC")).toMatchObject({ ok: true, unchanged: true });
    expect(replaced).toHaveBeenCalledTimes(1);
    expect(getStore().externalEvents.map((e) => e._id)).toEqual(ids);
  });

  it("is written again when an event changes", async () => {
    await syncFeed(userId, feedId, "UTC");
    body = calendar("Standup, moved", "20261101T000000Z");
    expect(await syncFeed(userId, feedId, "UTC")).toMatchObject({ ok: true, unchanged: false });
    expect(getStore().externalEvents.map((e) => e.title)).toEqual(["Standup, moved"]);
  });

  it("is written again after a write that failed half way", async () => {
    await syncFeed(userId, feedId, "UTC");
    const first = body;
    body = calendar("Standup, moved", "20261101T000000Z");
    replaced.mockImplementationOnce(() => {
      getStore().externalEvents = [];
      throw new Error("lost the database");
    });
    await syncFeed(userId, feedId, "UTC");
    body = first;
    await syncFeed(userId, feedId, "UTC");
    expect(getStore().externalEvents.map((e) => e.title)).toEqual(["Standup"]);
  });

  it("is written once when two syncs overlap, as two tabs or a tab and the button do", async () => {
    const [a, b] = await Promise.all([
      syncFeed(userId, feedId, "UTC"),
      syncFeed(userId, feedId, "UTC"),
    ]);
    expect(a).toEqual(b);
    expect(replaced).toHaveBeenCalledTimes(1);
    expect(getStore().externalEvents).toHaveLength(1);
    // Done is done: the next ask fetches again.
    body = calendar("Standup, moved", "20261101T000000Z");
    await syncFeed(userId, feedId, "UTC");
    expect(getStore().externalEvents.map((e) => e.title)).toEqual(["Standup, moved"]);
  });

  it("is checked, but changes nothing and replans nothing", async () => {
    const sync = () => syncStaleFeeds(userId, "UTC", true);
    expect(await sync()).toEqual({ synced: 1, changed: 1, failed: 0 });
    expect(await sync()).toEqual({ synced: 1, changed: 0, failed: 0 });
    status = 304;
    expect(await sync()).toEqual({ synced: 1, changed: 0, failed: 0 });
    expect(refreshed).toHaveBeenCalledTimes(1);
  });
});
