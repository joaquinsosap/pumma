import { apiUserId } from "@/lib/auth/api-user";
import { feeds, headline, type Headline } from "@/lib/daily-news";

export const dynamic = "force-dynamic";

async function read(feed: (typeof feeds)[number]) {
  const res = await fetch(feed.url, {
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(4500),
  });
  if (!res.ok || !res.body) return null;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let xml = "",
    size = 0;
  try {
    while (size < 1_600_000) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      xml += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel();
  }
  return headline(feed, xml);
}

// Only public story data. The Daily joins it to the reader's work in the browser.
let cache: { until: number; items: Promise<Headline[]> } | undefined;
export async function GET(req: Request) {
  const who = await apiUserId(req);
  if (!who.ok) return who.response;
  if (!cache || cache.until < Date.now()) {
    const items = Promise.all(feeds.map((f) => read(f).catch(() => null))).then(
      (results) => results.filter((s): s is Headline => s !== null),
    );
    cache = { until: Date.now() + 30 * 60_000, items };
  }
  const current = cache;
  const stories = await current.items;
  if (stories.length < feeds.length)
    current.until = Math.min(current.until, Date.now() + 60000);
  return Response.json(stories, {
    headers: { "Cache-Control": "private, max-age=60" },
  });
}
