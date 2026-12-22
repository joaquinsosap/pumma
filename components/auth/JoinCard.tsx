"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { ChoiceRow } from "@/components/ui/choice-row";
import { joinProjectAction } from "@/lib/actions/sharing";
import { formatDay, iso } from "@/lib/date";
import {
  hrefWithLife,
  lifeAreaForCreate,
  lifeViewCookie,
  viewShowing,
} from "@/lib/life-area";
import type { InviteView } from "@/lib/sharing/people-server";
import { paint } from "@/lib/themes";
import { tryAsk } from "@/lib/try-save";
import type { EntityLifeArea, LifeView } from "@/lib/types";

type Me = {
  /** As the others will see it. */
  name: string;
  email: string | null;
  /** Signed in to an account that can't open the app yet. */
  needsPlan: boolean;
};

const SIDES = [
  ["personal", "Personal"],
  ["work", "Work"],
  ["both", "Both"],
] as const;

const heading =
  "m-0 mb-2 font-mono text-[10px] font-semibold uppercase tracking-widest text-faint2";
const mainButton =
  "block w-full cursor-pointer rounded-lg border-none bg-ink px-4 py-2 text-center text-[13px] font-bold text-background no-underline disabled:cursor-not-allowed disabled:opacity-60";
const otherButton =
  "block w-full cursor-pointer rounded-lg border border-border bg-surface px-4 py-2 text-center text-[13px] font-semibold text-ink no-underline";

/** What the link opens, or why there is nothing to show. */
type Look = InviteView | "asking" | "dead" | "lost";

