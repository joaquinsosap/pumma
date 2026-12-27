// The link in what an app hands over when somebody presses Share, as pure
// rules. The text goes in as the app sent it, and the link is kept as it came:
// nothing here opens it.

import { cleanTicketUrl } from "@/lib/ticket-link";

/** Longest text taken from one share: under what a description holds, so words fit on top of it. */
export const SHARE_TEXT_MAX = 40_000;

const LINKS = /https?:\/\/[^\s<>"`]+/gi;
const PAIRS: Record<string, string> = { ")": "(", "]": "[", "}": "{" };

const count = (text: string, letter: string) => text.split(letter).length - 1;

/** A link without the punctuation of the sentence around it: "(see https://a.b/c)." keeps "https://a.b/c". */
function trimmed(link: string): string {
  let end = link.length;
  while (end > 0) {
    const last = link[end - 1];
    const body = link.slice(0, end);
    const open = PAIRS[last];
    const isLoose = open
      ? count(body, last) > count(body, open)
      : /[.,;:!?'’”»…]/.test(last);
    if (!isLoose) break;
    end -= 1;
  }
  return link.slice(0, end);
}

/** A stored link that is safe to open: http or https, no sign-in written into it. Null for anything else. */
export const safeLink = (raw: unknown): string | null => cleanTicketUrl(raw);

/** A link as it was sent, when it is one that can be opened. Null for anything else. */
export const keptLink = (raw: unknown): string | null =>
  typeof raw === "string" && safeLink(raw) ? raw : null;

/** Where each link of a text stands. */
export function linkSpans(text: string): [number, number][] {
  return [...text.matchAll(LINKS)].map((m) => [
    m.index,
    m.index + trimmed(m[0]).length,
  ]);
}

export type FoundLink = {
  /** As it was sent, tracking parts and all. Null when there is none. */
  url: string | null;
  /** What was sent around it. */
  text: string;
};

/** The first link of a text and the words around it. A second link stays in the words. */
export function findLink(raw: string): FoundLink {
  for (const [start, end] of linkSpans(raw)) {
    const url = raw.slice(start, end);
    if (safeLink(url)) {
      return { url, text: tidy(raw.slice(0, start) + raw.slice(end)) };
    }
  }
  return { url: null, text: tidy(raw) };
}

/** The same words without the holes a link leaves. Lines stay lines. */
const tidy = (text: string) =>
  text
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/** Parts of an address that say who shared it and from where, never what it opens. */
const TRACKING =
  /^(?:utm_\w+|igshid|igsh|ig_\w+|img_index|fbclid|gclid|dclid|msclkid|twclid|ttclid|yclid|mc_cid|mc_eid|mibextid|si|feature|ref_src|ref_url|share_id|sharer?_\w+|_r|_t|is_from_webapp|sender_device)$/i;

/** The post an Instagram address opens, however it is written: "/reel/X", "/reels/X", "/p/X" and "/somebody/reel/X" are one. */
const instagramPost = (path: string) =>
  /\/(?:reels?|p|tv)\/([\w-]+)/.exec(path)?.[1] ?? null;

const bareHost = (url: URL) =>
  url.hostname.toLowerCase().replace(/^(?:www|m|mobile)\./, "");

/** What two links have in common when they open the same thing. */
export function linkKey(link: string): string {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return link.trim();
  }
  const host = bareHost(url);
  const post = host === "instagram.com" ? instagramPost(url.pathname) : null;
  if (post) return `instagram.com/${post}`;
  const query = [...url.searchParams]
    .filter(([name]) => !TRACKING.test(name))
    .map(([name, value]) => `${name}=${value}`)
    .sort()
    .join("&");
  const path = url.pathname.replace(/\/+$/, "");
  return `${host}${path}${query && `?${query}`}${url.hash}`;
}

/** What makes two shares the same: their link, or their words when there is none. */
export const shareKey = ({ url, text }: FoundLink): string =>
  url ? linkKey(url) : `text:${text}`;

/** "instagram.com", for the mark on a row. Null for a link that should not be opened. */
export function siteOf(link: string | null | undefined): string | null {
  const clean = safeLink(link);
  return clean ? bareHost(new URL(clean)) : null;
}

/** Sites whose links say nothing by themselves, and what one of them is. First match wins. */
const KINDS: [RegExp, string][] = [
  [/^instagram\.com\/(?:[^/]+\/)?reels?\//, "Instagram reel"],
  // What Instagram's own share button gives: "/share/code", a reel or a post, and only opening it would tell which.
  [/^instagram\.com\/share\/(?!p\/)/, "From Instagram"],
  [/^instagram\.com\/stories\//, "Instagram story"],
  [/^instagram\.com\/(?:[^/]+\/)?(?:p|tv)\//, "Instagram post"],
  [/^instagram\.com\//, "Instagram page"],
  [/^youtube\.com\/shorts\//, "YouTube short"],
  [/^(?:youtube\.com|youtu\.be)\//, "YouTube video"],
  [/(?:^|\.)tiktok\.com\//, "TikTok video"],
  [/^(?:x|twitter)\.com\//, "Post on X"],
  [/(?:^|\.)reddit\.com\//, "Reddit post"],
];

/** What a link is, by its address alone: "Instagram reel", or the site's name. */
export function kindOf(link: string): string {
  const site = siteOf(link);
  if (!site) return "Something shared";
  const address = `${site}${new URL(link).pathname}`;
  return KINDS.find(([shape]) => shape.test(address))?.[1] ?? site;
}
