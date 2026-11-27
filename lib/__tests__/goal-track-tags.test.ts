// A goal following tags: only your own ordinary tags are stored, and a followed tag can't vanish into a dead 0% part.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(),
}));

import { setGoalTrackTagsAction } from "@/lib/actions/goals";
import { cleanUnusedTagsAction, deleteTagAction } from "@/lib/actions/tags";
import { insertGoal } from "@/lib/db/memory/goals";
import { ensureLifeTags, insertTag } from "@/lib/db/memory/tags";
import { getCurrentUserId, getStore, resetStore } from "@/lib/store/memory";

const userId = getCurrentUserId();
const COLOR = "oklch(0.6 0.13 155)";

const goal = () =>
  insertGoal({
    userId,
    title: "Ship the game",
    category: "personal",
    metricLabel: "",
    progress: 0,
    targetDate: null,
    tagIds: [],
    trackTagIds: [],
    lifeArea: "personal",
    order: 0,
    createdAt: "2026-11-26",
  });

const tag = async (name: string) =>
  (await insertTag(userId, name, { projectId: null, isProjectPrimary: false, color: COLOR }))!;

const followed = (id: string) =>
  getStore().goals.find((g) => g._id === id)!.trackTagIds;

describe("a goal following tags", () => {
  beforeEach(async () => {
    resetStore();
    await ensureLifeTags(userId);
  });

  it("stores only this account's ordinary tags, once each", async () => {
    const g = await goal();
    const warlord = await tag("warlord");
    const personal = getStore().tags.find(
      (t) => t.userId === userId && t.name === "personal",
    )!;

    const res = await setGoalTrackTagsAction(g.id, [
      warlord.id,
      warlord.id,
      personal._id,
      "000000000000000000000000",
    ]);

    expect(res.ok).toBe(true);
    expect(followed(g.id)).toEqual([warlord.id]);
  });

  it("stops following a tag that gets deleted", async () => {
    const g = await goal();
    const warlord = await tag("warlord");
    await setGoalTrackTagsAction(g.id, [warlord.id]);

    await deleteTagAction(warlord.id);

    expect(followed(g.id)).toEqual([]);
  });

  it("keeps a followed tag through Clean unused tags, though no task carries it", async () => {
    const g = await goal();
    const warlord = await tag("warlord");
    const stray = await tag("stray");
    await setGoalTrackTagsAction(g.id, [warlord.id]);

    const res = await cleanUnusedTagsAction();

    expect(res.ok && res.data?.names).toEqual(["stray"]);
    expect(getStore().tags.some((t) => t._id === warlord.id)).toBe(true);
    expect(getStore().tags.some((t) => t._id === stray.id)).toBe(false);
    expect(followed(g.id)).toEqual([warlord.id]);
  });
});
