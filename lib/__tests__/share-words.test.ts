import { describe, expect, it } from "vitest";
import type { Tag } from "@/lib/schemas";
import {
  autoTitle,
  findingText,
  isAutoTitle,
  lastFinding,
  ownWords,
  sharedContent,
  withWords,
} from "@/lib/share/words";

const REEL = "https://www.instagram.com/reel/AbC/";
/** The kind of link Instagram's own share button gives. */
const FROM_INSTAGRAM = "https://www.instagram.com/share/AbC12dEfG";
const DAY = "2026-12-26";
const AT = { day: DAY, time: "23:10" };

const tag = (id: string, name: string, over: Partial<Tag> = {}): Tag => ({
  id,
  userId: "u",
  name,
  color: "#111111",
  isDefault: false,
  projectId: null,
  isProjectPrimary: false,
  order: 0,
  createdAt: DAY,
  ...over,
});
const TAGS = [tag("t1", "roblox"), tag("t2", "idea")];

describe("the name of a shared thing", () => {
  it("is what the app sent with it", () => {
    expect(sharedContent({ url: REEL, text: "How to light a scene" }, AT)).toEqual({
      title: "How to light a scene",
      description: "",
    });
  });

  it("is the start of a long text, which is kept whole below", () => {
    const text = "One two three four five six seven eight nine ten eleven twelve thirteen\nsecond line";
    const { title, description } = sharedContent({ url: REEL, text }, AT);
    expect(title).toBe("One two three four five six seven eight nine ten eleven twelve…");
    expect(description).toBe(text);
  });

  it("says what the link is when nobody said anything", () => {
    expect(sharedContent({ url: REEL, text: "" }, AT).title).toBe("Instagram reel, Dec 26, 23:10");
    expect(autoTitle("https://example.com/a", { day: "2027-01-02", time: "08:05" })).toBe(
      "example.com, Jan 2, 08:05",
    );
  });

  it("gets a number when several come in the same minute", () => {
    const taken = new Set<string>();
    const names = [1, 2, 3].map(() => {
      const title = autoTitle(FROM_INSTAGRAM, AT, taken);
      taken.add(title);
      return title;
    });
    expect(names).toEqual([
      "From Instagram, Dec 26, 23:10",
      "From Instagram, Dec 26, 23:10 (2)",
      "From Instagram, Dec 26, 23:10 (3)",
    ]);
    for (const name of names) expect(isAutoTitle(name, FROM_INSTAGRAM)).toBe(true);
  });

  it("is told apart from a name somebody gave", () => {
    expect(isAutoTitle("Instagram reel, Dec 26, 23:10", REEL)).toBe(true);
    expect(isAutoTitle("Instagram reel, lights", REEL)).toBe(false);
    expect(isAutoTitle("Instagram reel, Dec 26, 23:10 lights", REEL)).toBe(false);
    expect(isAutoTitle("Lights", REEL)).toBe(false);
  });

  it("is still known the way it was written before", () => {
    expect(isAutoTitle("Instagram reel, Dec 26", REEL)).toBe(true);
    expect(isAutoTitle("Instagram page, Dec 27", FROM_INSTAGRAM)).toBe(true);
    expect(isAutoTitle("Instagram page, Dec 27", REEL)).toBe(false);
  });
});

describe("why somebody kept it", () => {
  it("takes the #tags out of the words, known and new", () => {
    expect(ownWords("for the camp fights #roblox #lights", TAGS)).toEqual({
      text: "for the camp fights",
      tagIds: ["t1"],
      newTagNames: ["lights"],
      idea: false,
    });
  });

  it("hears #idea, whether they have that tag or not", () => {
    expect(ownWords("a game about trains #idea", TAGS)).toMatchObject({ idea: true, tagIds: [] });
    expect(ownWords("#idea", [])).toMatchObject({ idea: true, newTagNames: [], text: "" });
  });

  it("leaves days, hours and priorities in the sentence", () => {
    expect(ownWords("try it friday at 5pm !high", TAGS).text).toBe("try it friday at 5pm !high");
  });

  it("makes no tag out of a link or a word the capture bar owns", () => {
    const heard = ownWords("see https://example.com/a#part #today", TAGS);
    expect(heard.newTagNames).toEqual([]);
    expect(heard.text).toContain("https://example.com/a#part");
  });

  it("goes on top of what is there, once", () => {
    expect(withWords("caption", "why")).toBe("why\n\ncaption");
    expect(withWords("why\n\ncaption", "why")).toBe("why\n\ncaption");
    expect(withWords("", "why")).toBe("why");
    expect(withWords("caption", "")).toBe("caption");
  });
});

describe("what became of it", () => {
  const finding = { what: "It shows a lens trick.", verdict: "not taken", reason: "you use the same thing already" } as const;

  it("is written with its day and read back", () => {
    const text = findingText(finding, "2026-12-27");
    expect(text).toBe(
      "Checked Dec 27. It shows a lens trick.\nNot taken: you use the same thing already",
    );
    expect(lastFinding(`my words\n\n${text}`)).toBe("Not taken: you use the same thing already");
  });

  it("is the newest one, and nothing for a thing nobody checked", () => {
    const later = findingText({ ...finding, verdict: "taken", reason: "in The Daily" }, "2026-12-28");
    expect(lastFinding(`${findingText(finding, "2026-12-27")}\n\n${later}`)).toBe("Taken: in The Daily");
    expect(lastFinding("just words")).toBeNull();
  });
});
