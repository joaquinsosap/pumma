// The rules behind quick find (⌘F): what matches, in what order, and which
// letters to mark. The same function runs twice, on the light data every page
// already has (titles answer as you type) and on the server with the text
// (note bodies, descriptions, subtasks), so both passes rank alike.

import type { Goal, Habit, Note, Project, ShellNote, ShellTask, Task } from "@/lib/schemas";
import { normalizeSearch } from "@/lib/task-search";

export type FindKind = "task" | "note" | "project" | "goal" | "habit";

/** The order groups show in, and Tab steps through after All. */
export const FIND_KINDS: FindKind[] = ["task", "note", "project", "goal", "habit"];

export type FindItem = {
  kind: FindKind;
  id: string;
  title: string;
  /** Body, description and subtasks, when the caller has them. */
  text?: string;
  tagIds: string[];
  projectId?: string | null;
  /** A finished task: out unless asked for, and last when in. */
  done?: boolean;
  /** A small lift: a pinned note, a task in progress. */
  boost?: number;
  /** Newest wins a tie. */
  updatedAt?: string | null;
};

/** [start, end) in the original string. */
export type Range = [number, number];

export type FindHit = {
  item: FindItem;
  score: number;
  /** Where the best match is. "text" shows the matching line under the title. */
  field: "title" | "tag" | "project" | "text";
  titleRanges: Range[];
  snippet: { text: string; ranges: Range[] } | null;
};

export type FindContext = {
  tagNames: Map<string, string>;
  projectTitles: Map<string, string>;
};

/** The text as search compares it: lowercase, no accents, and one Greek sigma (a whole string lowercases its last one to ς, a single letter never does). */
function fold(value: string): string {
  return normalizeSearch(value).replace(/ς/g, "σ");
}

/** Words that must all match somewhere, and #words that must match a tag's start. */
export function parseFindQuery(query: string): { words: string[]; tags: string[] } {
  const words: string[] = [];
  const tags: string[] = [];
  for (const raw of fold(query).split(/\s+/)) {
    if (!raw) continue;
    if (raw.startsWith("#")) {
      // A bare "#" is someone mid-type, not a tag that matches everything.
      if (raw.length > 1) tags.push(raw.slice(1));
    } else {
      words.push(raw);
    }
  }
  return { words, tags };
}

/** The string as search sees it (lowercase, no accents), and where each of its letters came from. */
export function foldWithMap(s: string): {
  folded: string;
  start: number[];
  end: number[];
} {
  let folded = "";
  const start: number[] = [];
  const end: number[] = [];
  for (let i = 0; i < s.length; ) {
    const ch = String.fromCodePoint(s.codePointAt(i)!);
    const f = fold(ch);
    for (let k = 0; k < f.length; k++) {
      folded += f[k];
      start.push(i);
      end.push(i + ch.length);
    }
    i += ch.length;
  }
  return { folded, start, end };
}

function rangesOf(
  folded: { folded: string; start: number[]; end: number[] },
  words: string[],
  offset = 0,
): Range[] {
  const out: Range[] = [];
  for (const word of words) {
    let at = folded.folded.indexOf(word);
    while (at !== -1) {
      out.push([
        folded.start[at] + offset,
        folded.end[at + word.length - 1] + offset,
      ]);
      at = folded.folded.indexOf(word, at + word.length);
    }
  }
  out.sort((a, b) => a[0] - b[0]);
  const merged: Range[] = [];
  for (const r of out) {
    const last = merged.at(-1);
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([r[0], r[1]]);
  }
  return merged;
}

const SNIPPET_BEFORE = 36;
const SNIPPET_AFTER = 84;

