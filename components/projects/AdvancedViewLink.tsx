"use client";

import { GraphGlyph } from "@/components/icons/glyphs";
import { SpaceLink } from "@/components/shell/NavigationPending";
import { hrefWithLife, type LifeView } from "@/lib/life-area";
import { cn } from "@/lib/utils";

const LOOKS = {
  /** Beside New task, in a wide board's title. */
  words: "h-7 gap-1.5 px-2.5 text-[12px] font-semibold text-ink",
  /** After the name on a project's card. */
  card: "-my-1 size-6 text-muted hover:text-ink",
  /** In the top bar of a phone, with a finger's room. */
  phone: "size-9 text-muted active:scale-95",
};

/** The one way to a project's own page: everything in it as a map, a timeline or groups. */
export function AdvancedViewLink({
  project,
  lifeView,
  look,
  onClick,
}: {
  project: { id: string; title: string };
  lifeView: LifeView;
  look: keyof typeof LOOKS;
  onClick?: React.MouseEventHandler<HTMLAnchorElement>;
}) {
  const words = look === "words";
  return (
    <SpaceLink
      href={hrefWithLife(`/projects/${project.id}`, lifeView)}
      aria-label={words ? undefined : `Advanced view of ${project.title}`}
      title="Advanced view: all of this project on one page"
      draggable={false}
      onClick={onClick}
      className={cn(
        "as-button inline-flex shrink-0 items-center justify-center border border-border bg-surface",
        LOOKS[look],
      )}
    >
      {words && "Advanced view"}
      <GraphGlyph className={look === "phone" ? "size-4" : "size-3.5"} />
    </SpaceLink>
  );
}
