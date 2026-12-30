// Use only data The Daily has already read for this view. No extra queries,
// no note bodies in the page payload and no private data in the news cache.
import type { Note, Project, Tag, Task } from "@/lib/schemas";
import { topics, type Topic } from "@/lib/news-topics";

/** The one thing of theirs that best shows they work with a topic. */
export type Tie = {
  kind: "task" | "project" | "note";
  id: string;
  title: string;
  /** What is true of it, ending where its title goes: "You are working with EKS in". */
  lead: string;
};
/** By topic id. */
export type Ties = Record<string, Tie>;

type Origin = "guestText" | "sourceFrom" | "sourceAt" | "sourceUrl";

function fromOutside(row: Pick<Task | Note, Origin>) {
  return row.guestText || row.sourceFrom || row.sourceAt || row.sourceUrl;
}

type Work = {
  tasks: Pick<
    Task,
    | "id"
    | "title"
    | "description"
    | "subtasks"
    | "tagIds"
    | "status"
    | "createdAt"
    | "completedAt"
    | "updatedAt"
    | "shared"
    | "addedBy"
    | Origin
    | "ticketMine"
  >[];
  projects: Pick<
    Project,
    | "id"
    | "title"
    | "description"
    | "tagIds"
    | "sharing"
    | "createdAt"
    | "updatedAt"
  >[];
  tags: Pick<
    Tag,
    "id" | "name" | "projectId" | "isProjectPrimary" | "shared" | "joined"
  >[];
  notes: Pick<
    Note,
    | "id"
    | "title"
    | "body"
    | "tagIds"
    | "updatedAt"
    | "hidden"
    | "shared"
    | Origin
  >[];
};

/** Enough of a long text to know what it is about. */
const READ = 1500;
/** Only the latest notes are read past their title. */
const NOTES_READ = 100;

// Fast rejection for the usual case where a task mentions none of the products.
const any = new RegExp(topics.map((t) => t.words.source).join("|"), "i");

function topicsIn(text: string): Topic[] {
  // A pasted address and an explicit exclusion are poor evidence of a connection.
  const start = text.slice(0, READ);
  if (!any.test(start)) return [];
  const words = start.replace(
    /\b(?:[a-z]{2,12}:\/\/|www\.)\S+|(?<![\w.-])[\w.-]+\.(?:com|io|org|net)\b\S*/gi,
    " ",
  );
  return topics.filter(({ words: pattern }) => {
    const match = pattern.exec(words);
    if (!match) return false;
    return !/\b(?:not|no|don['’]t|doesn['’]t|without|never|avoid|excluding|instead of|unrelated to)(?: (?:on|using|use|the|an?|aws|amazon|longer)){0,2}\s+$/i.test(
      words.slice(0, match.index),
    );
  });
}

function tagTopics(name: string): Topic[] {
  const label = name.trim().replace(/[-_]+/g, " ");
  // Tags are often all lowercase. Only use shorthand for known acronyms.
  return topicsIn(
    /^(s3|rds|sqs|msk|vpc|iam|alb|nlb)$/i.test(label)
      ? label.toUpperCase()
      : label,
  );
}

function inLine(title: string) {
  const line = title.replace(/[–—]/g, "-").replace(/\s+/g, " ").trim();
  if (line.length <= 80) return line;
  const space = line.lastIndexOf(" ", 79);
  return line.slice(0, space > 50 ? space : 79) + "…";
}

const workingWith = (name: string) => `You are working with ${name} in`;
const workedWith = (name: string) => `You worked with ${name} in`;
const comesUp = (where: string) => (name: string) =>
  `${name} comes up in your ${where}`;

/** Only this person's own visible work can supply a title or a link. */
export function tiesTo({ tasks, projects, tags, notes }: Work): Ties {
  const ownProjects = projects.filter(
    (p) => !p.sharing || p.sharing.role === "owner",
  );
  const mine = new Set(ownProjects.map((p) => p.id));
  // A project’s automatic tag goes on every task. Match the project itself instead.
  const labels = new Map(
    tags
      .filter(
        (t) =>
          !t.shared &&
          !t.joined &&
          !t.isProjectPrimary &&
          (!t.projectId || mine.has(t.projectId)),
      )
      .map((t) => [t.id, tagTopics(t.name)]),
  );
  const tagged = (ids: string[]) => ids.flatMap((id) => labels.get(id) ?? []);

  // Keep the rank and dates local. Only the winning links go to the page.
  type Candidate = Pick<Tie, "kind" | "id" | "title"> & { at: string };
  const best = new Map<string, Tie & { rank: number; at: string }>();
  function offer(
    found: Topic[],
    thing: Candidate,
    rank: number,
    lead: (name: string) => string,
  ) {
    function put(id: string, score: number, name: string) {
      const held = best.get(id);
      if (
        held &&
        (held.rank < score || (held.rank === score && held.at >= thing.at))
      )
        return;
      best.set(id, { ...thing, rank: score, lead: lead(name) });
    }
    for (const t of found) {
      put(t.id, rank, t.name);
      // Work on EKS is work on Kubernetes too, a step further off.
      const under = topics.find((o) => o.id === t.on);
      if (under)
        put(under.id, rank + 0.5, `${t.name}, which uses ${under.name},`);
    }
  }

  for (const t of tasks) {
    if (t.shared || t.addedBy || fromOutside(t) || t.ticketMine === false)
      continue;
    const done = t.status === "done";
    const thing = {
      kind: "task" as const,
      id: t.id,
      title: t.title,
      at: t.completedAt ?? t.updatedAt ?? t.createdAt,
    };
    // A named task in progress comes first, then open tasks, projects,
    // completed tasks and notes. A mention in the details ranks below these.
    const rank = done ? 3 : t.status === "doing" ? 0 : 1;
    const lead = done
      ? workedWith
      : t.status === "doing"
        ? workingWith
        : comesUp("open task");
    offer(topicsIn(t.title), thing, rank, lead);
    offer(tagged(t.tagIds), thing, rank + 0.25, lead);
    offer(
      topicsIn([t.description, ...t.subtasks.map((s) => s.title)].join("\n")),
      thing,
      done ? 6 : 5,
      // The details name plenty that was never worked with.
      comesUp(done ? "finished task" : "open task"),
    );
  }
  for (const p of ownProjects)
    offer(
      [...topicsIn(p.title + "\n" + p.description), ...tagged(p.tagIds)],
      {
        kind: "project",
        id: p.id,
        title: p.title,
        at: p.updatedAt ?? p.createdAt,
      },
      2,
      comesUp("project"),
    );
  notes
    .filter(
      (n) =>
        !n.hidden &&
        n.shared?.by == null &&
        !fromOutside(n) &&
        !/^daily brief\b/i.test(n.title.trim()),
    )
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .forEach((n, i) => {
      const thing = {
        kind: "note" as const,
        id: n.id,
        title: n.title.trim() || "Untitled note",
        at: n.updatedAt,
      };
      offer(
        [...topicsIn(n.title), ...tagged(n.tagIds)],
        thing,
        4,
        comesUp("note"),
      );
      if (i < NOTES_READ) offer(topicsIn(n.body), thing, 7, comesUp("note"));
    });

  return Object.fromEntries(
    [...best].map(([topic, { kind, id, title, lead }]) => [
      topic,
      { kind, id, title: inLine(title), lead },
    ]),
  );
}
