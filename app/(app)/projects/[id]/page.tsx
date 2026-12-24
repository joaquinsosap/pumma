import Link from "next/link";
import { ProjectMap } from "@/components/projects/map/ProjectMap";
import { loadAppData } from "@/lib/data";

export default async function ProjectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  // Both sides of life: a link opens its project whichever one is showing.
  const data = await loadAppData({ lifeView: "both" });
  const project = data.projects.find((p) => p.id === id);
  if (!project) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center text-sm text-muted">
        <p className="m-0">
          This project is not here. It was deleted, or it is not shared with you
          any more.
        </p>
        <Link href="/projects" className="font-semibold text-ink underline">
          See your projects
        </Link>
      </div>
    );
  }
  return (
    <ProjectMap
      key={project.id}
      project={project}
      projects={data.projects}
      tasks={data.allTasks}
      tags={data.tags}
      today={data.today}
    />
  );
}
