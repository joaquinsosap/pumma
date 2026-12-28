// Which project a new task most likely belongs to, from its words and the projects used last.
// Pure and in the browser: the bar already holds the titles, so nothing is sent anywhere.
import type { Project, ShellTask, Tag } from "@/lib/schemas";

const COMMON = new Set(
  (
    "the and for from with without are was been its this that these those there here not did does has have had " +
    "you your our they them his her then than when what which who how why where can could should would will just " +
    "like also more most all any some every each one two out off over under again after before into about get make " +
    "made let lets need want add new los las una unos unas del con sin por para que son mas como"
  ).split(" "),
);

const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/** The words that say something, without accents or a plural's end. */
export function wordsOf(text: string): string[] {
  const words = plain(text)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2 && !COMMON.has(w))
    .map((w) => (w.length > 4 ? w.replace(/(?:es|s)$/, "") : w));
  return [...new Set(words)];
}

/** Every project given, the likeliest for this line first. It only orders them: a person picks. */
export function likelyProjects<
  P extends Pick<Project, "id" | "title" | "description">,
>(
  text: string,
  tasks: Pick<ShellTask, "title" | "projectId" | "createdAt">[],
  projects: P[],
  tags: Pick<Tag, "name" | "projectId">[],
): P[] {
  const known = new Set(projects.map((p) => p.id));
  const filed = tasks
    .filter((t) => t.projectId && known.has(t.projectId))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const size = new Map<string, number>();
  /** Word to project to how many of its tasks say it. */
  const said = new Map<string, Map<string, number>>();
  for (const t of filed) {
    const id = t.projectId!;
    size.set(id, (size.get(id) ?? 0) + 1);
    for (const w of wordsOf(t.title)) {
      const by = said.get(w) ?? new Map<string, number>();
      by.set(id, (by.get(id) ?? 0) + 1);
      said.set(w, by);
    }
  }
  const named = new Map<string, Set<string>>();
  const described = new Map<string, Set<string>>();
  const note = (into: Map<string, Set<string>>, id: string, words: string) => {
    for (const w of wordsOf(words)) {
      into.set(w, (into.get(w) ?? new Set()).add(id));
    }
  };
  for (const p of projects) {
    note(named, p.id, p.title);
    note(described, p.id, p.description);
  }
  for (const t of tags) {
    if (t.projectId && known.has(t.projectId)) note(named, t.projectId, t.name);
  }

  const score = new Map(projects.map((p) => [p.id, 0]));
  const add = (id: string, n: number) => score.set(id, score.get(id)! + n);
  for (const w of wordsOf(text)) {
    const own = named.get(w);
    if (own) for (const id of own) add(id, 3 / own.size);
    const about = described.get(w);
    if (about) for (const id of about) add(id, 1 / about.size);
    const by = said.get(w);
    if (!by) continue;
    // By how much of a project says the word, so a big one does not win on size alone.
    const rate = [...by].map(
      ([id, n]) => [id, n / Math.sqrt(size.get(id)!)] as const,
    );
    const sum = rate.reduce((a, [, r]) => a + r, 0);
    const times = [...by.values()].reduce((a, n) => a + n, 0);
    for (const [id, r] of rate) add(id, (r / sum) * (times / (times + 1)));
  }
  // Tasks come in runs, so the project of the last one is a good second opinion.
  const last = [...new Set(filed.slice(0, 40).map((t) => t.projectId!))];
  last.forEach((id, at) => add(id, at === 0 ? 0.6 : 0.3 / at));

  return [...projects].sort((a, b) => score.get(b.id)! - score.get(a.id)!);
}

/** The ones whose name has what is typed, those with a word that starts with it first. The order given is kept otherwise. */
export function matchingProjects<P extends Pick<Project, "title">>(
  projects: P[],
  query: string,
): P[] {
  const q = plain(query.trim());
  if (!q) return projects;
  const hits = projects.filter((p) => plain(p.title).includes(q));
  const starts = (p: P) =>
    plain(p.title).startsWith(q) || plain(p.title).includes(` ${q}`);
  return [...hits.filter(starts), ...hits.filter((p) => !starts(p))];
}
