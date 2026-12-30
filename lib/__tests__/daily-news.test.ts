import { describe, expect, it } from "vitest";
import { brief, feeds, headline } from "@/lib/daily-news";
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
it("keeps the original choice even when a newer item has a better summary", () => {
  const older = item("Actions changes", undefined, "2026-12-12");
  const newer = item("Editor news").replace(
    "</item>",
    "<description>Editor upgrades.</description></item>",
  );
  expect(headline(feeds[1], newer + older, now)?.title).toBe("Actions changes");
  expect(
    headline(
      feeds[1],
      newer + item("Actions archive", undefined, "2026-12-01"),
      now,
    )?.title,
  ).toBe("Editor news");
});
it("discards unrelated hosts, stale or incomplete items and invalid links", () => {
  for (const url of [
    "http://github.blog/",
    "https://github.blog.example.org/",
    "javascript:alert(1)",
    "https://github.blog@attacker.com/",
    "https://person@github.blog/",
    "https://github.blog:8000/",
    "https://aws.amazon.com/",
  ])
    expect(headline(feeds[1], item("News", url), now)).toBeNull();
  expect(
    headline(feeds[1], item("Old", undefined, "2025-10-01") + "<item>", now),
  ).toBeNull();
});

describe("the description", () => {
  const words = "Jobs can now start on a runner with more memory.";
  it("is the first paragraph that says something, however the feed wrote it", () => {
    const html =
      "<p>Hi</p><h2>A heading long enough to be taken for a sentence of text</h2>" +
      "<p><em>Authors:</em> somebody with a long name, and one more</p>" +
      '<p>Jobs can <b>now</b> start on a <a href="https://x.example">runner</a> with more memory.</p>' +
      "<p>The post on runners appeared first on the blog of the publisher.</p>";
    const escaped = html.replace(/</g, "&lt;").replace(/>/g, "&gt;");
    expect(brief(`<![CDATA[${html}]]>`)).toBe(words);
    expect(brief(escaped)).toBe(words);
    expect(brief(words)).toBe(words);
    expect(brief("")).toBe("");
  });
  it("carries no markup and no script, also when it is broken or written as entities", () => {
    for (const bad of [
      `<p>${words}<script>alert(1)</script></p>`,
      `<p>${words}</p><script>alert(1)`,
      `<style>p{}</style><p>${words}<img src=x onerror=alert(1)></p>`,
      `<p>${words}&lt;img src=x onerror=alert(1)&gt;</p>`,
      `<p>${words}<img src=x onerror="alert(1)`,
      `<!-- <p>alert(1) alert(1) alert(1) alert(1) alert(1)</p> --><p>${words}</p>`,
      `<p>${words}&#x202e;&#8203;</p>`,
      `<p>${words}&lt;script&gt;alert(1)&lt;/script&gt;</p>`,
      `<p>${words}&amp;lt;style&amp;gt;body{}&amp;lt;/style&amp;gt;</p>`,
      `<p>${words}<img alt="a > b" src=x onerror=alert(1)></p>`,
    ])
      expect(brief(`<![CDATA[${bad}]]>`)).toBe(words);
  });
  it("keeps short summaries and joins lines within a paragraph", () => {
    expect(brief("<p>Jobs start faster.</p>")).toBe("Jobs start faster.");
    expect(
      brief("<p>Jobs can now start\non a runner with more memory.</p>"),
    ).toBe(words);
    expect(
      brief("<p>A new release</p><p>Jobs start faster.</p>", "A new release"),
    ).toBe("Jobs start faster.");
    expect(brief("a".repeat(5000)).length).toBeLessThanOrEqual(230);
  });
  it("can use a safe excerpt from the same item when the description is empty", () => {
    const xml = item("Actions update").replace(
      "</item>",
      `<content:encoded><![CDATA[<p>${words}</p><script>bad()</script>]]></content:encoded></item>`,
    );
    expect(headline(feeds[1], xml, now)?.brief).toBe(words);
  });
  it("does not end on the colon of a list that is not shown", () => {
    expect(
      brief("<p>This update adds more detectors:</p><ul><li>One</li></ul>"),
    ).toBe("This update adds more detectors.");
  });
  it("ends with a sentence when one fits, and between two words when none does", () => {
    const first = "It works with e.g. Amazon S3 v1.2 and more.";
    expect(brief(`${first} ${"Word ".repeat(80)}`)).toBe(first);
    const cut = brief("word ".repeat(80));
    expect(cut.length).toBeLessThan(235);
    expect(cut).toMatch(/word…$/);
  });
});

describe("why a story matters", () => {
  const told = (title: string, text = "", feed = feeds[1]) =>
    headline(
      feed,
      `<item><title>${title}</title><description>${text}</description><link>https://${feed.hosts[0]}/post</link><pubDate>2026-12-16</pubDate></item>`,
      now,
    )!;
  it("goes by what the title is about, not by a mention further down", () => {
    expect(
      told("Actions runners get more memory", "Also good for EKS clusters.")
        .topics,
    ).toEqual(["runners", "githubactions"]);
    expect(told("Repository rules in the sidebar").topics).toEqual([]);
    expect(told("New corrective Actions", "", feeds[2]).topics).toEqual([]);
  });
  it("keeps only plain text, including in the title", () => {
    const story = told(
      "<![CDATA[<b>Actions</b> &mdash; builds<script>unsafe()</script>]]>",
      "&lt;p&gt;Build &amp;amp; test &#8211; together.&lt;/p&gt;",
    );
    expect(story.title).toBe("Actions - builds");
    expect(story.brief).toBe("Build & test - together.");
    expect(JSON.stringify(story)).not.toMatch(/[<>]|unsafe/);
  });
  it("explains the subject without inventing release details when a summary is missing", () => {
    const story = told("GitHub Actions update", "<script>unsafe()</script>");
    expect(story.brief).toMatch(/builds/);
    expect(story.means).toMatch(/workflow/);
    expect(story.is).toBe("");
    expect(told("Repository rules").brief).toMatch(/GitHub/);
  });
  it("says what the news asks of whoever uses it", () => {
    const means = (title: string, text?: string) => told(title, text).means;
    expect(means("Actions runner image retirement")).toMatch(/runner labels/);
    expect(means("Node 20 on Actions is deprecated")).toMatch(/migrate/);
    expect(means("Larger runners are generally available")).toMatch(
      /support terms/,
    );
    expect(means("Larger runners in public preview")).toMatch(
      /test environment/,
    );
    expect(means("CVE-2026-1234 in a runner")).toMatch(/patch/);
    expect(
      means("Larger runners", "They replace the deprecated ones."),
    ).toMatch(/how jobs are run/);
  });
});
