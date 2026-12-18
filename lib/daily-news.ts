// Only public RSS 2.0 feeds. A story URL must belong to the same publisher.
export const feeds = [
  {
    source: "Kubernetes",
    url: "https://kubernetes.io/feed.xml",
    hosts: ["kubernetes.io"],
  },
  {
    source: "GitHub",
    url: "https://blog.github.com/changelog/feed/",
    hosts: ["github.blog", "blog.github.com"],
  },
  {
    source: "AWS",
    url: "https://aws.amazon.com/about-aws/whats-new/recent/feed/",
    hosts: ["aws.amazon.com"],
  },
];
export type Headline = {
  source: string;
  title: string;
  url: string;
  date: string;
};
const entities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};
function plain(value: string) {
  return value
    .trim()
    .replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, "$1")
    .replace(/&(\w+|#\d+|#x[\da-f]+);/gi, (match, key: string) => {
      if (key.startsWith("#")) {
        const code = Number(key.slice(1).replace(/^x/i, "0x"));
        if (code > 0 && code <= 0x10ffff) return String.fromCodePoint(code);
      }
      return Object.hasOwn(entities, key) ? entities[key] : match;
    })
    .replace(/\s+/g, " ")
    .trim();
}

// These feeds have simple text title/link/pubDate fields. Ignore descriptions,
// scripts, markup and enclosures entirely. No HTML goes to the client.
export function headline(
  feed: (typeof feeds)[number],
  xml: string,
  now = Date.now(),
): Headline | null {
  const items: Headline[] = [];
  for (const chunk of xml.split("<item>").slice(1, 41)) {
    const end = chunk.indexOf("</item>");
    if (end < 0) continue;
    const row = chunk.slice(0, end);
    const field = (tag: string) =>
      plain(
        row.match(
          new RegExp("<" + tag + ">([\\s\\S]*?)</" + tag + ">", "i"),
        )?.[1] ?? "",
      );
    const title = field("title");
    const date = Date.parse(field("pubDate"));
    if (
      !title ||
      title.length > 260 ||
      !Number.isFinite(date) ||
      date > now + 300000 ||
      date < now - 30 * 86400000
    )
      continue;
    try {
      const url = new URL(field("link"));
      if (
        url.protocol !== "https:" ||
        !feed.hosts.includes(url.host) ||
        url.username ||
        url.password ||
        url.href.length > 1200
      )
        continue;
      items.push({
        source: feed.source,
        url: url.href,
        title,
        date: new Date(date).toISOString(),
      });
    } catch {
      continue;
    }
  }
  items.sort((a, b) => b.date.localeCompare(a.date));
  const ops =
    /\b(actions|runner[s]?|workflow[s]?|deployment[s]?|supply chain|security|kubernetes|eks|ec[s2]|iam|vpc|containers?|cloudwatch|terraform|networking|observability|cloudformation|codebuild|codepipeline|docker|lambda)\b/i;
  return (
    items.find(
      (i) => now - Date.parse(i.date) < 7 * 86400000 && ops.test(i.title),
    ) ??
    items[0] ??
    null
  );
}
