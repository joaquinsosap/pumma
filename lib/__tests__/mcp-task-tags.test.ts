// Tags on a task that exists, through the MCP: the tool handlers on the memory store, called as the server calls them.
import { beforeEach, describe, expect, it } from "vitest";
import type * as z from "zod/v4";
import { getSettings } from "@/lib/db/memory/settings";
import * as rawTasks from "@/lib/db/tasks";
import * as rawTags from "@/lib/db/tags";
import { MCP_SCOPE } from "@/lib/mcp/config";
import { runTool } from "@/lib/mcp/registry";
import { updateTask } from "@/lib/mcp/tools/write";
import type { Project, Tag, Task } from "@/lib/schemas";
import * as access from "@/lib/sharing/access";
import { getCurrentUserId, getStore } from "@/lib/store/memory";
import {
  account,
  letIn,
  linkTagOf,
  projectOf,
  tagOf,
  taskOf,
  type Account,
} from "./sharing-fixture";

type Reply = { text: string; data: Record<string, unknown> };

let me: Account;
let game: Project;
let flag: Tag;
let typo: Tag;
let right: Tag;
let task: Task;

/** With deleting off: changing a tag is never a delete. */
async function update(
  input: z.input<typeof updateTask.inputSchema>,
  who = me,
): Promise<Reply> {
  const settings = (await getSettings(getCurrentUserId()))!;
  const run = runTool(updateTask, {
    userId: who.id,
    clientId: "test-client",
    scopes: new Set([MCP_SCOPE.read, MCP_SCOPE.write]),
    settings: {
      ...settings,
      userId: who.id,
      mcp: { ...settings.mcp, enabled: true, allowDelete: false },
    },
    timeZone: "UTC",
  });
  const res = await run(updateTask.inputSchema.parse(input));
  if ("isError" in res) throw new Error(res.content[0].text);
  const { result } = res.structuredContent as { result: Reply["data"] };
  return { text: res.content[0].text, data: result };
}

const stored = async (id = task.id, who = me) =>
  (await rawTasks.getTask(who.id, id))!;

const tagNamed = async (name: string) =>
  (await rawTags.listTags(me.id)).find((t) => t.name === name);

const everything = () => {
  const { tasks, tags } = getStore();
  return JSON.stringify({ tasks, tags });
};

/** What a retag must never move. */
const rest = ({ tagIds, updatedAt, ...others }: Task & { updatedAt?: unknown }) => {
  void tagIds;
  void updatedAt;
  return others;
};

beforeEach(async () => {
  me = await account("Joa");
  game = await projectOf(me, "Farmer to Warlord");
  flag = await tagOf(me, "farmer-to-warlord", game.id, true);
  typo = await tagOf(me, "comabt", null);
  right = await tagOf(me, "combat", null);
  task = await rawTasks.insertTask(
    taskOf(me, {
      title: "Old task",
      description: "Words",
      subtasks: [{ id: "s1", title: "Step", done: true }],
      projectId: game.id,
      tagIds: [me.tags.personal, flag.id, typo.id],
      status: "done",
      createdAt: "2026-10-01",
      completedAt: "2026-10-02",
      timeSpentSec: 4200,
    }),
  );
});

