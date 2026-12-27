// Links between tasks through the MCP: set, put back, and never a circle or a way into another project.
import { beforeEach, expect, it } from "vitest";
import type * as z from "zod/v4";
import { getSettings } from "@/lib/db/memory/settings";
import { getTask, insertTask } from "@/lib/db/tasks";
import { MCP_SCOPE } from "@/lib/mcp/config";
import { runTool, type McpToolDef } from "@/lib/mcp/registry";
import { getTaskTool } from "@/lib/mcp/tools/collections";
import { listTasksTool } from "@/lib/mcp/tools/read";
import { setTaskLinks } from "@/lib/mcp/tools/write";
import type { Project } from "@/lib/schemas";
import { getCurrentUserId } from "@/lib/store/memory";
import {
  account,
  letIn,
  projectOf,
  taskOf,
  type Account,
} from "./sharing-fixture";

let me: Account;
let game: Project;
let plan: string;
let build: string;
let ship: string;

async function run<S extends z.ZodType>(
  tool: McpToolDef<S>,
  input: z.input<S>,
  who = me,
) {
  const settings = (await getSettings(getCurrentUserId()))!;
  const res = await runTool(tool, {
    userId: who.id,
    clientId: "test-client",
    scopes: new Set([MCP_SCOPE.read, MCP_SCOPE.write]),
    settings: {
      ...settings,
      userId: who.id,
      mcp: { ...settings.mcp, enabled: true, allowDelete: false },
    },
    timeZone: "UTC",
  })(tool.inputSchema.parse(input));
  if ("isError" in res) throw new Error(res.content[0].text);
  return res.structuredContent!.result as Record<string, unknown>;
}

const put = async (title: string, projectId: string | null = game.id) =>
  (await insertTask({ ...taskOf(me, { title }), projectId })).id;
const link = (tasks: { id: string; after: string[] }[], who = me) =>
  run(setTaskLinks, { tasks }, who);
const afterOf = async (id: string) => (await getTask(me.id, id))!.after ?? [];
const ids = (rows: unknown) => (rows as { id: string }[]).map((r) => r.id);

beforeEach(async () => {
  me = await account("Joa");
  game = await projectOf(me, "Game");
  plan = await put("Plan");
  build = await put("Build");
  ship = await put("Ship");
});

it("links several at once, and says what each had so it can be put back", async () => {
  await link([{ id: build, after: [plan] }]);
  const res = await link([
    { id: build, after: [] },
    { id: ship, after: [build, plan, build] },
  ]);
  expect(res.saved).toEqual([
    { id: build, before: [plan], after: [] },
    { id: ship, before: [], after: [build, plan] },
  ]);
  expect(await afterOf(ship)).toEqual([build, plan]);
  await link([{ id: build, after: [plan] }]);
  expect(await afterOf(build)).toEqual([plan]);
});

it("shows them when a task is read", async () => {
  await link([{ id: ship, after: [build] }]);
  expect(await run(getTaskTool, { id: ship })).toMatchObject({
    after: [build],
  });
  const { tasks } = await run(listTasksTool, {
    projectId: game.id,
    detail: true,
  });
  expect(
    (tasks as { id: string; after: string[] }[]).find((t) => t.id === ship)!
      .after,
  ).toEqual([build]);
});

it("refuses a circle, also one made inside the same call", async () => {
  await link([{ id: build, after: [plan] }]);
  const far = await link([
    { id: ship, after: [build] },
    { id: plan, after: [ship] },
  ]);
  expect((far.saved as object[]).length).toBe(1);
  expect((far.left as object[]).length).toBe(1);
  const both = [await afterOf(ship), await afterOf(plan)];
  expect(both.filter((a) => a.length)).toHaveLength(1);
});

it("turns a link around in one call, whichever comes first in the list", async () => {
  await link([{ id: build, after: [plan] }]);
  const res = await link([
    { id: plan, after: [build] },
    { id: build, after: [] },
  ]);
  expect(res.left).toEqual([]);
  expect(await afterOf(plan)).toEqual([build]);
});

it("only joins two tasks of one project", async () => {
  const other = await put("Elsewhere", (await projectOf(me, "Other")).id);
  const loose = await put("Loose", null);
  const res = await link([
    { id: ship, after: [other] },
    { id: loose, after: [] },
    { id: plan, after: [plan] },
    { id: "f".repeat(24), after: [] },
  ]);
  expect(res.saved).toEqual([]);
  expect(ids(res.left)).toEqual([ship, loose, plan, "f".repeat(24)]);
});

it("leaves a shared task alone for somebody who can only look", async () => {
  const ana = await account("Ana");
  await letIn(me, game, ana, "viewer");
  const res = await link([{ id: ship, after: [build] }], ana);
  expect(res.saved).toEqual([]);
  expect(await afterOf(ship)).toEqual([]);
});
