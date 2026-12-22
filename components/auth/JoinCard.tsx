"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import {
  cardHeading,
  cardRefusal,
  cardText,
  LinkCard,
  mainButton,
  NotRead,
  otherButton,
  useLink,
} from "@/components/auth/link-card";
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
import { cn } from "@/lib/utils";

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

/** The page behind an invite link: what it is, whose it is, and one button. */
export function JoinCard({
  me,
  lifeView = "both",
}: {
  me: Me | null;
  /** The side of life this person is looking at. */
  lifeView?: LifeView;
}) {
  const { token, look, read } = useLink<InviteView>(
    "/api/shared/invite",
    "invite",
  );
  const [side, setSide] = useState<EntityLifeArea>(lifeAreaForCreate(lifeView));
  const [refused, setRefused] = useState<string | null>(null);
  const [joined, setJoined] = useState<{
    projectId: string;
    tagName: string;
  } | null>(null);
  const [pending, startTransition] = useTransition();

  // Another link opened in this tab is another project: what was said about the last one goes.
  useEffect(() => {
    setRefused(null);
    setJoined(null);
  }, [token]);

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
    <LinkCard label="Shared with you">
      {look === "asking" || look === "lost" ? (
        <NotRead look={look} onAgain={() => void read()} />
      ) : look === "dead" ? (
        <DeadLink signedIn={me !== null} />
      ) : joined ? (
        <>
          <Title invite={look} />
          <p className={cn(cardText, "mt-1")}>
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
          <p className={cn(cardText, "mt-1")}>
            {look.owner} invites you to{" "}
            {look.role === "editor" ? "edit" : "view"} this project:{" "}
            {look.tasks === 1 ? "1 task" : `${look.tasks} tasks`}.
          </p>
          {!me ? (
            <SignInFirst token={token ?? ""} />
          ) : me.needsPlan ? (
            <>
              <p className={cardText}>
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
              <p className={cardHeading}>Show it in</p>
              <ChoiceRow
                label="Show it in"
                value={side}
                options={SIDES}
                onChange={setSide}
                disabled={pending}
              />
              {refused && (
                <p className={cn(cardRefusal, "mt-3")}>{refused}</p>
              )}
              <button
                type="button"
                disabled={pending}
                onClick={join}
                className={cn(mainButton, "mt-4")}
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
    </LinkCard>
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
      <p className={cardText}>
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
