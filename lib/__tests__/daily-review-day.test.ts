// Which days can be reviewed, and the plan saved for each one as it begins.
import { beforeEach, describe, expect, it } from "vitest";
import { reviewDay } from "@/lib/daily-review/day";
import { rememberDay, rememberDays } from "@/lib/daily-review/day-server";
import { changeReview, getReview } from "@/lib/db/daily-reviews";
import * as ownTasks from "@/lib/db/tasks";
import { insertSettings } from "@/lib/db/settings";
import { listTasks } from "@/lib/sharing/access";
import { getStore, newId, resetStore } from "@/lib/store/memory";
import { account, taskOf, type Account } from "./sharing-fixture";
import { DAY, TODAY, TZ } from "./daily-review-fixture";

describe("the day under review", () => {
  it("is yesterday, unless the address asks for an earlier one", () => {
    expect(reviewDay(undefined, TODAY)).toBe(DAY);
    expect(reviewDay("2026-12-18", TODAY)).toBe("2026-12-18");
  });

  it.each([
    ["today", TODAY],
    ["a day to come", "2027-01-05"],
    ["a day long gone", "2026-08-01"],
    ["no real date", "2026-11-31"],
    ["something else", "../../etc"],
    ["a list", ["2026-12-18"]],
  ])("is yesterday when asked for %s", (_what, asked) => {
    expect(reviewDay(asked, TODAY)).toBe(DAY);
  });

  it("crosses months and years", () => {
    expect(reviewDay(undefined, "2027-01-01")).toBe("2026-12-31");
  });
});

describe("the plan of a day", () => {
  let me: Account;
  beforeEach(async () => {
    resetStore();
    getStore().tasks = [];
    me = await account("Olga");
  });
  // Later than any stamp the store puts on a row while this runs.
  const morning = () => new Date(Date.now() + 1000);
  const remember = async (opened = true, now = morning()) =>
    rememberDay(me.id, await listTasks(me.id), "UTC", { opened, now });
  const dayOf = (at: Date) => at.toISOString().slice(0, 10);

  it("is saved once and then followed", async () => {
    const now = morning();
    const date = dayOf(now);
    const task = await ownTasks.insertTask(taskOf(me, { title: "A", due: date }));
    await remember(true, now);
    const first = await getReview(me.id, date);
    expect(first?.plan?.tasks).toMatchObject([{ taskId: task.id, now: "open" }]);
    expect(first?.opened).toBe(true);

    await remember(true, now);
    expect((await getReview(me.id, date))?.rev).toBe(first?.rev);

    await ownTasks.updateTask(me.id, task.id, { due: "2030-01-01" });
    await remember(true, now);
    expect((await getReview(me.id, date))?.plan?.tasks).toMatchObject([
      { taskId: task.id, now: "moved", movedTo: "2030-01-01", due: date },
    ]);
  });

  it("comes with that PUMMA was opened, and not when", async () => {
    const date = dayOf(morning());
    await ownTasks.insertTask(taskOf(me, { title: "A", due: date }));
    await remember();
    const [stored] = getStore().dailyReviews;
    expect(stored).toMatchObject({ opened: true, plan: { tasks: [{ due: date }] } });
    expect(JSON.stringify(stored)).not.toMatch(/\d{4}-\d{2}-\d{2}T/);
  });

  it("is saved by the clock for who used PUMMA lately, on their own calendar", async () => {
    const [seeded] = getStore().settings;
    const leo = await account("Leo");
    const gone = await account("Gone");
    for (const [who, timezone] of [
      [me, TZ],
      [leo, "Asia/Tokyo"],
    ] as const) {
      await insertSettings({ ...seeded, _id: newId(), userId: who.id, timezone });
    }
    const opened = (who: Account, date: string) =>
      changeReview(who.id, date, TZ, (r) => ({ ...r, opened: true }));
    await opened(me, "2026-12-20");
    await opened(leo, "2026-12-20");
    await opened(gone, "2026-11-01");

    // 01:00 on the 22nd in Montevideo, 13:00 in Tokyo.
    await rememberDays(new Date("2026-12-22T04:00:00.000Z"));
    // 22:00 on the 22nd in Montevideo, already the 23rd in Tokyo.
    await rememberDays(new Date("2026-12-23T01:00:00.000Z"));

    const days = (who: Account) =>
      getStore()
        .dailyReviews.filter((r) => r.userId === who.id && r.plan)
        .map((r) => r.date);
    expect(days(me)).toEqual(["2026-12-22"]);
    expect(days(leo)).toEqual(["2026-12-22", "2026-12-23"]);
    expect(days(gone)).toEqual([]);
    // The clock is not the person: it keeps nobody on the list.
    expect(
      getStore().dailyReviews.filter((r) => r.date > "2026-12-20" && r.opened),
    ).toEqual([]);
  });
});
