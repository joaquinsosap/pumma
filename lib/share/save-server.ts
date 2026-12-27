// Keeping what somebody shared, and putting it where they say. The phone and
// the page for Android both come through here, with an account already known.
//
// The link is stored and never opened. The words an app sends with it are a
// stranger's: they name the thing, and nothing in them is read as a tag, a day
// or an order.
import "server-only";

import { keyedHash } from "@/lib/crypto";
import * as ownNotes from "@/lib/db/notes";
import { getSettings } from "@/lib/db/settings";
import * as ownTags from "@/lib/db/tags";
import * as ownTasks from "@/lib/db/tasks";
import { iso } from "@/lib/date";
import { syncGoalsForProject } from "@/lib/goal-sync-server";
import {
  deriveLifeAreaFromTags,
  hasLifeTag,
  withLifeTags,
  withProjectLifeTags,
} from "@/lib/life-area-sync";
import {
  lifeSideOfProject,
  projectIdFromTags,
  withProjectTags,
  withSingleProjectTag,
} from "@/lib/project-tags";
import type { Note, Project, Tag, Task, TaskDoc } from "@/lib/schemas";
import {
  findLink,
  keptLink,
  linkKey,
  SHARE_TEXT_MAX,
  shareKey,
  type FoundLink,
} from "@/lib/share/link";
import { againRows, firstRows, pickOf, rowOf, tagsByUse } from "@/lib/share/menu";
import {
  IDEA_FOLDER,
  IDEA_TAG,
  isAutoTitle,
  lastFinding,
  namedAfter,
  ownWords,
  SHARED_TAG,
  sharedContent,
  shortly,
  sinceDay,
  withWords,
} from "@/lib/share/words";
import {
  ensureTags,
  getProject,
  getTasksByIds,
  insertNote,
  listNotes,
  listProjects,
  listTags,
  listTasks,
  updateNote,
  updateTask,
} from "@/lib/sharing/access";
import {
  moveRefusal,
  othersIn,
  ownTagIds,
  readIn,
  taskRefusal,
} from "@/lib/sharing/rules";
import { dayOfStamp, formatTimeHMInTz } from "@/lib/timezone";
import { pickTimezone } from "@/lib/timezone-server";
import { noteBody } from "@/lib/validation";

export type SavedShare = {
  ok: true;
  id: string;
  /** It was here before, and nothing was made. */
  again: boolean;
  /** What the phone says above its list. */
  say: string;
  /** The list, and the longer one behind "All my tags...". */
  rows: string[];
  all: string[];
};
export type NotSaved = { ok: false; say: string };

const no = (say: string): NotSaved => ({ ok: false, say });

const TOO_LONG = `That is too long to keep: ${SHARE_TEXT_MAX.toLocaleString("en-US")} characters at most.`;
const GONE = "That one is not in PUMMA any more.";

/** The same id for the same thing in one account, so two sends at once can't make two. Keyed, because an id must not tell what was shared. */
const shareId = (userId: string, found: FoundLink) =>
  keyedHash(`share|${userId}|${shareKey(found)}`).slice(0, 24);

const isTaken = (err: unknown) =>
  (err as { code?: unknown })?.code === 11000 ||
  (err instanceof Error && err.message.includes("E11000"));

async function dayFor(userId: string) {
  const timeZone = pickTimezone(await getSettings(userId));
  return { timeZone, today: iso(new Date(), timeZone) };
}

/** The tag everything shared wears. None when this person's own #shared files things in a project: the fields say it was shared. */
async function sharedTag(userId: string, tags: Tag[]): Promise<string | null> {
  const own = tags.find((t) => !t.shared && t.name.toLowerCase() === SHARED_TAG);
  if (own) return own.projectId ? null : own.id;
  return (await ownTags.ensureTags(userId, [SHARED_TAG]))[0];
}

/** The tag that makes it an idea. A new one brings its notes folder. */
async function ideaTag(userId: string, tags: Tag[]): Promise<string> {
  const own = tags.find((t) => !t.shared && t.name.toLowerCase() === IDEA_TAG);
  if (own) return own.id;
  const [id] = await ownTags.ensureTags(userId, [IDEA_TAG]);
  await ownTags.updateTag(userId, id, { folder: IDEA_FOLDER });
  return id;
}