describe("update_task on a task's tags", () => {
  it("swaps a wrong tag for the right one and changes nothing else", async () => {
    const before = await stored();
    const reply = await update({
      id: task.id,
      addTags: ["combat"],
      removeTags: ["comabt"],
    });
    expect(reply.data).toMatchObject({ ok: true, changed: ["tags"] });
    const after = await stored();
    expect(after.tagIds).toEqual([me.tags.personal, flag.id, right.id]);
    expect(rest(after)).toEqual(rest(before));
  });

  it("keeps the tags that were not named", async () => {
    await update({ id: task.id, addTags: ["combat"] });
    expect((await stored()).tagIds).toEqual([
      me.tags.personal,
      flag.id,
      typo.id,
      right.id,
    ]);
    // The tag itself outlives being taken off a task.
    await update({ id: task.id, removeTags: ["combat"] });
    expect(await tagNamed("combat")).toBeDefined();
  });

  it("can be sent again with the same outcome", async () => {
    const call = { id: task.id, addTags: ["combat"], removeTags: ["comabt"] };
    await update(call);
    const before = everything();
    const again = await update(call);
    expect(again.data).toMatchObject({
      ok: true,
      id: task.id,
      changed: [],
      notOnTask: ["comabt"],
    });
    expect(everything()).toBe(before);
  });

  it("puts a missing project tag back without moving the task", async () => {
    await rawTasks.updateTask(me.id, task.id, { tagIds: [me.tags.personal] });
    const reply = await update({ id: task.id, addTags: ["farmer-to-warlord"] });
    expect(reply.data).toMatchObject({ ok: true });
    expect(await stored()).toMatchObject({
      tagIds: [me.tags.personal, flag.id],
      projectId: game.id,
    });
  });

  it("takes another project's tag off a task that never belonged there", async () => {
    const other = await projectOf(me, "Shop");
    const wrong = await tagOf(me, "shop", other.id, true);
    await rawTasks.updateTask(me.id, task.id, {
      tagIds: [me.tags.personal, wrong.id],
    });
    await update({ id: task.id, removeTags: ["shop"] });
    expect(await stored()).toMatchObject({
      tagIds: [me.tags.personal],
      projectId: game.id,
    });
  });

  it("makes a tag nobody has, once, and says it is new", async () => {
    const reply = await update({
      id: task.id,
      addTags: [" balance ", "Balance"],
    });
    expect(reply.data).toMatchObject({ ok: true, newTags: ["balance"] });
    expect(reply.text).toContain("1 of the added tags is new");
    const made = await tagNamed("balance");
    expect((await stored()).tagIds).toContain(made!.id);
    expect(await tagNamed("Balance")).toBeUndefined();
  });

  it("finds a tag whatever its capitals, and tells two apart by them", async () => {
    await update({ id: task.id, removeTags: ["COMABT"] });
    expect((await stored()).tagIds).toEqual([me.tags.personal, flag.id]);

    const capital = await tagOf(me, "Combat", null);
    await rawTasks.updateTask(me.id, task.id, {
      tagIds: [me.tags.personal, flag.id, capital.id],
    });
    await update({ id: task.id, addTags: ["combat"], removeTags: ["Combat"] });
    expect((await stored()).tagIds).toEqual([
      me.tags.personal,
      flag.id,
      right.id,
    ]);
  });

  it("moves the task by projectId, and tags it for where it lands", async () => {
    const shop = await projectOf(me, "Shop");
    const shopTag = await tagOf(me, "shop", shop.id, true);
    const checkout = await tagOf(me, "checkout", shop.id);
    const reply = await update({
      id: task.id,
      projectId: shop.id,
      addTags: ["checkout"],
      removeTags: ["comabt"],
    });
    expect(reply.data).toMatchObject({ ok: true, changed: ["projectId", "tags"] });
    const after = await stored();
    expect(after.projectId).toBe(shop.id);
    expect(new Set(after.tagIds)).toEqual(
      new Set([me.tags.personal, shopTag.id, checkout.id]),
    );
  });

  it("changes tags and a checklist in one call", async () => {
    const reply = await update({
      id: task.id,
      addTags: ["combat"],
      subtasks: [{ title: "Step" }, { title: "Next" }],
    });
    expect(reply.data).toMatchObject({ changed: ["tags", "subtasks"] });
    const after = await stored();
    expect(after.tagIds).toContain(right.id);
    expect(after.subtasks.map((t) => [t.title, t.done])).toEqual([
      ["Step", true],
      ["Next", false],
    ]);
  });

  it("keeps the finishing day of a closed task that is sent as done", async () => {
    const reply = await update({
      id: task.id,
      status: "done",
      addTags: ["combat"],
    });
    expect(reply.data).toMatchObject({ changed: ["tags"] });
    expect((await stored()).completedAt).toBe("2026-10-02");
  });

  it("keeps the side in step with the life tags", async () => {
    await update({ id: task.id, addTags: ["work"] });
    expect((await stored()).lifeArea).toBe("both");
    await update({ id: task.id, removeTags: ["personal"] });
    expect((await stored()).lifeArea).toBe("work");
  });

  it("leaves the side of a task with no life tag alone", async () => {
    await rawTasks.updateTask(me.id, task.id, {
      tagIds: [flag.id, typo.id],
      lifeArea: "work",
    });
    await update({ id: task.id, removeTags: ["comabt"] });
    expect(await stored()).toMatchObject({
      tagIds: [flag.id],
      lifeArea: "work",
    });
  });

  it("turns the whole call down, making no tag, for one tag it can't change", async () => {
    const other = await projectOf(me, "Shop");
    await tagOf(me, "shop", other.id, true);
    const refused: [string, object, string][] = [
      ["another project's tag", { addTags: ["fresh", "shop"] }, "shop"],
      ["the tag that files it", { removeTags: ["Farmer-To-Warlord"] }, "Farmer-To-Warlord"],
      ["its only side", { addTags: ["fresh"], removeTags: ["personal"] }, "personal"],
      ["one tag both ways", { addTags: ["Comabt"], removeTags: ["comabt"] }, "Comabt"],
      ["a word of the capture bar", { addTags: ["fresh", "high"] }, "high"],
    ];
    const before = everything();
    for (const [what, tags, tag] of refused) {
      const reply = await update({ id: task.id, title: "Renamed", ...tags });
      expect(reply.data, what).toMatchObject({ ok: false, tag });
      expect(reply.text, what).toContain("Nothing changed.");
      expect(everything(), what).toBe(before);
    }
  });

  it("takes the last side off when the same call picks the other", async () => {
    await update({ id: task.id, lifeArea: "work", removeTags: ["personal"] });
    const after = await stored();
    expect(after.lifeArea).toBe("work");
    expect(after.tagIds).toContain(me.tags.work);
    expect(after.tagIds).not.toContain(me.tags.personal);
  });

  it("makes no tag for a task that is not there", async () => {
    const before = everything();
    const reply = await update({ id: "0".repeat(24), addTags: ["fresh"] });
    expect(reply.data).toMatchObject({ ok: false });
    expect(everything()).toBe(before);
  });

  it("still says there is nothing to change for empty lists", async () => {
    const reply = await update({ id: task.id, addTags: [], removeTags: [] });
    expect(reply.data).toMatchObject({ ok: false });
  });
});

