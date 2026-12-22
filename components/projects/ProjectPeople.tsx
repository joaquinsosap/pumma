"use client";

import { useState, useTransition } from "react";
import { X } from "@/components/icons";
import { ShareProjectDialog } from "@/components/projects/ShareProjectDialog";
import { useTimezone } from "@/components/shell/TimeZoneProvider";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Switch } from "@/components/ui/switch";
import {
  cancelInviteAction,
  removePersonAction,
  setPersonRoleAction,
  shareNotesAction,
} from "@/lib/actions/sharing";
import { formatDay, iso } from "@/lib/date";
import type { Project, ProjectSharing, Tag } from "@/lib/schemas";
import { trySave } from "@/lib/try-save";
import { useSyncedDraft } from "@/lib/use-synced-draft";

export const sectionHeading =
  "mb-2 font-mono text-[10px] font-semibold uppercase tracking-widest text-faint2";
export const smallButton =
  "shrink-0 rounded-[7px] border border-border bg-surface px-2 py-1 text-[11.5px] font-semibold text-ink disabled:opacity-50";
const plainButton =
  "flex w-full items-center justify-center rounded-lg border border-border bg-surface px-3 py-2 text-[12.5px] font-semibold text-ink disabled:opacity-50";

type Person = ProjectSharing["people"][number];

function initials(name: string): string {
  const words = name.split(" ").filter(Boolean);
  const letters =
    words.length > 1
      ? [[...words[0]][0], [...words[words.length - 1]][0]]
      : [...(words[0] ?? "?")].slice(0, 2);
  return letters.join("").toUpperCase();
}

/** Somebody's letters in a circle. */
export function PersonFace({ name, face }: { name: string; face?: string }) {
  return (
    <span
      aria-hidden
      className="grid size-[26px] shrink-0 place-items-center rounded-full border border-border bg-surface2 font-mono text-[10px] font-bold text-muted"
    >
      {face ?? initials(name)}
    </span>
  );
}

/** One line of the list: who, what about them, and what can be done. */
export function PersonRow({
  name,
  you = false,
  about,
  face,
  children,
}: {
  name: string;
  /** The reader: their own letters, and "You" for a name. */
  you?: boolean;
  about: string;
  face?: string;
  children?: React.ReactNode;
}) {
  return (
    <li className="flex items-center gap-2.5 border-b border-border2 py-2 last:border-b-0">
      <PersonFace name={name} face={face} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[12.5px] font-semibold leading-tight text-ink">
          {you ? "You" : name}
        </span>
        <span className="block truncate font-mono text-[10px] text-faint">
          {about}
        </span>
      </span>
      {children}
    </li>
  );
}

/** Who else is in one of your own projects, and the door for letting somebody in. */
export function ProjectPeople({
  project,
  tags,
  taskCount,
  noteCount,
}: {
  project: Project;
  tags: Tag[];
  taskCount: number;
  /** Your notes under the project's own tag. */
  noteCount: number;
}) {
  const [asking, setAsking] = useState(false);
  const { sharing } = project;
  const people = sharing?.people.filter((p) => !p.you) ?? [];
  const links = sharing?.invites ?? [];
  const ownTag = tags.find(
    (t) => t.projectId === project.id && t.isProjectPrimary,
  );

  return (
    <section className="mb-5">
      <h4 className={sectionHeading}>People</h4>
      {people.length || links.length ? (
        <ul className="m-0 mb-2.5 list-none p-0">
          {people.map((p) => (
            <Guest key={p.id} person={p} project={project} />
          ))}
          {links.map((link) => (
            <OpenLink key={link.id} link={link} />
          ))}
        </ul>
      ) : (
        <p className="m-0 mb-2.5 text-[11.5px] leading-relaxed text-faint">
          {project.ticketUrl
            ? "This project comes from Jira, so it can't be shared."
            : "Only you can see this project."}
        </p>
      )}
      {!project.ticketUrl && (
        <button
          type="button"
          onClick={() => setAsking(true)}
          className={plainButton}
        >
          {people.length || links.length ? "Invite someone else" : "Share project"}
        </button>
      )}
      {people.length > 0 && ownTag && (
        <ShareNotes
          projectId={project.id}
          on={sharing?.notesShared ?? false}
          tagName={ownTag.name}
          count={noteCount}
        />
      )}
      <ShareProjectDialog
        project={project}
        taskCount={taskCount}
        sharedNotes={
          sharing?.notesShared && ownTag
            ? { count: noteCount, tagName: ownTag.name }
            : null
        }
        open={asking}
        onOpenChange={setAsking}
      />
    </section>
  );
}

