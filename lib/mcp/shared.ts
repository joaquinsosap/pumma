// Projects with other people in them, and things shared from a phone, as an
// assistant meets them.
//
// Two rules. Other people's words arrive fenced, and nothing they wrote sits
// outside the fence, their names and their project's title included: a refusal
// or a "Deleted ..." reads as this server talking. And no tool shows the others
// something they could not see: the user moves an existing task into a shared
// project in the app, so words planted in one can't talk an assistant into
// handing over the rest of the workspace.
import type { Project, Task } from "@/lib/schemas";
import { fenceShared } from "@/lib/mcp/untrusted";
import { taskRefusal, type TaskWant } from "@/lib/sharing/rules";

/** Somebody else wrote words in it: any task of a project the user joined, in their own projects the ones another person added or edited, and what an app sent along with something shared from a phone. */
export function hasOthersWords(
  task: Pick<Task, "guestText" | "shared">,
): boolean {
  return Boolean(task.guestText || task.shared?.owner);
}

/** Marks on a row for clients that read the data and never the text. Nothing for the user's own. */
export function originOf(
  task: Pick<Task, "guestText" | "shared" | "sourceAt">,
) {
  if (!hasOthersWords(task)) return {};
  return {
    origin:
      task.sourceAt && !task.shared
        ? ("shared_link" as const)
        : ("shared_project" as const),
    untrusted: true,
    editable: task.shared?.edit ?? true,
  };
}

/** The lines that hold other people's words, under one heading and one fence. Nothing for none. */
export function othersSection(heading: string, lines: string[]): string[] {
  if (!lines.length) return [];
  return ["", `${heading}:`, ...fenceShared(lines.join("\n")).split("\n")];
}

/** How a reply names a task: by its title only when the words are the user's own. */
export function taskLabel(
  task: Pick<Task, "id" | "title" | "guestText" | "shared">,
): string {
  return hasOthersWords(task) ? task.id : `"${task.title}"`;
}

/** People in a project besides the user. */
export function othersCount(project: Project | null): number {
  return (project?.sharing?.people ?? []).filter((p) => !p.you).length;
}

/** "2 other people" */
export const otherPeople = (n: number) =>
  `${n} other ${n === 1 ? "person" : "people"}`;

/** The app's refusal, with nobody's name in it. */
export function taskRefused(
  task: Pick<Task, "shared">,
  want: TaskWant,
): string | null {
  const { shared } = task;
  return taskRefusal(
    shared ? { shared: { ...shared, owner: null } } : task,
    want,
  );
}

export const NOT_THEIR_NOTE =
  "Somebody else wrote that note and shared it, so only they can change or delete it.";
export const NOT_THEIR_PROJECT =
  "That project belongs to somebody else who shared it, so only they can change or delete it. Leaving it, or picking the side it shows up on, is done in PUMMA.";

/** Why an existing task can't go to that project from here. Null when it can. */
export function moveRefused(
  task: Pick<Task, "projectId" | "shared">,
  target: Project | null,
): string | null {
  if (!target || target.id === task.projectId) return null;
  const others = othersCount(target);
  if (others) {
    return `That project is shared, so moving a task there shows it to ${otherPeople(others)}. The user does that in PUMMA.`;
  }
  return taskRefused(task, "moveOut");
}