describe("in a project somebody else shared", () => {
  let editor: Account;
  let viewer: Account;
  let bugs: Tag;

  beforeEach(async () => {
    [editor, viewer] = [await account("Ed"), await account("Vi")];
    bugs = await tagOf(me, "bugs", game.id);
    await letIn(me, game, editor, "editor");
    await letIn(me, game, viewer, "viewer");
  });

  it("an editor changes the project's tags, and the owner's own stay on", async () => {
    await update({ id: task.id, addTags: ["bugs"] }, editor);
    expect((await stored()).tagIds).toEqual([
      me.tags.personal,
      flag.id,
      typo.id,
      bugs.id,
    ]);
    await update({ id: task.id, removeTags: ["bugs"] }, editor);
    expect((await stored()).tagIds).toEqual([me.tags.personal, flag.id, typo.id]);
  });

  it("nothing else goes on or comes off, and no tag is made", async () => {
    const link = await linkTagOf(editor, game);
    const linkName = (await access.listTags(editor.id)).find(
      (t) => t.id === link,
    )!.name;
    await tagOf(editor, "mine", null);
    await update({ id: task.id, addTags: ["bugs"] }, editor);
    const before = everything();
    const tries: [string, Account, object][] = [
      ["an editor's own tag", editor, { addTags: ["mine"] }],
      ["a new tag", editor, { addTags: ["fresh"] }],
      ["the editor's side", editor, { removeTags: ["work"] }],
      ["the project's own tag", editor, { removeTags: [linkName] }],
      ["a viewer", viewer, { addTags: ["bugs"] }],
    ];
    for (const [what, who, tags] of tries) {
      const reply = await update({ id: task.id, ...tags }, who);
      expect(reply.data, what).toMatchObject({ ok: false });
      expect(reply.text, what).not.toMatch(/Joa|Warlord/);
      expect(everything(), what).toBe(before);
    }
  });

  it("the project's tag can't pull the editor's own task into it", async () => {
    const own = await rawTasks.insertTask(taskOf(editor, { title: "Private" }));
    const reply = await update({ id: own.id, addTags: ["bugs"] }, editor);
    expect(reply.data).toMatchObject({ ok: false });
    expect(await stored(own.id, editor)).toMatchObject({
      projectId: null,
      tagIds: [editor.tags.personal],
    });
  });
});
