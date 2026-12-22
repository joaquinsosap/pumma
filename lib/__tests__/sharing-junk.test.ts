// Nothing one person sends can stop another person's pages.
//
// What somebody writes in a shared project is drawn on everybody's pages, and a
// row that does not read back stops all of them. So each action that writes one
// is called the way the app calls it, then again with every value in turn
// swapped for junk. After each call the other people's lists still load, with
// dates and colours a page can draw, and no row went to an account it names.
import { expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ userId: "" }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(),
}));
vi.mock("@/lib/auth/session", () => ({
  requireUserId: async () => session.userId,
  getSessionUserId: async () => session.userId,
}));

import * as changeset from "@/lib/actions/changeset";
import * as notes from "@/lib/actions/notes";
import * as projects from "@/lib/actions/projects";
import * as sharing from "@/lib/actions/sharing";
import * as tagActions from "@/lib/actions/tags";
import * as tasks from "@/lib/actions/tasks";
import * as timer from "@/lib/actions/task-timer";
import * as ownNotes from "@/lib/db/notes";
import * as ownTasks from "@/lib/db/tasks";
import type { Tag, Task } from "@/lib/schemas";
import * as access from "@/lib/sharing/access";
import { setNotesShared } from "@/lib/sharing/people-server";
import { getStore } from "@/lib/store/memory";
import { cssColor } from "@/lib/validation";
import {
  account,
  letIn,
  linkTagOf,
  projectOf,
  tagOf,
  taskOf,
  type Account,
} from "./sharing-fixture";

const DAY = "2026-12-24";
const JUNK = [
  undefined,
  null,
  1.5,
  "",
  "garbage",
  "2026-99-99",
  "red;position:fixed",
  {},
  [null],
];

type Call = {
  name: string;
  run: (args: unknown[]) => Promise<unknown>;
  args: unknown[];
};

/** One action with the arguments the app gives it. */
const call = <A extends unknown[]>(
  name: string,
  action: (...args: A) => Promise<unknown>,
  ...args: A
): Call => ({ name, run: (sent) => action(...(sent as A)), args });

/** Every place in a value, as a path to it. */
function* placesIn(value: unknown, path: string[] = []): Generator<string[]> {
  if (path.length) yield path;
  if (!value || typeof value !== "object") return;
  for (const [key, inner] of Object.entries(value)) {
    yield* placesIn(inner, [...path, key]);
  }
}

/** The same value with another one at a place in it. */
function swapped(value: unknown, [key, ...rest]: string[], to: unknown) {
  const copy = structuredClone(value) as Record<string, unknown>;
  copy[key] = rest.length ? swapped(copy[key], rest, to) : to;
  return copy;
}

/** The arguments with each value swapped for each piece of junk, and with an account and an id nobody asked for. */
function* junkIn(args: unknown[]): Generator<[string, unknown[]]> {
  for (const path of placesIn(args)) {
    for (const junk of JUNK) {
      const how = `${path.join(".")} = ${JSON.stringify(junk)}`;
      yield [how, swapped(args, path, junk) as unknown as unknown[]];
    }
    for (const forged of ["userId", "_id"]) {
      const at = path.reduce<unknown>((v, k) => (v as never)[k], args);
      if (!at || typeof at !== "object" || Array.isArray(at)) continue;
      const to = { ...at, [forged]: "somebody-else" };
      const how = `${path.join(".")} + ${forged}`;
      yield [how, swapped(args, path, to) as unknown as unknown[]];
    }
  }
}

const isDate = (date: string | null) =>
  date === null ||
  (/^\d{4}-\d{2}-\d{2}/.test(date) && Number.isFinite(Date.parse(date)));

