import { expect, it } from "vitest";
import { feeds, headline } from "@/lib/daily-news";
const now = Date.parse("2026-12-17T12:00Z");
const item = (
  title: string,
  url = "https://github.blog/changelog/post",
  date = "2026-12-16",
) =>
  `<item><title>${title}</title><link>${url}</link><pubDate>${date}</pubDate></item>`;
it("prefers relevant releases and decodes plain text", () => {
  expect(
    headline(
      feeds[1],
      item("Editor") + item("<![CDATA[Actions &amp; runners]]>"),
      now,
    )?.title,
  ).toBe("Actions & runners");
});
it("discards unrelated hosts, stale or incomplete items and invalid links", () => {
  for (const url of [
    "http://github.blog/",
    "https://github.blog.example.org/",
    "javascript:alert(1)",
    "https://github.blog@attacker.com/",
  ])
    expect(headline(feeds[1], item("News", url), now)).toBeNull();
  expect(
    headline(feeds[1], item("Old", undefined, "2025-10-01") + "<item>", now),
  ).toBeNull();
});
