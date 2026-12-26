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
import * as review from "@/lib/actions/daily-review";
import * as notes from "@/lib/actions/notes";
import * as projectMap from "@/lib/actions/project-map";
import * as projects from "@/lib/actions/projects";
import * as sharing from "@/lib/actions/sharing";
import * as tagActions from "@/lib/actions/tags";
import * as tasks from "@/lib/actions/tasks";
import * as timer from "@/lib/actions/task-timer";
import { shiftDay } from "@/lib/daily-review/day";
import { iso } from "@/lib/date";
import { changeReview } from "@/lib/db/daily-reviews";
import * as ownNotes from "@/lib/db/notes";
import * as ownTasks from "@/lib/db/tasks";
import type { Tag, Task } from "@/lib/schemas";
import * as access from "@/lib/sharing/access";
import { setNotesShared } from "@/lib/sharing/people-server";
import { getStore } from "@/lib/store/memory";
import { cssColor } from "@/lib/validation";
import { aRow } from "./daily-review-fixture";
import { call, type Call, junkIn } from "./junk";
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
      ...taskList.flatMap((t) => [
        t.due,
        t.start ?? null,
        t.end ?? null,
        t.createdAt,
        t.completedAt,
      ]),
      ...projectList.flatMap((p) => [p.start ?? null, p.due ?? null]),
      ...noteList.flatMap((n) => [n.createdAt, n.updatedAt]),
    ];
    if (!dates.every(isDate)) return "a date no page can draw";
    const categories = projectList.flatMap((p) => p.categories ?? []);
    const colors = [...projectList, ...tagList, ...categories].map(
      (row) => row.color,
    );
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
  const chores = await tagOf(olga, "chores", shared.id);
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
    startDate: DAY,
    endDate: DAY,
    tagNames: ["bugs"],
    lifeArea: "work",
  };
  const draft = (op: Record<string, unknown>) =>
    ({ summary: "s", ops: [op] }) as never;

  // Yesterday's review of each: answers about a task of the project, and work that goes into it.
  const today = iso();
  const yesterday = shiftDay(today, -1);
  const stamp = "e".repeat(24);
  const rowIds = ["w:00000001", "w:00000002", "w:00000003"];
  for (const who of [olga, ana]) {
    await changeReview(who.id, yesterday, "UTC", (day) => ({
      ...day,
      rows: [
        aRow({ id: rowIds[0], kind: "match", taskId: task.id, pick: "done", stamp }),
        aRow({ id: rowIds[1], projectId: shared.id, pick: "add_open", to: "today", stamp }),
        aRow({ id: rowIds[2], projectId: shared.id }),
        aRow({ id: "w:00000004", projectId: shared.id, small: true }),
      ],
    }));
  }
  const line = { date: yesterday, stamp };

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
      start: DAY,
      end: DAY,
      addTagIds: [bugs.id],
    }),
    call("saveCardsAction", projectMap.saveCardsAction, {
      projectId: shared.id,
      cards: [
        {
          id: task.id,
          order: 1.5,
          status: "doing",
          priority: "low",
          due: DAY,
          start: DAY,
          end: DAY,
          after: [added.id],
          labels: [bugs.id],
        },
        { id: added.id, order: 2 },
      ],
    }),
    call("setProjectLayoutAction", projectMap.setProjectLayoutAction, {
      projectId: shared.id,
      order: [bugs.id, ""],
      folded: [`tag:${bugs.id}`],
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
    call("updateTaskDetail, its days", tasks.updateTaskDetail, {
      id: task.id,
      startDate: DAY,
      startTime: "09:00",
      endDate: DAY,
      endTime: "10:00",
    }),
    call("updateTaskDetail, another day", tasks.updateTaskDetail, {
      id: task.id,
      day: DAY,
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
    call("applyReview", review.applyReview, {
      date: yesterday,
      today,
      life: "work",
      rows: rowIds.slice(0, 2).map((id) => ({ id, stamp })),
    }),
    call("answerReviewRows", review.answerReviewRows, {
      date: yesterday,
      rows: [
        {
          id: rowIds[0],
          stamp,
          pick: "still_open",
          to: "today",
          ticks: ["s1"],
        },
        { id: rowIds[2], stamp, pick: "add_done", to: null, ticks: [] },
      ],
    }),
    call("writeReviewWork", review.writeReviewWork, {
      ...line,
      id: rowIds[2],
      title: "a",
      projectId: shared.id,
      tagIds: [tagId],
      pick: "add_open",
      to: "today",
    }),
    call("gatherSmall", review.gatherSmall, {
      ...line,
      id: `m:${"d".repeat(24)}`,
    }),
    call("linkReviewRow", review.linkReviewRow, {
      ...line,
      id: rowIds[2],
      taskId: added.id,
    }),
    call(
      "undoChangesetAction, a task",
      changeset.undoChangesetAction,
      undo("task", task.id, {
        ...words,
        priority: "low",
        status: "done",
        completedAt: DAY,
        due: DAY,
        start: DAY,
        end: DAY,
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
          start: DAY,
          due: DAY,
        }),
        call(
          "undoChangesetAction, the project",
          changeset.undoChangesetAction,
          undo("project", shared.id, {
            ...words,
            color: "#ff0000",
            start: DAY,
            due: DAY,
          }) as never,
        ),
        call(
          "setProjectCategoriesAction",
          projectMap.setProjectCategoriesAction,
          {
            projectId: shared.id,
            categories: [
              {
                id: "d".repeat(24),
                name: "Quality",
                color: "#ff0000",
                x: 0.5,
                y: 0.5,
                tagIds: [bugs.id],
              },
            ],
          },
        ),
        call("updateTagAction", tagActions.updateTagAction, {
          id: bugs.id,
          name: "bug",
          color: "#ff0000",
        }),
        call("joinTagsAction", tagActions.joinTagsAction, {
          from: bugs.id,
          into: chores.id,
          confirm: true,
        }),
        call("restoreTagsAction", tagActions.restoreTagsAction, [
          sweptTag({ ...bugs, id: "c".repeat(24) }),
        ]),
        call("updateNoteAction", notes.updateNoteAction, note.id, "title", "a"),
        call("createNote", notes.createNote, {
          id: "e".repeat(24),
          title: "New note 2",
          body: "Text",
          tagIds: [flag.id],
          view: "both",
        }),
        call(
          "tagNoteFromWords",
          notes.tagNoteFromWords,
          note.id,
          ["bug", "never seen before"],
          false,
        ),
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
        call("createNote", notes.createNote, {
          id: "f".repeat(24),
          title: "New note 2",
          body: "Text",
          tagIds: [link],
          view: "work",
        }),
        call(
          "tagNoteFromWords",
          notes.tagNoteFromWords,
          herNote.id,
          [bugs.name],
          true,
        ),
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