/** Whether this row is that shared thing. */
function isSame(
  row: Pick<Task, "sourceAt" | "sourceUrl" | "title">,
  text: string,
  found: FoundLink,
): boolean {
  if (!row.sourceAt) return false;
  if (found.url) {
    return Boolean(row.sourceUrl) && linkKey(row.sourceUrl!) === linkKey(found.url);
  }
  return !row.sourceUrl && (text || row.title) === found.text;
}

/** Keep what an app handed over. Asked twice, it answers what became of the first. */
export async function saveShare(
  userId: string,
  { text, from }: { text: string; from: string },
): Promise<SavedShare | NotSaved> {
  if (text.length > SHARE_TEXT_MAX) return no(TOO_LONG);
  const found = findLink(text);
  if (!found.url && !found.text) return no("There was nothing in it to save.");

  await ownTags.ensureLifeTags(userId);
  const [tags, tasks, notes, { timeZone, today }] = await Promise.all([
    listTags(userId),
    listTasks(userId),
    listNotes(userId).then((rows) => rows.filter((n) => !n.shared?.by)),
    dayFor(userId),
  ]);
  const offered = tagsByUse(tags, [...tasks, ...notes]);
  const all = offered.map(rowOf);

  const answerAgain = async (row: Task | Note): Promise<SavedShare> => {
    const isTask = "description" in row;
    const project = isTask && row.projectId ? await getProject(userId, row.projectId) : null;
    const since = dayOfStamp(row.sourceAt, timeZone) ?? row.createdAt;
    const place = isTask ? project && `, in ${project.title}` : ", in Notes";
    const finding = lastFinding(isTask ? row.description : row.body);
    return {
      ok: true,
      id: row.id,
      again: true,
      say: `You already have this one, since ${sinceDay(since, today)}${place ?? ""}.${finding ? ` ${finding}` : ""}`,
      rows: againRows(offered),
      all,
    };
  };

  const before =
    tasks.find((t) => isSame(t, t.description, found)) ??
    notes.find((n) => isSame(n, n.body, found));
  if (before) return answerAgain(before);

  const now = new Date();
  const shared = await sharedTag(userId, tags);
  const tagIds = withLifeTags(shared ? [shared] : [], "both", tags);
  const doc = {
    ...sharedContent(
      found,
      { day: today, time: formatTimeHMInTz(now, timeZone) },
      new Set([...tasks, ...notes].map((row) => row.title)),
    ),
    userId,
    tagIds,
    priority: "med" as const,
    status: "todo" as const,
    // Never a day, whatever "due today" says in Settings: it is kept, not planned.
    due: null,
    projectId: null,
    goalId: null,
    lifeArea: deriveLifeAreaFromTags(tagIds, tags),
    order: -Date.now(),
    createdAt: today,
    completedAt: null,
    ...(found.text ? { guestText: true } : {}),
    sourceUrl: keptLink(found.url),
    sourceAt: now.toISOString(),
    sourceFrom: from,
  };
  const _id = shareId(userId, found);
  let made: Task;
  try {
    made = await ownTasks.insertTask({ ...doc, _id });
  } catch (err) {
    if (!isTaken(err)) throw err;
    // The same thing got in a moment ago. Or its id went to another account with a moved task, and this one is new here.
    const first = await ownTasks.getTask(userId, _id);
    if (first?.sourceAt) return answerAgain(first);
    made = await ownTasks.insertTask(doc);
  }
  return {
    ok: true,
    id: made.id,
    again: false,
    say: "Saved in PUMMA. Add a tag, or close this.",
    rows: firstRows(offered),
    all,
  };
}

export type Placing = {
  id: string;
  /** The rows that were pressed. */
  picks?: string[];
  /** Why they kept it, with #tags in it or without. */
  words?: string;
};

type Asked = {
  tags: Tag[];
  /** Tags to put on, typed or pressed, and what they are called. */
  tagIds: string[];
  names: string[];
  idea: boolean;
  words: string;
};