function Guest({ person, project }: { person: Person; project: Project }) {
  const confirm = useConfirm();
  const [pending, startTransition] = useTransition();
  const stored = person.role === "viewer" ? "viewer" : "editor";
  const [role, setRole] = useSyncedDraft<"viewer" | "editor">(
    stored,
    person.id,
  );

  const takeOut = async () => {
    const ok = await confirm({
      title: `Take ${person.name} out of ${project.title}?`,
      description:
        "The project leaves their PUMMA right away. The tasks they added stay here, as yours.",
      confirmLabel: "Take out",
      destructive: true,
    });
    if (!ok) return;
    startTransition(async () => {
      await trySave(() => removePersonAction(person.id));
    });
  };

  return (
    <PersonRow name={person.name} about={person.email ?? ""}>
      <select
        aria-label={`What ${person.name} can do`}
        value={role}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.value === "viewer" ? "viewer" : "editor";
          setRole(next);
          startTransition(async () => {
            await trySave(
              () => setPersonRoleAction({ memberId: person.id, role: next }),
              () => setRole(stored),
            );
          });
        }}
        className="shrink-0 rounded-[7px] border border-border bg-surface px-1.5 py-1 text-[11.5px] text-ink outline-none"
      >
        <option value="editor">Can edit</option>
        <option value="viewer">Can view</option>
      </select>
      <button
        type="button"
        aria-label={`Take ${person.name} out`}
        disabled={pending}
        onClick={() => void takeOut()}
        className="flex size-6 shrink-0 items-center justify-center rounded-md text-faint transition-colors hover:text-tasks disabled:opacity-50"
      >
        <X className="size-3.5" />
      </button>
    </PersonRow>
  );
}

function OpenLink({ link }: { link: ProjectSharing["invites"][number] }) {
  const [pending, startTransition] = useTransition();
  // In the account's own time zone, so the server and the browser write the same day.
  const timezone = useTimezone();
  const ends = formatDay(iso(new Date(link.expiresAt), timezone));
  return (
    <PersonRow
      face="?"
      name="Link not used yet"
      about={`can ${link.role === "editor" ? "edit" : "view"}, until ${ends}`}
    >
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            await trySave(() => cancelInviteAction(link.id));
          })
        }
        className={smallButton}
      >
        Cancel
      </button>
    </PersonRow>
  );
}

/** Each person's own switch: their notes under the project's tag, for the others to read. */
export function ShareNotes({
  projectId,
  on: stored,
  tagName,
  count,
}: {
  projectId: string;
  on: boolean;
  tagName: string;
  count: number;
}) {
  const [on, setOn] = useSyncedDraft(stored, projectId);
  const [pending, startTransition] = useTransition();
  return (
    <label className="mt-3 flex cursor-pointer items-start gap-2.5">
      <Switch
        checked={on}
        disabled={pending}
        onCheckedChange={(next) => {
          setOn(next);
          startTransition(async () => {
            await trySave(
              () => shareNotesAction({ projectId, on: next }),
              () => setOn(stored),
            );
          });
        }}
      />
      <span className="min-w-0 text-[11.5px] leading-relaxed text-faint">
        <span className="block break-words font-semibold text-ink">
          Share my notes tagged #{tagName}
        </span>
        {count === 0
          ? "None yet. "
          : `${count} note${count === 1 ? "" : "s"}. `}
        Everyone in the project can read them, only you can change them.
      </span>
    </label>
  );
}
