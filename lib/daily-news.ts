import { storyTopics } from "@/lib/news-topics";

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
  /** The publisher's summary, or a short explanation of the subject if missing. */
  brief: string;
  /** What it is about, by topic id, the narrowest first. */
  topics: string[];
  /** What its subject is, for somebody who does not use it. Empty when `brief` says that already. */
  is: string;
  /** What the news changes, or asks of whoever uses it. */
  means: string;
};
const entities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  hellip: "…",
  ndash: "-",
  mdash: "-",
};
function decoded(value: string) {
  return value.replace(/&(\w+|#\d+|#x[\da-f]+);/gi, (match, key: string) => {
    if (key.startsWith("#")) {
      const code = Number(key.slice(1).replace(/^x/i, "0x"));
      if (code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff))
        return String.fromCodePoint(code);
    }
    return Object.hasOwn(entities, key) ? entities[key] : match;
  });
}
function fieldText(value: string) {
  return value.trim().replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, "$1");
}

// RSS descriptions can contain HTML in CDATA or as escaped XML. Decode before
// stripping blocks so an escaped script loses its contents as well as its tags.
const UNSEEN =
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;
const BLOCK =
  /<(script|style|pre|table|figure|svg|iframe|noscript|template|h[1-6])\b[\s\S]*?(?:<\/\1\s*>|$)/gi;
// A '>' in a quoted attribute is still inside the tag. Drop unfinished tags too.
const TAG =
  /<\/?([a-z][\w:-]*|[!?])(?:"[^"]*(?:"|$)|'[^']*(?:'|$)|[^"'>])*(?:>|$)/gi;

function paragraphs(raw: string) {
  let text = fieldText(raw);
  for (let i = 0; i < 3 && text.includes("&"); i++) {
    const next = decoded(text);
    if (text === next) break;
    text = next;
  }
  return text
    .replace(UNSEEN, "")
    .replace(/[–—]/g, "-")
    .replace(/<!--[\s\S]*?(?:-->|$)/g, " ")
    .replace(BLOCK, " ")
    .replace(/\s+/g, " ")
    .replace(TAG, (_, tag: string) =>
      /^(p|div|ul|ol|li|br)$/i.test(tag) ? "\n" : " ",
    )
    .split(/\n+/)
    .map((line) =>
      line
        .replace(/\s+/g, " ")
        .trim()
        .replace(/ ([.,;:!?)])/g, "$1")
        .replace(/ \[(…|\.\.\.)\]$/, "…"),
    )
    .filter(Boolean);
}

const CREDIT =
  /^(the post .* appeared first on|authors?:|editors?:|editor.s note|by:? |read more\b|continue reading\b)/i;

/** Prefer the first substantial paragraph. Keep a short summary if that's all there is. */
export function brief(raw: string, title = ""): string {
  const parts = paragraphs(raw.slice(0, 20000)).filter(
    (line) => line !== title && !CREDIT.test(line) && /[a-z0-9]/i.test(line),
  );
  const first =
    parts.find((line) => line.length >= 40 || /[.!?]$/.test(line)) ?? parts[0];
  // A line that announced a list stands alone here.
  return first ? shortened(first).replace(/:$/, ".") : "";
}