/** Put a tag, a few words, or both on something that was shared. It reaches nothing else. */
export async function placeShare(
  userId: string,
  { id, picks = [], words = "" }: Placing,
): Promise<{ ok: boolean; say: string }> {
  const tags = await listTags(userId);
  const pressed = picks.map((row) => pickOf(row, tags));
  const typed = ownWords(words, tags);
  if (typed.text.length > 5_000) return no("That is too long. The limit is 5,000 characters.");
  const named = [
    ...pressed.flatMap((p) => (p.is === "tag" ? [p.tagId] : [])),
    ...typed.tagIds,
  ];
  const idea = typed.idea || pressed.some((p) => p.is === "idea");
  if (!named.length && !typed.newTagNames.length && !idea && !typed.text) {
    return { ok: true, say: "Saved in PUMMA." };
  }

  // Read again whenever another write got in between the read and the save.
  for (let attempt = 0; attempt < 5; attempt++) {
    const [task] = await getTasksByIds(userId, [id]);
    const note = task ? null : await ownNotes.getNote(userId, id);
    if (!(task ?? note)?.sourceAt) return no(GONE);
    const target = await targetOf(userId, named, tags);
    const refused = task && refusalFor(task, target);
    if (refused) return no(refused);
    const asked: Asked = {
      tags,
      // Made only once it is known that they go on.
      tagIds: [...new Set([...named, ...(await ensureTags(userId, typed.newTagNames))])],
      names: [
        ...tags.filter((t) => named.includes(t.id)).map((t) => t.name),
        ...typed.newTagNames,
      ],
      idea,
      words: typed.text,
    };
    const say = task
      ? idea && canBeNote(task)
        ? await toIdea(userId, task, asked)
        : await placeTask(userId, task, target, asked)
      : await placeNote(userId, note!, asked);
    if (say) return { ok: true, say };
  }
  return no("It kept changing while saving. It is in PUMMA as it was.");
}

async function targetOf(userId: string, tagIds: string[], tags: Tag[]) {
  const projectId = projectIdFromTags(tagIds, tags);
  return projectId ? getProject(userId, projectId) : null;
}

const refusalFor = (task: Task, target: Project | null) =>
  taskRefusal(task, "edit") ?? (target && moveRefusal(task, target));

/** A task with nothing on it a note has no place for. */
const canBeNote = (t: Task) =>
  !t.shared?.owner &&
  t.status === "todo" &&
  !t.subtasks.length &&
  !t.due &&
  !t.start &&
  !t.end &&
  !t.days &&
  !t.timeSpentSec &&
  !t.timerStartedAt &&
  !t.ticketUrl;

/** Their words name it while nothing else did, and go on top of the text otherwise. */
function withOwnWords(
  { title, text, url }: { title: string; text: string; url: string | null },
  words: string,
): { title: string; text: string } {
  if (!words || !isAutoTitle(title, url)) return { title, text: withWords(text, words) };
  const named = namedAfter(words);
  return { title: named.title, text: withWords(text, named.rest) };
}

const saidWords = (words: string) => (words ? `: ${shortly(words)}` : "");

/** The tags with a typed #work or #personal in place of both. */
function withAsked(current: string[], asked: Asked): string[] {
  const kept = hasLifeTag(asked.tagIds, asked.tags)
    ? current.filter((id) => !hasLifeTag([id], asked.tags))
    : current;
  return [...new Set([...kept, ...asked.tagIds])];
}

