// What an assistant's draft does to other people: who will see what it puts in
// a shared project, who loses one it deletes, and what it can't put there.
//
// The rest of a draft is about this person's own things. These rows reach
// somebody else, so the screen says it on the row, before anything is applied.
// Pure: the preview reads what is here and hands it over.
import type { ChangeOp, CreateOp } from "@/lib/ai/changeset-schema";
import { projectIdFromTags } from "@/lib/project-tags";
import type { Project, Tag, Task } from "@/lib/schemas";
import {
  addRefusal,
  lostBy,
  othersIn,
  ownTagIds,
  readIn,
} from "@/lib/sharing/rules";

/** Something to say about one row of the draft, by its place in it. */
export type DraftLine = { index: number; message: string };

type Here = {
  projects: Project[];
  tags: Tag[];
  tasks: Pick<Task, "id" | "projectId">[];
  /** Why a task can't be without a project, for the person who set it so. */
  loose?: string | null;
};

const isOwn = (p: Project) => (p.sharing?.role ?? "owner") === "owner";

const idsOf = (tagNames: string[] | null | undefined, tags: Tag[]) =>
  (tagNames ?? []).flatMap(
    (name) =>
      tags.find((t) => t.name.toLowerCase() === name.toLowerCase())?.id ?? [],
  );

/** The projects where the others will read a new note with these tags. */
export const noteReadIn = (
  tagNames: string[] | null | undefined,
  { projects, tags }: Pick<Here, "projects" | "tags">,
) => readIn(ownTagIds(idsOf(tagNames, tags), tags), tags, projects);

export function sharedInDraft(
  ops: ChangeOp[],
  { projects, tags, tasks, loose }: Here,
): { problems: DraftLine[]; notices: DraftLine[] } {
  const problems: DraftLine[] = [];
  const notices: DraftLine[] = [];
  const made = new Set(ops.flatMap((o) => (o.op === "create" ? o.refId : [])));
  const own = (id: string | null | undefined) =>
    projects.find((p) => p.id === id && isOwn(p));

  /** Where a new task goes, chosen as applying it does: the project it names when that is one's own, else the one its tags name. */
  const homeOf = (op: CreateOp): Project | undefined => {
    const { projectId, tagNames } = op.fields;
    // Made in this same draft, so nobody else is in it yet.
    if (projectId && made.has(projectId)) return undefined;
    const tagged = projectIdFromTags(idsOf(tagNames, tags), tags);
    return own(projectId) ?? projects.find((p) => p.id === tagged);
  };

  /** The shared projects this row puts something into. */
  const goesInto = (op: ChangeOp): Project[] => {
    if (op.op === "delete") return [];
    if (op.op === "create") {
      if (op.entity === "note") {
        return noteReadIn(op.fields.tagNames, { projects, tags });
      }
      const home = op.entity === "task" ? homeOf(op) : undefined;
      return home ? [home] : [];
    }
    const target = op.entity === "task" ? own(op.fields.projectId) : undefined;
    const from = tasks.find((t) => t.id === op.id)?.projectId;
    return target && target.id !== from ? [target] : [];
  };

  ops.forEach((op, index) => {
    if (op.op === "delete") {
      const lost = op.entity === "project" && lostBy(own(op.id) ?? null);
      if (lost) notices.push({ index, message: lost });
      return;
    }
    if (
      loose &&
      op.op === "create" &&
      op.entity === "task" &&
      !homeOf(op) &&
      !made.has(op.fields.projectId ?? "")
    ) {
      problems.push({ index, message: loose });
      return;
    }
    for (const project of goesInto(op)) {
      const refused = addRefusal(project);
      const others = othersIn(project);
      if (refused) problems.push({ index, message: refused });
      else if (others) {
        notices.push({
          index,
          message: `Goes in ${project.title}, where ${others} will see it.`,
        });
      }
    }
  });
  return { problems, notices };
}