/** Whole sentences while they fit, or a cut between two words when not even the first does. */
function shortened(text: string, room = 230): string {
  if (text.length <= room) return text;
  let end = 0;
  for (const stop of text.matchAll(/[.!?]["”)]?(?= +["“(]?[A-Z])/g)) {
    const at = stop.index + stop[0].length;
    if (at > room) break;
    // "e.g. Amazon" is not the end of a sentence.
    if (!/\b(e\.g|i\.e|vs|etc|U\.S)\.$/.test(text.slice(0, at))) end = at;
  }
  if (end >= 40) return text.slice(0, end);
  const space = text.lastIndexOf(" ", room - 1);
  return (
    text.slice(0, space > 0 ? space : room - 1).replace(/[,;:(]+$/, "") + "…"
  );
}

// Prefer an explicit change in the headline to a passing mention in the summary.
const kinds: {
  title: RegExp;
  brief?: RegExp;
  means: string;
  byTopic?: Record<string, string>;
}[] = [
  {
    title:
      /\bCVE-\d|\bsecurity (advisory|bulletin|patch|release|fix(es)?)\b|\bvulnerabilit(y|ies)\b/i,
    brief: /\bCVE-\d/i,
    means:
      "Compare deployed versions with the affected range to see which systems need a patch.",
  },
  {
    title:
      /\bdeprecat\w+|\bend[- ]of[- ](support|life)\b|\bretir(es|ed|ing|ement)\b|\bsunset\w*|\bbrownouts?\b|\bclosing down\b|\bremoval of\b/i,
    brief:
      /\b(will be|is being|are being|is now|are now) (deprecated|retired|removed|sunset)\b|\b(reach\w*|the) end of (support|life)\b|\bno longer be (supported|available)\b/i,
    means:
      "Check what still depends on the retiring feature and how much time remains to migrate.",
    byTopic: {
      runners:
        "Check the runner labels in workflow files so jobs can still start after the cutoff.",
      githubactions:
        "Find workflows that still rely on the old behavior and plan when to migrate.",
      kubernetes:
        "Check manifests and add-ons for anything that could break on the next cluster upgrade.",
    },
  },
  {
    title:
      /\b(regional|data residency)\b|\b(additional|more|new|govcloud) ([\w()]+ ){0,3}regions?\b|\bavailable in .{1,60}regions?\b/i,
    means:
      "A closer region could reduce latency or keep data within a required location.",
  },
  {
    title: /\b(pricing|prices?|price cuts?|free tier)\b/i,
    means:
      "Apply the new rates to last month's usage to estimate the difference on the next bill.",
    byTopic: {
      runners:
        "Compare the new rates with recent build minutes to estimate the cost per release.",
      ec2: "Use last month's instance hours to see which workloads would cost more or less.",
    },
  },
  {
    title:
      /\bgenerally available\b|\bgeneral availability\b|\bGA\b|\b(graduat\w+|moves?|goes) to (stable|ga)\b/i,
    brief: /\b(is|are) (now )?generally available\b/i,
    means:
      "Check the limits and support terms before rolling it out more widely.",
  },
  {
    title:
      /\b(public|private|technical|in|developer) preview\b|\b(alpha|beta)\b/i,
    brief: /\bin (public|private|technical|developer) preview\b/i,
    means:
      "The feature may still change. Try it in a test environment before relying on it.",
  },
  {
    title: /\b(permissions?|access control|authentication|authorization)\b/i,
    means:
      "Check whether existing roles and automation still have the access they need.",
  },
  {
    title: /\b(defaults?|enabled by default)\b/i,
    means:
      "Anything that relies on the old default could behave differently without a configuration change.",
  },
  {
    title: /\b(quotas?|rate limits?|request limits?)\b/i,
    means:
      "Compare peak usage with the new limit to see where requests could be throttled.",
  },
];

// For a story about nothing on the list of topics.
const publishers: Record<string, { is: string; means: string }> = {
  Kubernetes: {
    is: "Kubernetes runs containers at almost every cloud company.",
    means: "What changes there reaches the hosted clusters some months later.",
  },
  GitHub: {
    is: "A great many teams keep their code on GitHub.",
    means: "It can change how code is written, reviewed or released.",
  },
  AWS: {
    is: "AWS runs a large part of the internet.",
    means: "It is one more thing a team can rent there instead of building it.",
  },
};

function matters(source: string, title: string, text: string) {
  const about = storyTopics(source, title, text);
  const subject = about[0];
  const kind =
    kinds.find((k) => k.title.test(title)) ??
    kinds.find((k) => k.brief?.test(text));
  const { is, means } = subject
    ? {
        is: `${subject.name} ${subject.is}.`,
        means: `It can change how ${subject.how}.`,
      }
    : publishers[source];
  return {
    topics: about.map((t) => t.id),
    brief: text || is,
    is: text ? is : "",
    means: kind?.byTopic?.[subject?.id] ?? kind?.means ?? means,
  };
}

/** Every story of a feed that is safe to show, the newest first. No HTML goes to the client: a description only through brief(). */
export function storiesIn(
  feed: (typeof feeds)[number],
  xml: string,
  now = Date.now(),
): Headline[] {
  const items: Headline[] = [];
  for (const chunk of xml.split("<item>").slice(1, 41)) {
    const end = chunk.indexOf("</item>");
    if (end < 0) continue;
    const row = chunk.slice(0, end);
    const inside = (tag: string) =>
      row.match(
        new RegExp("<" + tag + ">([\\s\\S]*?)</" + tag + ">", "i"),
      )?.[1] ?? "";
    const field = (tag: string) => decoded(fieldText(inside(tag))).trim();
    const rawTitle = inside("title");
    if (rawTitle.length > 4096) continue;
    const title = paragraphs(rawTitle).join(" ");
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
      const text =
        brief(inside("description"), title) ||
        brief(inside("content:encoded"), title);
      items.push({
        source: feed.source,
        url: url.href,
        title,
        date: new Date(date).toISOString(),
        ...matters(feed.source, title, text),
      });
    } catch {
      continue;
    }
  }
  return items.sort((a, b) => b.date.localeCompare(a.date));
}

const ops =
  /\b(actions|runner[s]?|workflow[s]?|deployment[s]?|supply chain|security|kubernetes|eks|ec[s2]|iam|vpc|containers?|cloudwatch|terraform|networking|observability|cloudformation|codebuild|codepipeline|docker|lambda)\b/i;

/** The newest that fits, or the newest. */
export function headline(
  feed: (typeof feeds)[number],
  xml: string,
  now = Date.now(),
): Headline | null {
  const items = storiesIn(feed, xml, now);
  return (
    items.find(
      (i) => now - Date.parse(i.date) < 7 * 86400000 && ops.test(i.title),
    ) ??
    items[0] ??
    null
  );
}