/** Null when somebody wrote to it since it was read. */
async function placeTask(
  userId: string,
  task: Task,
  target: Project | null,
  asked: Asked,
): Promise<string | null> {
  const { tags, words } = asked;
  const tagIds = withAsked(task.tagIds, asked);
  // Pressed on something that can't be a note any more, it is still marked as one.
  if (asked.idea) tagIds.push(await ideaTag(userId, tags));
  const named = withOwnWords(
    { title: task.title, text: task.description, url: task.sourceUrl ?? null },
    words,
  );
  if (!noteBody.safeParse(named.text).success) return "That does not fit in it any more.";
  const patch: Partial<TaskDoc> = {
    tagIds,
    ...(words ? { title: named.title, description: named.text } : {}),
  };
  if (target) {
    patch.projectId = target.id;
    patch.tagIds = withProjectLifeTags(
      withProjectTags(withSingleProjectTag(tagIds, target.id, tags), target, tags),
      lifeSideOfProject(target.title) ?? target.lifeArea,
      tags,
    );
  }
  patch.lifeArea = deriveLifeAreaFromTags(patch.tagIds!, tags);
  const moves = target && target.id !== task.projectId;
  const joins = moves && target.sharing && target.sharing.role !== "owner";
  const saved = await updateTask(
    userId,
    task.id,
    patch,
    // Into somebody else's project it goes by its own check of the row.
    joins ? undefined : { updatedAt: task.updatedAt },
  );
  if (!saved) return null;
  if (moves) {
    await syncGoalsForProject(userId, target.id);
    if (task.projectId) await syncGoalsForProject(userId, task.projectId);
  }
  if (target) {
    const others = othersIn(target);
    const seen = others ? `. ${others} will see it` : "";
    return `Saved in ${target.title}${saidWords(words)}${seen}`;
  }
  return saidOf(asked);
}

/** "Tagged #music: for the intro", or the words alone. */
function saidOf({ names, words, idea }: Asked): string {
  const all = idea ? [...names, IDEA_TAG] : names;
  if (!all.length) return `Saved in PUMMA${saidWords(words)}`;
  return `Tagged ${all.map((n) => `#${n}`).join(", ")}${saidWords(words)}`;
}

/** The task becomes a note under the same id. It goes once the note is stored, and only as it was read. */
async function toIdea(
  userId: string,
  task: Task,
  asked: Asked,
): Promise<string | null> {
  const { tags, words } = asked;
  const { today } = await dayFor(userId);
  const tagIds = ownTagIds(
    [await ideaTag(userId, tags), ...withAsked(task.tagIds, asked)],
    tags,
  );
  const named = withOwnWords(
    { title: task.title, text: task.description, url: task.sourceUrl ?? null },
    words,
  );
  if (!(await ownNotes.getNote(userId, task.id))) {
    await insertNote({
      _id: task.id,
      userId,
      title: named.title,
      body: named.text,
      tagIds,
      pinned: false,
      lifeArea: deriveLifeAreaFromTags(tagIds, tags),
      createdAt: task.createdAt,
      updatedAt: today,
      ...(task.guestText ? { guestText: true } : {}),
      sourceUrl: task.sourceUrl,
      sourceAt: task.sourceAt,
      sourceFrom: task.sourceFrom,
      checkedAt: task.checkedAt,
    });
  }
  const gone = await ownTasks.deleteTasks(userId, [task.id], {
    updatedAt: task.updatedAt,
  });
  if (!gone) {
    // Written to meanwhile: the note would miss that, so it is made again from the newer task.
    if (await ownTasks.getTask(userId, task.id)) await ownNotes.deleteNote(userId, task.id);
    return null;
  }
  if (task.projectId) await syncGoalsForProject(userId, task.projectId);
  return `Saved as an idea in Notes${saidWords(words)}`;
}

async function placeNote(
  userId: string,
  note: Note,
  asked: Asked,
): Promise<string> {
  const { tags, words, idea } = asked;
  const { today } = await dayFor(userId);
  const added = withAsked(note.tagIds, asked);
  const tagIds = ownTagIds(
    idea ? [...added, await ideaTag(userId, tags)] : added,
    tags,
  );
  const named = withOwnWords(
    { title: note.title, text: note.body, url: note.sourceUrl ?? null },
    words,
  );
  if (!noteBody.safeParse(named.text).success) return "That does not fit in it any more.";
  await updateNote(userId, note.id, {
    tagIds,
    lifeArea: deriveLifeAreaFromTags(tagIds, tags),
    ...(words ? { title: named.title, body: named.text } : {}),
    updatedAt: today,
  });
  const others = readIn(tagIds, tags, await listProjects(userId)).flatMap(
    (p) => othersIn(p) ?? [],
  );
  const seen = others.length ? `. ${others.join(" and ")} can read it` : "";
  return `${saidOf(asked)}${seen}`;
}
