import { afterEach, expect, it, vi } from "vitest";
import { feeds } from "@/lib/daily-news";
import { GET } from "@/app/api/daily/news/route";

const session = vi.hoisted(() => ({ id: "first-reader" }));
vi.mock("@/lib/auth/session", () => ({
  getSessionUser: async () => (session.id ? { id: session.id } : null),
}));
vi.mock("@/lib/billing/access", () => ({ getAccessLevel: async () => "full" }));

const request = () => GET(new Request("https://pumma.test/api/daily/news"));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("shares only the three public stories, checks each reader and retries a missing feed sooner", async () => {
  vi.useFakeTimers({ now: new Date("2026-12-17T12:00Z"), toFake: ["Date"] });
  let offline = "";
  const read = vi.fn<(url: string, options: RequestInit) => Promise<Response>>(
    async (url) => {
      const feed = feeds.find((f) => f.url === url)!;
      if (offline === feed.source) throw Error("Offline");
      return new Response(`<rss version="2.0"><channel><item>
      <title>${feed.source} update</title>
      <pubDate>${new Date().toUTCString()}</pubDate>
      <link>https://${feed.hosts[0]}/news</link>
      <description><![CDATA[<p>A short summary.</p>]]></description>
    </item></channel></rss>`);
    },
  );
  vi.stubGlobal("fetch", read);

  const first = request();
  session.id = "second-reader";
  const [a, b] = await Promise.all([first, request()]);
  expect(a.headers.get("cache-control")).toContain("private");
  const stories = await a.json();
  expect(stories).toEqual(await b.json());
  expect(stories).toHaveLength(3);
  expect(stories[0].brief).toBe("A short summary.");
  expect(JSON.stringify(stories)).not.toMatch(/reader/);
  expect(read.mock.calls.map(([url]) => url)).toEqual(feeds.map((f) => f.url));
  for (const [, options] of read.mock.calls) {
    expect(options.redirect).toBe("error");
    expect(options.headers).toBeUndefined();
    expect(options.body).toBeUndefined();
  }

  session.id = "";
  expect((await request()).status).toBe(401);
  session.id = "first-reader";
  vi.advanceTimersByTime(29 * 60_000);
  expect(await (await request()).json()).toEqual(stories);
  expect(read).toHaveBeenCalledTimes(3);
  vi.advanceTimersByTime(60_001);
  offline = "GitHub";
  expect(await (await request()).json()).toHaveLength(2);
  offline = "";
  vi.advanceTimersByTime(60_001);
  expect(await (await request()).json()).toHaveLength(3);
});
