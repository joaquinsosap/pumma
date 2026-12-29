import { describe, expect, it } from "vitest";
import { dayNamed, dueSaid, toldBy } from "@/lib/daily-review/from";
import {
  cardOf,
  openShared,
  savedOnly,
  wholeTitle,
} from "@/lib/daily-review/tile";
import { reviewView } from "@/lib/daily-review/view";
import {
  DAY,
  NOW,
  TODAY,
  TZ,
  aCard,
  aReview,
  aRow,
  aTask,
  id,
} from "./daily-review-fixture";

const REEL = "https://www.instagram.com/share/example";
const from = { project: null, lock: null, date: DAY, timezone: TZ };
const reel = aTask({
  title: "From Instagram, Dec 21, 18:44",
  sourceUrl: REEL,
  sourceAt: NOW,
});

describe("the name of a task", () => {
  const description =
    "plan a week of dinners, with the shopping list, like the one I saved";

  it("is whole again when a capture cut it", () => {
    const title = "plan a week of dinners, with the shopping li…";
    expect(wholeTitle({ title, description })).toBe(description);
  });

  it("stays when the description says something else, or nothing was cut", () => {
    expect(wholeTitle({ title: "And then…", description })).toBe("And then…");
    expect(wholeTitle({ title: "Make a game", description })).toBe(
      "Make a game",
    );
  });

  it("is the first line, up to a length", () => {
    const long = `Build ${"x".repeat(400)}`;
    expect(wholeTitle({ title: "Build…", description: long })).toHaveLength(
      200,
    );
    expect(
      wholeTitle({ title: "Build…", description: "Build it\nand more" }),
    ).toBe("Build it");
  });
});

describe("a task on the card", () => {
  it("knows the reel it came from, and that it has no name yet", () => {
    expect(cardOf(reel, from)).toMatchObject({ link: REEL, unnamed: true });
    const named = { ...reel, title: "Try the tent" };
    expect(cardOf(named, from)).toMatchObject({ link: REEL, unnamed: false });
  });

  it("opens no link that is not safe, and calls none shared that was not", () => {
    const bad = { ...reel, sourceUrl: "javascript:alert(1)" };
    expect(cardOf(bad, from).link).toBeNull();
    expect(cardOf({ ...reel, sourceAt: null }, from).link).toBeNull();
  });

  it("counts its steps and says whether it was written down that day", () => {
    const subtasks = [
      { id: "a", title: "One", done: true },
      { id: "b", title: "Two", done: false },
    ];
    expect(cardOf(aTask({ subtasks, createdAt: DAY }), from)).toMatchObject({
      steps: { done: 1, all: 2 },
      isNew: true,
    });
    expect(cardOf(aTask({ createdAt: "2026-12-10" }), from).isNew).toBe(false);
  });
});

describe("work that asks nothing", () => {
  it("only saved tasks when every one is new and open", () => {
    const fresh = aCard({ isNew: true });
    expect(savedOnly([fresh])).toBe("You saved a new task");
    expect(savedOnly([fresh, fresh])).toBe("You saved 2 new tasks");
    expect(savedOnly([fresh, aCard()])).toBeNull();
    expect(savedOnly([aCard({ isNew: true, done: true })])).toBeNull();
    expect(savedOnly([])).toBeNull();
  });

  it("offers the reels that are still open to be ticked", () => {
    const open = aCard({ link: REEL });
    expect(
      openShared([open, aCard(), aCard({ link: REEL, done: true })]),
    ).toEqual([open]);
  });
});

describe("where a line comes from", () => {
  it("is the hour and the chat, without what the card shows itself", () => {
    expect(
      toldBy(
        'Worked on at 20:58, in "Node to punch swarm". Something was still left to do.',
      ),
    ).toEqual({ time: "20:58", chat: "Node to punch swarm", proof: "" });
    expect(
      toldBy("Worked on 3 times between 09:10 and 11:40. Its checks passed."),
    ).toEqual({
      time: "09:10 to 11:40",
      chat: null,
      proof: "Its checks passed.",
    });
    expect(
      toldBy(
        "Worked on 2 times between 09:10 and 09:10. It closed 1 card, changed 2 and tried 3.",
      ),
    ).toEqual({ time: "09:10", chat: null, proof: "" });
  });

  it("leaves the words of any other helper alone", () => {
    const why = "Two sessions on it, the file was saved";
    expect(toldBy(why)).toEqual({ time: null, chat: null, proof: why });
  });

  it("is named the way somebody says it", () => {
    expect(dayNamed(TODAY, TODAY)).toBe("Today");
    expect(dayNamed(DAY, TODAY)).toBe("Yesterday");
    expect(dayNamed("2026-12-18", TODAY)).toBe("Fri, Dec 18");
    expect(dueSaid("Due", `${DAY}T14:00`, TODAY)).toBe("Due yesterday, 14:00");
    expect(dueSaid("Due", "2026-12-18", TODAY)).toBe("Due Fri, Dec 18");
  });
});

describe("the chat of a line on the page", () => {
  const chatOf = (over: Parameters<typeof aRow>[0]) =>
    reviewView({
      date: DAY,
      today: TODAY,
      now: NOW,
      timezone: TZ,
      life: "both",
      review: aReview({ rows: [aRow({ why: "", ...over })] }),
      days: [],
      tasks: [aTask()],
      projects: [],
      tags: [],
      jira: false,
    });

  it("is the helper's name for it, until the person words it themselves", () => {
    expect(chatOf({ title: "Tent test" }).missing[0].chat).toBe("Tent test");
    expect(
      chatOf({ title: "My words", edited: true }).missing[0].chat,
    ).toBeNull();
  });

  it("comes with the task it is about", () => {
    const [row] = chatOf({ kind: "match", taskId: id(1), likely: null }).worked;
    expect(row).toMatchObject({
      card: { id: id(1), title: "Fix the sprinkler" },
    });
  });
});
