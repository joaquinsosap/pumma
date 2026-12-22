import { describe, expect, it } from "vitest";
import { caretAfter, mergeText, wasSeen } from "@/lib/merge-text";

const text = (...lines: string[]) => lines.join("\n");

describe("one person writing", () => {
  it("is just their text", () => {
    for (const [old, next] of [
      ["", "First words"],
      ["Buy milk", ""],
      ["Buy milk", "Buy oat milk"],
      [text("a", "b", "c"), text("c", "a")],
      [text("a", "a", "a"), text("a", "a", "b", "a")],
    ]) {
      expect(mergeText(old, old, next)).toBe(next);
      expect(mergeText(old, next, old)).toBe(next);
      expect(mergeText(old, next, next)).toBe(next);
    }
  });
});

describe("two people writing at once", () => {
  it("keeps changes to different lines", () => {
    expect(
      mergeText(
        text("Intro", "Plan", "End"),
        text("Intro, by Ana", "Plan", "End"),
        text("Intro", "Plan", "End", "PS by me"),
      ),
    ).toBe(text("Intro, by Ana", "Plan", "End", "PS by me"));
  });

  it("keeps changes to different words of one line", () => {
    expect(
      mergeText(
        "Buy milk and eggs at the shop",
        "Buy oat milk and eggs at the shop",
        "Buy milk and eggs at the market",
      ),
    ).toBe("Buy oat milk and eggs at the market");
  });

  it("keeps the line twice, theirs first, when both changed the same words", () => {
    expect(mergeText("Meet at 5", "Meet at 6", "Meet at 7")).toBe(
      text("Meet at 6", "Meet at 7"),
    );
  });

  it("doesn't mix up two sentences written at the end of the same line", () => {
    expect(mergeText("Hello", "Hello from Ana", "Hello from Olga")).toBe(
      text("Hello from Ana", "Hello from Olga"),
    );
  });

  it("lets both go on writing after a line was kept twice", () => {
    const stored = mergeText("Hello", "Hello A", "Hello B");
    // Ana's box still holds only her own line, and she adds to it.
    const next = mergeText("Hello A", stored, "Hello A and more");
    expect(next).toBe(text("Hello A and more", "Hello B"));
    // Then the other one adds to theirs.
    expect(mergeText(stored, next, text("Hello A", "Hello B too"))).toBe(
      text("Hello A and more", "Hello B too"),
    );
  });

  it("puts both in an empty box", () => {
    expect(mergeText("", "Ana's words", "Mine")).toBe(
      text("Ana's words", "Mine"),
    );
  });

  it("keeps words written into a line the other one took out", () => {
    expect(
      mergeText(text("a", "b", "c"), text("a", "c"), text("a", "b, but better", "c")),
    ).toBe(text("a", "b, but better", "c"));
    expect(mergeText("Buy milk", "", "Buy milk and eggs")).toBe(
      "Buy milk and eggs",
    );
  });

  it("takes a line out when only one of them did", () => {
    expect(
      mergeText(text("a", "b", "c"), text("a", "c"), text("a", "b", "c", "d")),
    ).toBe(text("a", "c", "d"));
  });

  it("puts in once what both wrote the same", () => {
    expect(mergeText(text("a", "z"), text("a", "b", "z"), text("a", "b", "z", "!"))).toBe(
      text("a", "b", "z", "!"),
    );
  });

  it("reads the line ends of a text that came from Windows", () => {
    expect(mergeText("a\r\nb", "a\r\nb\r\nc", "A\nb")).toBe(text("A", "b", "c"));
  });

  it("keeps two whole texts too long to compare", () => {
    const many = (word: string) =>
      Array.from({ length: 1100 }, (_, i) => `${word} ${i}`).join("\n");
    const both = mergeText(many("old"), many("ana"), many("me"));
    expect(both).toBe(text(many("ana"), many("me")));
  });

  it("never drops a word either of them wrote", () => {
    // A small fixed sequence, so a failure comes back the same every time.
    let seed = 7;
    const pick = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    let made = 0;
    const change = (old: string[], who: string) => {
      const lines = [...old];
      const wrote: string[] = [];
      for (let n = 1 + pick(3); n > 0; n--) {
        const word = `${who}${made++}`;
        const at = pick(lines.length + 1);
        const what = pick(3);
        if (what === 0) lines.splice(at, 0, word);
        else if (what === 1 && at < lines.length) lines[at] += ` ${word}`;
        else if (at < lines.length) {
          lines.splice(at, 1);
          continue;
        } else continue;
        wrote.push(word);
      }
      return { lines, wrote: wrote.filter((w) => lines.join(" ").includes(w)) };
    };
    for (let round = 0; round < 500; round++) {
      const old = Array.from({ length: pick(6) }, (_, i) => `line ${i}`);
      const ana = change(old, "ana");
      const me = change(old, "me");
      const words = mergeText(
        old.join("\n"),
        ana.lines.join("\n"),
        me.lines.join("\n"),
      ).split(/\s+/);
      for (const word of [...ana.wrote, ...me.wrote]) {
        expect(words).toContain(word);
      }
    }
  });
});

describe("whether somebody else wrote since", () => {
  it("knows a text it was written over, however it was trimmed on the way", () => {
    expect(wasSeen("My note", ["old", "My note "])).toBe(true);
    expect(wasSeen("a\r\nb", ["a\nb"])).toBe(true);
    expect(wasSeen("Theirs", ["old", "mine"])).toBe(false);
    expect(wasSeen("Theirs", [])).toBe(false);
  });
});

describe("the caret, when the text under it changes", () => {
  /** The text with a bar where the caret is. */
  const moved = (before: string, after: string) => {
    const at = before.indexOf("|");
    const to = caretAfter(before.replace("|", ""), after, at);
    return `${after.slice(0, to)}|${after.slice(to)}`;
  };

  it("stays put when the change is after it", () => {
    expect(moved("My wo|rds", "My words\nAnd Ana's")).toBe(
      "My wo|rds\nAnd Ana's",
    );
  });

  it("moves along when the change is before it", () => {
    expect(moved("My words|", "Ana's line\nMy words")).toBe(
      "Ana's line\nMy words|",
    );
  });

  it("stays by its words when both sides changed", () => {
    expect(moved("Top\nmy te|xt\nEnd", "New top\nmy text\nNew end")).toBe(
      "New top\nmy te|xt\nNew end",
    );
  });

  it("takes the nearest of two places that read the same", () => {
    expect(moved("x\nsame|\ny", "z\nsame\ny\nand\nsame\ny")).toBe(
      "z\nsame|\ny\nand\nsame\ny",
    );
  });

  it("stays inside the text when its words are gone", () => {
    expect(moved("abcdef|", "zz")).toBe("zz|");
    expect(moved("|", "New")).toBe("|New");
  });
});
