"use client";

import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { ChoiceRow } from "@/components/ui/choice-row";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { makeInviteAction } from "@/lib/actions/sharing";
import { formatDay, iso } from "@/lib/date";
import type { Project } from "@/lib/schemas";
import { trySave } from "@/lib/try-save";

const heading =
  "m-0 mb-2 font-mono text-[10px] font-semibold uppercase tracking-widest text-faint2";
const mainButton =
  "w-full rounded-lg border border-ink bg-ink px-3.5 py-2 text-[12.5px] font-bold text-background transition-colors hover:bg-ink/90 disabled:opacity-60";

const ROLES = [
  ["editor", "Edit"],
  ["viewer", "View only"],
] as const;

const WHAT = {
  editor: "Add, change and tick tasks. Delete only the ones they added.",
  viewer: "Look at everything in it. Change nothing.",
};

/** What somebody will get, what they may do, and one link to send them. */
export function ShareProjectDialog({
  project,
  taskCount,
  sharedNotes,
  open,
  onOpenChange,
}: {
  project: Project;
  taskCount: number;
  /** The notes the project already shares, which a new person reads too. */
  sharedNotes: { count: number; tagName: string } | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [role, setRole] = useState<"editor" | "viewer">("editor");
  const [link, setLink] = useState<{ url: string; expiresAt: string } | null>(
    null,
  );
  const [copied, setCopied] = useState(false);
  const [pending, startTransition] = useTransition();

  // A link is for one person, so the next time it opens it starts over.
  useEffect(() => {
    if (!open) return;
    setLink(null);
    setCopied(false);
    setRole("editor");
  }, [open]);

  const make = () =>
    startTransition(async () => {
      const res = await trySave(() =>
        makeInviteAction({ projectId: project.id, role }),
      );
      if (!res?.ok || !res.data) return;
      setLink({
        url: `${window.location.origin}/join#${res.data.token}`,
        expiresAt: res.data.expiresAt,
      });
    });

  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied(true);
    } catch {
      toast("Your browser did not let PUMMA copy. Select the link and copy it.");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-[400px] gap-0 rounded-[13px] p-0"
        style={{ boxShadow: "2px 2px 0 var(--shadow)" }}
      >
        <div className="border-b border-border2 bg-surface2/60 px-5 py-4">
          <DialogHeader className="gap-1 text-left">
            <DialogTitle className="pr-8 text-base font-extrabold tracking-tight">
              Share {project.title}
            </DialogTitle>
            <p className="m-0 text-[13px] leading-relaxed text-muted">
              They get this project in their own PUMMA. There is one copy and
              it stays yours.
            </p>
          </DialogHeader>
        </div>
        {link ? (
          <div className="px-5 py-4">
            <input
              readOnly
              autoFocus
              aria-label="Invite link"
              value={link.url}
              onFocus={(e) => e.currentTarget.select()}
              className="w-full rounded-lg border border-border bg-surface2 px-2.5 py-2 font-mono text-[11px] text-ink outline-none focus:border-faint"
            />
            <p className="m-0 mb-3 mt-2 text-[11.5px] leading-relaxed text-faint">
              Works once, for one person, until{" "}
              {formatDay(iso(new Date(link.expiresAt)))}. Send it to them
              yourself. It is not shown again, so copy it now.
            </p>
            <button type="button" onClick={() => void copy()} className={mainButton}>
              {copied ? "Copied" : "Copy link"}
            </button>
          </div>
        ) : (
          <div className="px-5 py-4">
            <p className={heading}>They will see</p>
            <ul className="m-0 list-disc pl-4 text-[12px] leading-relaxed text-muted">
              <li>The title, color and description</li>
              <li>
                {taskCount === 0
                  ? "Every task, with its description and subtasks"
                  : `${taskCount} task${taskCount === 1 ? "" : "s"}, with descriptions and subtasks`}
              </li>
              {sharedNotes && (
                <li className="break-words">
                  {sharedNotes.count === 1
                    ? "1 note"
                    : `${sharedNotes.count} notes`}{" "}
                  tagged #{sharedNotes.tagName}, which you share here
                </li>
              )}
              <li>The names of everyone in it</li>
            </ul>
            <p className="m-0 mb-4 mt-1.5 text-[11.5px] leading-relaxed text-faint">
              Not your other projects, labels, goals, Jira links or tracked
              time.
            </p>
            <p className={heading}>They can</p>
            <ChoiceRow
              label="They can"
              value={role}
              options={ROLES}
              onChange={setRole}
              disabled={pending}
            />
            <p className="m-0 mb-4 mt-1.5 text-[11.5px] leading-relaxed text-faint">
              {WHAT[role]}
            </p>
            <button
              type="button"
              disabled={pending}
              onClick={make}
              className={mainButton}
            >
              {pending ? "Making it…" : "Make a link"}
            </button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