/** What is wrong with one person's lists, read as their pages read them. */
async function troubleFor(who: Account): Promise<string | null> {
  try {
    const [taskList, projectList, tagList, noteList] = await Promise.all([
      access.listTasks(who.id),
      access.listProjects(who.id),
      access.listTags(who.id),
      access.listNotes(who.id),
    ]);
    const dates = [
      ...taskList.flatMap((t) => [t.due, t.createdAt, t.completedAt]),
      ...noteList.flatMap((n) => [n.createdAt, n.updatedAt]),
    ];
    if (!dates.every(isDate)) return "a date no page can draw";
    const colors = [...projectList, ...tagList].map((row) => row.color);
    if (!colors.every((c) => cssColor.safeParse(c).success)) {
      return "something that is no colour";
    }
    return null;
  } catch {
    return "no pages at all";
  }
}

it("holds for every action, whoever sends the junk", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const olga = await account("Olga");
  const ana = await account("Ana");
  const shared = await projectOf(olga, "Game Dev Ops");
  const flag = await tagOf(olga, "game-dev-ops", shared.id, true);
  const bugs = await tagOf(olga, "bugs", shared.id);
  await letIn(olga, shared, ana, "editor");
  const link = await linkTagOf(ana, shared);
  await setNotesShared(olga.id, shared.id, true);
  await setNotesShared(ana.id, shared.id, true);

  const task = await ownTasks.insertTask({
    ...taskOf(olga, { title: "Fix the sprinkler", due: DAY }),
    projectId: shared.id,
    tagIds: [flag.id],
    subtasks: [{ id: "s1", title: "Find it", done: false }],
  });
  const mine = await ownTasks.insertTask(taskOf(ana, { title: "Private" }));
  const added = (await access.insertTask({
    ...taskOf(ana, { title: "Oil the hinges" }),
    projectId: shared.id,
  }))!;
  const noteOf = (who: Account, tagId: string) =>
    ownNotes.insertNote({
      userId: who.id,
      title: "Plan",
      body: "Text",
      tagIds: [tagId],
      pinned: false,
      lifeArea: "work",
      createdAt: DAY,
      updatedAt: DAY,
    });
  const note = await noteOf(olga, flag.id);
  const herNote = await noteOf(ana, link);

  const undoDelete = (deleted: Task) =>
    tasks.undoDeleteTask(JSON.stringify(deleted));
  const undoDeletes = (deleted: Task[]) =>
    tasks.undoDeleteTasks(JSON.stringify(deleted));
  const sweptTag = ({ id, ...tag }: Tag) => ({ ...tag, _id: id });
  const undo = (
    entity: "task" | "project" | "note",
    id: string,
    before: Record<string, unknown>,
  ) => ({ created: [], updated: [{ entity, id, before }] });
  const words = { title: "a", description: "b" };
  const fields = {
    ...words,
    priority: "low",
    status: "doing",
    date: DAY,
    tagNames: ["bugs"],
    lifeArea: "work",
  };
  const draft = (op: Record<string, unknown>) =>
    ({ summary: "s", ops: [op] }) as never;

  /** What both of them can send about a task of the project. */
  const onTasks = (tagId: string, deleted: Task) => [
    call("createFromOmni", tasks.createFromOmni, {
      text: "Buy oil #bugs",
      type: "task",
      projectId: shared.id,
      due: DAY,
      priority: "low",
      lifeView: "work",
      tagIds: [tagId],
    }),
    call("moveTaskOnBoard", tasks.moveTaskOnBoard, {
      id: task.id,
      status: "doing",
      columnIds: [task.id, added.id],
      fromColumnIds: [added.id],
    }),
    call("bulkUpdateTasks", tasks.bulkUpdateTasks, {
      ids: [task.id, added.id],
      priority: "low",
      status: "doing",
      due: DAY,
      addTagIds: [bugs.id],
    }),
    call("updateTaskDetail", tasks.updateTaskDetail, {
      id: task.id,
      ...words,
      tagIds: [tagId],
      priority: "low",
      due: DAY,
    }),
    call("updateTaskDetail, the time", tasks.updateTaskDetail, {
      id: task.id,
      dueTime: "10:30",
    }),
    call("saveTaskWords", tasks.saveTaskWords, {
      id: task.id,
      field: "description",
      value: "It leaks",
      over: [""],
    }),
    call("changeTaskSubtask", tasks.changeTaskSubtask, {
      id: task.id,
      change: { kind: "add", id: "s2", title: "Fix it" },
    }),
    call("undoDeleteTask", undoDelete, { ...deleted, id: "a".repeat(24) }),
    call("undoDeleteTasks", undoDeletes, [{ ...deleted, id: "b".repeat(24) }]),
    call(
      "undoChangesetAction, a task",
      changeset.undoChangesetAction,
      undo("task", task.id, {
        ...words,
        priority: "low",
        status: "done",
        completedAt: DAY,
        due: DAY,
        tagIds: [tagId],
      }) as never,
    ),
  ];

  const sent: [Account, Account, Call[]][] = [
    [
      olga,
      ana,
      [
        ...onTasks(flag.id, task),
        call(
          "applyChangesetAction, a task",
          changeset.applyChangesetAction,
          draft({
            op: "create",
            entity: "task",
            refId: "r",
            fields: { ...fields, projectId: shared.id },
          }),
        ),
        call("setTaskTimeSpent", timer.setTaskTimeSpent, {
          taskId: task.id,
          timeSpentSec: 60,
        }),
        call("updateProjectDetail", projects.updateProjectDetail, {
          id: shared.id,
          ...words,
          lifeArea: "work",
          color: "oklch(0.6 0.1 20)",
        }),
        call(
          "undoChangesetAction, the project",
          changeset.undoChangesetAction,
          undo("project", shared.id, { ...words, color: "#ff0000" }) as never,
        ),
        call("updateTagAction", tagActions.updateTagAction, {
          id: bugs.id,
          name: "bug",
          color: "#ff0000",
        }),
        call("restoreTagsAction", tagActions.restoreTagsAction, [
          sweptTag({ ...bugs, id: "c".repeat(24) }),
        ]),
        call("updateNoteAction", notes.updateNoteAction, note.id, "title", "a"),
        call(
          "undoChangesetAction, a note",
          changeset.undoChangesetAction,
          undo("note", note.id, { title: "a", body: "b" }) as never,
        ),
        call("shareNotesAction", sharing.shareNotesAction, {
          projectId: shared.id,
          on: true,
        }),
      ],
    ],
    [
      ana,
      olga,
      [
        ...onTasks(link, added),
        call("setTaskProject", tasks.setTaskProject, {
          id: mine.id,
          projectId: shared.id,
        }),
        call("restoreTagsAction", tagActions.restoreTagsAction, [
          { ...sweptTag({ ...bugs, id: "d".repeat(24) }), userId: ana.id },
        ]),
        call("updateNoteAction", notes.updateNoteAction, herNote.id, "body", "a"),
        call(
          "undoChangesetAction, her note",
          changeset.undoChangesetAction,
          undo("note", herNote.id, { title: "a", body: "b" }) as never,
        ),
        call("setJoinedSideAction", sharing.setJoinedSideAction, {
          projectId: shared.id,
          lifeArea: "both",
        }),
      ],
    ],
  ];

  const saved = structuredClone(getStore());
  const rowsOf = (store: typeof saved) =>
    [store.tasks, store.projects, store.tags, store.notes].flat();
  const accounts = new Set(rowsOf(saved).map((row) => row.userId));
  const wrong: string[] = [];

  for (const [sender, reader, calls] of sent) {
    for (const { name, run, args } of calls) {
      const from = `${sender === ana ? "a member's" : "the owner's"} ${name}`;
      session.userId = sender.id;
      Object.assign(getStore(), structuredClone(saved));
      const res = (await run(args)) as { ok: boolean };
      // A call the app would not make proves nothing about the ones below.
      expect(res, from).toMatchObject({ ok: true });

      for (const [how, junk] of junkIn(args)) {
        Object.assign(getStore(), structuredClone(saved));
        await run(junk).catch(() => {});
        const trouble = await troubleFor(reader);
        if (trouble) wrong.push(`${from}, ${how}: ${trouble}`);
        if (!rowsOf(getStore()).every((row) => accounts.has(row.userId))) {
          wrong.push(`${from}, ${how}: a row in an account it names`);
        }
      }
    }
  }
  expect(wrong).toEqual([]);
}, 60_000);