/** The line around the first match in the text, cut at spaces, with the matches marked. */
export function snippetAround(
  text: string,
  word: string,
  words: string[],
): { text: string; ranges: Range[] } | null {
  const all = text.replace(/\s/g, " ");
  // Folding letter by letter is what costs. Where folding moved no letter, only the stretch around the match is folded.
  let base = 0;
  let flat = all;
  const whole = fold(all);
  if (whole.length === all.length) {
    const near = whole.indexOf(word);
    if (near === -1) return null;
    base = Math.max(0, near - SNIPPET_BEFORE - 64);
    if (base > 0 && isLowSurrogate(all.charCodeAt(base))) base -= 1;
    let stop = Math.min(all.length, near + word.length + SNIPPET_AFTER + 64);
    if (stop < all.length && isLowSurrogate(all.charCodeAt(stop))) stop += 1;
    flat = all.slice(base, stop);
  }
  let folded = foldWithMap(flat);
  let at = folded.folded.indexOf(word);
  if (at === -1 && flat !== all) {
    base = 0;
    flat = all;
    folded = foldWithMap(all);
    at = folded.folded.indexOf(word);
  }
  if (at === -1) return null;
  const hit = folded.start[at];
  let from = Math.max(0, hit - SNIPPET_BEFORE);
  let to = Math.min(flat.length, folded.end[at + word.length - 1] + SNIPPET_AFTER);
  if (from > 0) {
    const space = flat.indexOf(" ", from);
    if (space !== -1 && space < hit) from = space + 1;
  }
  if (to < flat.length) {
    const space = flat.lastIndexOf(" ", to);
    if (space > hit) to = space;
  }
  // A cut with no space nearby can fall inside an emoji: keep its two halves together.
  if (from > 0 && isLowSurrogate(flat.charCodeAt(from))) from -= 1;
  if (to < flat.length && isLowSurrogate(flat.charCodeAt(to))) to += 1;
  const lead = base + from > 0 ? "…" : "";
  const body = flat.slice(from, to);
  const shown = lead + body + (base + to < all.length ? "…" : "");
  return {
    text: shown,
    ranges: rangesOf(foldWithMap(body), words, lead.length),
  };
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

function wordStartsAt(folded: string, at: number): boolean {
  return at === 0 || !/[\p{L}\p{N}]/u.test(folded[at - 1]);
}

/** 40 when the title starts with the word, 30 when any of its words does, 18 when it sits inside one, 0 when absent. */
function titleScore(folded: string, word: string): number {
  let at = folded.indexOf(word);
  if (at === -1) return 0;
  if (at === 0) return 40;
  while (at !== -1) {
    if (wordStartsAt(folded, at)) return 30;
    at = folded.indexOf(word, at + 1);
  }
  return 18;
}

/**
 * Finds and ranks. Every word must match somewhere; finished tasks only with
 * `includeDone`. Building a snippet folds the whole text, so only the first
 * `snippetsPerKind` hits of each kind (the ones a caller shows) get one.
 */
export function quickFind(
  items: FindItem[],
  query: string,
  ctx: FindContext,
  opts: { includeDone?: boolean; snippetsPerKind?: number } = {},
): FindHit[] {
  const { words, tags } = parseFindQuery(query);
  if (!words.length && !tags.length) return [];
  const foldedTags = new Map(
    [...ctx.tagNames].map(([id, name]) => [id, fold(name)]),
  );
  const foldedProjects = new Map(
    [...ctx.projectTitles].map(([id, title]) => [id, fold(title)]),
  );

  const hits: FindHit[] = [];
  const snippetWord = new Map<FindHit, string>();
  for (const item of items) {
    if (item.done && !opts.includeDone) continue;
    const itemTags = item.tagIds
      .map((id) => foldedTags.get(id))
      .filter((n): n is string => Boolean(n));
    if (!tags.every((t) => itemTags.some((name) => name.startsWith(t)))) continue;

    const title = foldWithMap(item.title);
    const project = item.projectId ? (foldedProjects.get(item.projectId) ?? "") : "";
    const text = item.text ? fold(item.text) : "";

    let score = tags.length * 12;
    let inTitle = false;
    let inTag = tags.length > 0;
    let inProject = false;
    let textOnly: string | null = null;
    let matched = true;
    for (const word of words) {
      const inTitleScore = titleScore(title.folded, word);
      if (inTitleScore) {
        score += inTitleScore;
        inTitle = true;
      } else if (itemTags.some((n) => n.startsWith(word))) {
        score += 14;
        inTag = true;
      } else if (itemTags.some((n) => n.includes(word))) {
        score += 10;
        inTag = true;
      } else if (project.includes(word)) {
        score += 8;
        inProject = true;
      } else if (text.includes(word)) {
        score += 6;
        textOnly ??= word;
      } else {
        matched = false;
        break;
      }
    }
    if (!matched) continue;
    const field: FindHit["field"] = inTitle
      ? "title"
      : inTag
        ? "tag"
        : inProject
          ? "project"
          : "text";

    score += item.boost ?? 0;
    if (item.done) score -= 25;

    const hit: FindHit = {
      item,
      score,
      field,
      titleRanges: rangesOf(title, words),
      snippet: null,
    };
    if (textOnly && item.text) snippetWord.set(hit, textOnly);
    hits.push(hit);
  }

  hits.sort(
    (a, b) =>
      b.score - a.score ||
      (b.item.updatedAt ?? "").localeCompare(a.item.updatedAt ?? "") ||
      a.item.title.localeCompare(b.item.title),
  );

  const limit = opts.snippetsPerKind ?? Infinity;
  const seen = new Map<FindKind, number>();
  for (const hit of hits) {
    const n = (seen.get(hit.item.kind) ?? 0) + 1;
    seen.set(hit.item.kind, n);
    const word = snippetWord.get(hit);
    if (word && n <= limit) hit.snippet = snippetAround(hit.item.text!, word, words);
  }
  return hits;
}

/** Everything quick find can reach, from the collections a page or the server holds. */
export function findItemsFrom(data: {
  tasks?: (ShellTask & Partial<Pick<Task, "description" | "subtasks">>)[];
  notes?: (ShellNote & Partial<Pick<Note, "body">>)[];
  projects?: Project[];
  goals?: Goal[];
  habits?: Habit[];
}): FindItem[] {
  const items: FindItem[] = [];
  for (const t of data.tasks ?? []) {
    items.push({
      kind: "task",
      id: t.id,
      title: t.title,
      text: [t.description, ...(t.subtasks ?? []).map((s) => s.title)]
        .filter(Boolean)
        .join("\n"),
      tagIds: t.tagIds,
      projectId: t.projectId,
      done: t.status === "done",
      boost: t.status === "doing" ? 3 : 0,
      updatedAt: t.updatedAt ?? t.createdAt,
    });
  }
  for (const n of data.notes ?? []) {
    // A hidden note is never found; it shows only where its list is opened up.
    if (n.hidden) continue;
    items.push({
      kind: "note",
      id: n.id,
      title: n.title,
      text: n.body ?? "",
      tagIds: n.tagIds,
      boost: n.pinned ? 3 : 0,
      updatedAt: n.updatedAt,
    });
  }
  for (const p of data.projects ?? []) {
    items.push({
      kind: "project",
      id: p.id,
      title: p.title,
      text: p.description,
      tagIds: p.tagIds,
      updatedAt: p.updatedAt ?? p.createdAt,
    });
  }
  for (const g of data.goals ?? []) {
    items.push({
      kind: "goal",
      id: g.id,
      title: g.title,
      text: g.metricLabel,
      tagIds: g.tagIds,
    });
  }
  for (const h of data.habits ?? []) {
    items.push({
      kind: "habit",
      id: h.id,
      title: h.name,
      tagIds: h.tagIds ?? [],
    });
  }
  return items;
}
