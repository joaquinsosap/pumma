// "Every task needs a project", for the person who switched it on in Settings: when a task may be left without one, and what is said.
import type { Project } from "@/lib/schemas";
import {
  lifeProjectFromTyped,
  projectIdFromTags,
  type ProjectTagLike,
} from "@/lib/project-tags";
import { addRefusal } from "@/lib/sharing/rules";

export const NEEDS_PROJECT =
  "Every task needs a project. Pick one first, or switch that off in Settings.";

/** The projects a new task can go in. Somebody else's that is only to look at takes none. */
export function takingTasks<P extends Pick<Project, "title" | "sharing">>(
  projects: P[],
): P[] {
  return projects.filter((p) => addRefusal(p) === null);
}

/** With no project to pick, there is nothing to ask for and the task goes in as ever. */
export function needsProject(
  isOn: boolean | undefined,
  projects: Pick<Project, "title" | "sharing">[],
): boolean {
  return Boolean(isOn) && takingTasks(projects).length > 0;
}

/** The project a line being written goes to: its own tags first, then the page's, then a typed "#personal" or "#work". Null when nothing says. */
export function projectNamed(
  line: { page?: string | null; picked: string[]; typed: string[] },
  tags: ProjectTagLike[],
  projects: { id: string; title: string }[],
): string | null {
  return (
    projectIdFromTags([...line.picked, ...line.typed], tags) ??
    line.page ??
    lifeProjectFromTyped(line.typed, tags, projects)?.id ??
    null
  );
}

/** The same for a connected app: it names the projects, so the app can choose or ask. */
export function needsProjectSaid(
  projects: Pick<Project, "id" | "title" | "sharing">[],
): string {
  const open = takingTasks(projects);
  const named = open
    .slice(0, 30)
    .map((p) => `${p.title} (${p.id})`)
    .join(", ");
  const rest = open.length - 30;
  return (
    "The user set PUMMA so that every task needs a project, and this one names none. " +
    "Nothing was created. Send it again with a projectId, or ask the user which one. " +
    `Projects: ${named}${rest > 0 ? `, and ${rest} more in list_projects` : ""}.`
  );
}