async function lookAt(token: string): Promise<Look> {
  if (!token) return "dead";
  try {
    const res = await fetch("/api/shared/invite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    });
    if (!res.ok) return "lost";
    return ((await res.json()) as { invite: InviteView | null }).invite ?? "dead";
  } catch {
    return "lost";
  }
}

/** The page behind an invite link: what it is, whose it is, and one button. */
export function JoinCard({
  me,
  lifeView = "both",
}: {
  me: Me | null;
  /** The side of life this person is looking at. */
  lifeView?: LifeView;
}) {
  const [token, setToken] = useState<string | null>(null);
  const [look, setLook] = useState<Look>("asking");
  const [side, setSide] = useState<EntityLifeArea>(lifeAreaForCreate(lifeView));
  const [refused, setRefused] = useState<string | null>(null);
  const [joined, setJoined] = useState<{
    projectId: string;
    tagName: string;
  } | null>(null);
  const [pending, startTransition] = useTransition();

  const read = useCallback(async () => {
    const asked = window.location.hash.slice(1);
    setToken(asked);
    setRefused(null);
    setLook("asking");
    const found = await lookAt(asked);
    // A second link opened in this tab meanwhile has its own answer coming.
    if (window.location.hash.slice(1) === asked) setLook(found);
  }, []);

  useEffect(() => {
    void read();
    const again = () => void read();
    window.addEventListener("hashchange", again);
    return () => window.removeEventListener("hashchange", again);
  }, [read]);

  const join = () =>
    startTransition(async () => {
      if (!token) return;
      const res = await tryAsk(() =>
        joinProjectAction({ token, lifeArea: side }),
      );
      if (!res) return;
      if (!res.ok) setRefused(res.error);
      else if (res.data) setJoined(res.data);
    });

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-6 py-10 text-ink">
      <main className="w-full max-w-sm">
        <div className="rounded-[14px] border-2 border-ink bg-surface p-5 shadow-[3px_3px_0_var(--shadow)]">
          <p className={heading}>Shared with you</p>
          {look === "asking" ? (
            <p className="m-0 text-[13px] text-faint">Reading the link…</p>
          ) : look === "dead" ? (
            <DeadLink signedIn={me !== null} />
          ) : look === "lost" ? (
            <>
              <p className="m-0 mb-4 text-[13px] leading-relaxed text-muted">
                PUMMA did not answer, so this link could not be read.
              </p>
              <button
                type="button"
                onClick={() => void read()}
                className={mainButton}
              >
                Try again
              </button>
            </>
          ) : joined ? (
            <>
              <Title invite={look} />
              <p className="m-0 mb-4 mt-1 text-[13px] leading-relaxed text-muted">
                You&apos;re in.{" "}
                {look.role === "editor" ? (
                  <>
                    Type <Hash name={joined.tagName} /> on a task and it goes
                    in this project. You can rename that tag, only you see its
                    name.
                  </>
                ) : (
                  <>It sits with your own projects.</>
                )}
              </p>
              {/* A full load, so the rail and the tags are the new ones, on a side of life that shows it. */}
              <a
                href={hrefWithLife(
                  `/projects?project=${joined.projectId}`,
                  viewShowing(side, lifeView),
                )}
                onClick={() => {
                  document.cookie = lifeViewCookie(viewShowing(side, lifeView));
                }}
                className={mainButton}
              >
                Open the project
              </a>
            </>
          ) : (
            <>
              <Title invite={look} />
              <p className="m-0 mb-4 mt-1 text-[13px] leading-relaxed text-muted">
                {look.owner} invites you to{" "}
                {look.role === "editor" ? "edit" : "view"} this project:{" "}
                {look.tasks === 1 ? "1 task" : `${look.tasks} tasks`}.
              </p>
              {!me ? (
                <SignInFirst token={token ?? ""} />
              ) : me.needsPlan ? (
                <>
                  <p className="m-0 mb-4 text-[13px] leading-relaxed text-muted">
                    Joining needs a PUMMA plan. This link keeps working until{" "}
                    {formatDay(iso(new Date(look.expiresAt)))}, so open it again
                    once you have one.
                  </p>
                  <a href="/billing" className={mainButton}>
                    See the plans
                  </a>
                </>
              ) : (
                <>
                  <p className={heading}>Show it in</p>
                  <ChoiceRow
                    label="Show it in"
                    value={side}
                    options={SIDES}
                    onChange={setSide}
                    disabled={pending}
                  />
                  {refused && (
                    <p className="m-0 mt-3 rounded-lg border border-tasks/30 bg-tasks/[0.07] px-3 py-2 text-[12.5px] text-tasks">
                      {refused}
                    </p>
                  )}
                  <button
                    type="button"
                    disabled={pending}
                    onClick={join}
                    className={`${mainButton} mt-4`}
                  >
                    {pending ? "Joining…" : "Join project"}
                  </button>
                </>
              )}
              <p className="m-0 mt-4 text-[11.5px] leading-relaxed text-faint">
                {look.owner} will see your name and email
                {me &&
                  ` (${[me.name, me.email].filter(Boolean).join(", ")})`}
                . Anyone else in the project sees only your name.{" "}
                {look.role === "editor"
                  ? `Tasks you add here stay in this project, in ${look.owner}'s account. `
                  : ""}
                The rest of your PUMMA stays yours alone.
              </p>
            </>
          )}
        </div>
      </main>
    </div>
  );
}

function Title({ invite }: { invite: InviteView }) {
  return (
    <h1 className="m-0 flex items-center gap-2 text-lg font-extrabold leading-snug tracking-tight">
      <span
        aria-hidden
        className="h-2.5 w-2.5 shrink-0 rounded-[3px]"
        style={{ background: paint(invite.color) }}
      />
      <span className="min-w-0 break-words">{invite.title}</span>
    </h1>
  );
}

function Hash({ name }: { name: string }) {
  return (
    <span className="whitespace-nowrap font-mono text-[12px] font-semibold text-ink">
      #{name}
    </span>
  );
}

function DeadLink({ signedIn }: { signedIn: boolean }) {
  return (
    <>
      <p className="m-0 mb-4 text-[13px] leading-relaxed text-muted">
        This link does not work any more. Each one works once and for a week.
        Ask whoever sent it for a new one.
      </p>
      <Link href="/" className={otherButton}>
        {signedIn ? "Go to your PUMMA" : "Go to PUMMA"}
      </Link>
    </>
  );
}

/** The invite rides along as the "#" part, so signing in or making an account comes back here with it. */
function SignInFirst({ token }: { token: string }) {
  return (
    <div className="flex flex-col gap-2">
      <Link href={`/register?next=/join#${token}`} className={mainButton}>
        Make an account and join
      </Link>
      <Link href={`/login?next=/join#${token}`} className={otherButton}>
        I have an account
      </Link>
    </div>
  );
}
