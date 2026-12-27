import { describe, expect, it } from "vitest";
import { findLink, kindOf, linkKey, shareKey, siteOf } from "@/lib/share/link";

const REEL = "https://www.instagram.com/reel/AbC_12-x/?igsh=MWx5cDk3ZA==";

describe("the link in what an app hands over", () => {
  it("is kept letter for letter, tracking parts, # and = included", () => {
    expect(findLink(REEL)).toEqual({ url: REEL, text: "" });
    const section = "https://example.com/post?a=1&t=5pm#section-2";
    expect(findLink(section).url).toBe(section);
  });

  it("is found inside a sentence, without the sentence's own punctuation", () => {
    expect(findLink("Look at this (https://example.com/a_(b)). Nice!")).toEqual({
      url: "https://example.com/a_(b)",
      text: "Look at this (). Nice!",
    });
    expect(findLink("Read https://example.com/a, then sleep").url).toBe(
      "https://example.com/a",
    );
  });

  it("leaves the words around it, lines and all", () => {
    expect(findLink("A title\nhttps://example.com/a\nby somebody").text).toBe(
      "A title\n\nby somebody",
    );
  });

  it("is the first of two, and the second stays in the words", () => {
    expect(findLink("https://example.com/a and https://example.com/b")).toEqual({
      url: "https://example.com/a",
      text: "and https://example.com/b",
    });
  });

  it("is none in plain text, and never one with a sign-in or another scheme", () => {
    for (const text of [
      "Just words",
      "javascript:alert(1)",
      "https://me:secret@example.com/",
      "http://",
      "",
    ]) {
      expect(findLink(text).url, text).toBeNull();
    }
  });
});

describe("two links to the same thing", () => {
  it("are one reel, whoever sent it and however it is written", () => {
    const key = linkKey(REEL);
    for (const same of [
      "https://www.instagram.com/reel/AbC_12-x/",
      "https://instagram.com/reels/AbC_12-x?igsh=other",
      "https://www.instagram.com/p/AbC_12-x/?img_index=2",
      "https://www.instagram.com/somebody/reel/AbC_12-x/",
    ]) {
      expect(linkKey(same), same).toBe(key);
    }
    expect(linkKey("https://www.instagram.com/reel/AbC_12-X/")).not.toBe(key);
  });

  it("differ by what they open, not by who sent them", () => {
    const page = linkKey("https://www.example.com/a/?b=2&a=1");
    expect(linkKey("https://m.example.com/a?a=1&b=2&utm_source=x&fbclid=9")).toBe(page);
    expect(linkKey("https://example.com/a?a=1&b=3")).not.toBe(page);
    expect(linkKey("https://example.com/a?a=1&b=2#part")).not.toBe(page);
    expect(linkKey("https://www.youtube.com/watch?v=abc&si=1")).not.toBe(
      linkKey("https://www.youtube.com/watch?v=abd&si=1"),
    );
  });

  it("goes by the words when there is no link", () => {
    expect(shareKey({ url: null, text: "a" })).not.toBe(shareKey({ url: null, text: "b" }));
    expect(shareKey({ url: REEL, text: "a" })).toBe(shareKey({ url: REEL, text: "b" }));
  });
});

describe("what a link says about itself", () => {
  it("names the site, and nothing for a link that should not be opened", () => {
    expect(siteOf(REEL)).toBe("instagram.com");
    expect(siteOf("javascript:alert(1)")).toBeNull();
    expect(siteOf(null)).toBeNull();
  });

  it("names the kind of thing on sites whose links say nothing", () => {
    expect(kindOf(REEL)).toBe("Instagram reel");
    expect(kindOf("https://www.instagram.com/somebody/reel/x/")).toBe("Instagram reel");
    expect(kindOf("https://www.instagram.com/p/x/")).toBe("Instagram post");
    expect(kindOf("https://www.instagram.com/somebody/")).toBe("Instagram page");
    expect(kindOf("https://www.instagram.com/share/AbC12dEfG")).toBe("From Instagram");
    expect(kindOf("https://www.instagram.com/share/reel/AbC12dEfG/")).toBe("Instagram reel");
    expect(kindOf("https://youtu.be/x")).toBe("YouTube video");
    expect(kindOf("https://www.youtube.com/shorts/x")).toBe("YouTube short");
    expect(kindOf("https://vm.tiktok.com/x")).toBe("TikTok video");
    expect(kindOf("https://notx.com/a")).toBe("notx.com");
  });
});
