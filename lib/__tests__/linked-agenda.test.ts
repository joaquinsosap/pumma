import { describe, it, expect } from "vitest";
import { externalToAgenda } from "@/lib/linked-agenda";
import type { CalendarFeed, ExternalEvent } from "@/lib/schemas";

function feed(over: Partial<CalendarFeed> & { id: string }): CalendarFeed {
  return {
    userId: "u",
    label: "Work calendar",
    url: "https://example.test/cal.ics",
    lifeArea: "work",
    color: "var(--calendar)",
    enabled: true,
    lastSyncedAt: null,
    lastError: "",
    etag: "",
    lastModified: "",
    contentHash: "",
    createdAt: "2026-01-01",
    ...over,
  };
}

function event(over: Partial<ExternalEvent> & { id: string; title: string }): ExternalEvent {
  return {
    userId: "u",
    feedId: "f1",
    key: over.id,
    date: "2026-11-28",
    time: "12:00",
    durationMins: 30,
    allDay: false,
    location: "",
    notes: "",
    ...over,
  };
}

describe("externalToAgenda", () => {
  const feeds = [feed({ id: "f1" })];
  const events = [
    event({ id: "a", title: "Team Lunch" }),
    event({ id: "b", title: "Sprint review" }),
  ];

  it("mirrors every meeting from an enabled feed when no word hides it", () => {
    expect(externalToAgenda(events, feeds).map((e) => e.id)).toEqual(["a", "b"]);
  });

  it("drops a meeting whose title has one of the words", () => {
    expect(externalToAgenda(events, feeds, ["lunch"]).map((e) => e.id)).toEqual(["b"]);
  });

  it("still drops everything from a feed that is switched off", () => {
    const off = [feed({ id: "f1", enabled: false })];
    expect(externalToAgenda(events, off)).toEqual([]);
  });
});
