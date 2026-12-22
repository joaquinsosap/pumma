// Where a new task of the review goes, by the rules a capture is filed by.
// Pure. It only ever uses tags that exist: a helper can't make one.
import type { Project, Tag } from "@/lib/schemas";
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
import type { EntityLifeArea, LifeView } from "@/lib/types";

type Filing = { projectId: string | null; tagIds: string[] };
type Lists = { projects: Project[]; tags: Tag[] };

const sideOf = (project: Project): EntityLifeArea =>
  lifeSideOfProject(project.title) ?? project.lifeArea;

/** What is asked for, without what is gone since: a deleted project or tag drops out, and a project's tag names its project. */
export function knownFiling(asked: Filing, { projects, tags }: Lists): Filing {
  const tagIds = [...new Set(asked.tagIds)].filter((id) =>
    tags.some((t) => t.id === id),
  );
  const named = asked.projectId ?? projectIdFromTags(tagIds, tags);
  const projectId = projects.some((p) => p.id === named) ? named : null;
  return { projectId, tagIds: withSingleProjectTag(tagIds, projectId, tags) };
}

/** The new task's project, tags and side of life. Without a project the view it is made in decides the side. */
export function fileNewTask(
  asked: Filing,
  lists: Lists,
  view: LifeView,
): Filing & { lifeArea: EntityLifeArea } {
  const { tags } = lists;
  const { projectId, tagIds: known } = knownFiling(asked, lists);
  const project = lists.projects.find((p) => p.id === projectId) ?? null;
  const tagIds = project
    ? withProjectLifeTags(
        withProjectTags(known, project, tags),
        sideOf(project),
        tags,
      )
    : withLifeTags(known, view, tags);
  return { projectId, tagIds, lifeArea: deriveLifeAreaFromTags(tagIds, tags) };
}

/** The side of life work belongs to before it is a task. "both" while nothing says, so it is missing from no view. */
export function sideOfWork(asked: Filing, lists: Lists): EntityLifeArea {
  const { projectId, tagIds } = knownFiling(asked, lists);
  const project = lists.projects.find((p) => p.id === projectId);
  if (project) return sideOf(project);
  return hasLifeTag(tagIds, lists.tags)
    ? deriveLifeAreaFromTags(tagIds, lists.tags)
    : "both";
}
