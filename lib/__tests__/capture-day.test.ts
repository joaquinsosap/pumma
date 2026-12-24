// The day a captured task gets when none was typed: no day said on purpose is no day, whatever the setting.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(),
}));

import { createFromOmni } from "@/lib/actions/tasks";
import { updateSettingsAction } from "@/lib/actions/settings";
import { ensureLifeTags } from "@/lib/db/memory/tags";
import { getCurrentUserId, getStore, resetStore } from "@/lib/store/memory";
import { userToday } from "@/lib/timezone-server";

const userId = getCurrentUserId();

const dayOf = async (text: string, due?: string | null) => {
  await createFromOmni({ text, type: "task", due });
  return getStore().tasks.find((t) => t.title === text)!.due;
};

describe("a task captured with no day in its words", () => {
  beforeEach(async () => {
    resetStore();
    await ensureLifeTags(userId);
    await updateSettingsAction({ defaultDueToday: true });
  });

  it("is for today when the bar says nothing about a day", async () => {
    expect(await dayOf("oil the gate")).toBe((await userToday()).today);
  });

  it("has none when the bar says none", async () => {
    expect(await dayOf("oil the gate", null)).toBeNull();
  });

  it("keeps the day that was picked", async () => {
    expect(await dayOf("oil the gate", "2027-01-12")).toBe("2027-01-12");
  });

  it("has none when the setting is off", async () => {
    await updateSettingsAction({ defaultDueToday: false });
    expect(await dayOf("oil the gate")).toBeNull();
  });
});
