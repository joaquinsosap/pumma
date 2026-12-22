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
import { openAccountAction } from "@/lib/actions/welcome";
import { PASSWORD_MAX, PASSWORD_MIN } from "@/lib/auth/password";
import type { AccountLinkView } from "@/lib/given/rules";
import { tryAsk } from "@/lib/try-save";
import { cn } from "@/lib/utils";

const PICKED = "I picked a password, sign in";
const field = "w-full rounded-lg border px-3 py-2 text-sm outline-none";

/** The page behind the link into an account somebody was given: whose it is, and a password to pick. */
export function WelcomeCard({ signedInAs }: { signedInAs: string | null }) {
  const { token, look, read } = useLink<AccountLinkView>(
    "/api/account/link",
    "account",
  );
  const [password, setPassword] = useState("");
  const [refused, setRefused] = useState<string | null>(null);
  const [opened, setOpened] = useState(false);
  const [pending, startTransition] = useTransition();
  useEffect(() => setRefused(null), [token]);

  const open = (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || pending || opened) return;
    setRefused(null);
    startTransition(async () => {
      const res = await tryAsk(() => openAccountAction({ token, password }));
      if (!res) return;
      if (!res.ok) {
        setRefused(res.error);
        return;
      }
      setOpened(true);
      // A full load, so everything is read as whoever just came in.
      window.location.assign("/");
    });
  };

  if (look === "asking" || look === "lost") {
    return (
      <LinkCard label="Your account">
        <NotRead look={look} onAgain={() => void read()} />
      </LinkCard>
    );
  }

  if (look === "dead") {
    return (
      <LinkCard label="Your account">
        <p className={cardText}>
          This link does not work any more. Each one works once and for a
          week. Ask whoever sent it for a new one.
        </p>
        <Link href={signedInAs ? "/" : "/login"} className={otherButton}>
          {signedInAs ? "Go to your PUMMA" : PICKED}
        </Link>
      </LinkCard>
    );
  }

  const somebodyElse = signedInAs !== null && signedInAs !== look.email;

  return (
    <LinkCard label="Your account">
      <h1 className="m-0 break-words text-lg font-extrabold leading-snug tracking-tight">
        {look.opened
          ? "Pick a new password"
          : `${look.owner} made you a PUMMA account`}
      </h1>
      <p className={cn(cardText, "mt-1")}>
        {look.opened
          ? `${look.owner} sent you this link. Your new password signs you in here, and out everywhere else.`
          : "There is nothing to pay. Pick a password and you are in."}
      </p>
      <form onSubmit={open}>
        <label className="mb-3 block">
          <span className={cn(cardHeading, "mb-1 block")}>Email</span>
          {/* A real field, so a password manager keeps the two together. */}
          <input
            type="email"
            name="email"
            readOnly
            tabIndex={-1}
            value={look.email}
            autoComplete="username"
            className={cn(field, "border-transparent bg-chip text-muted")}
          />
        </label>
        <label className="mb-4 block">
          <span className={cn(cardHeading, "mb-1 block")}>Password</span>
          <input
            type="password"
            name="password"
            required
            minLength={PASSWORD_MIN}
            maxLength={PASSWORD_MAX}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            className={cn(field, "border-border focus:border-faint")}
          />
          <span className="mt-1 block font-mono text-[10px] text-faint">
            At least {PASSWORD_MIN} characters
          </span>
        </label>
        {somebodyElse && (
          <p className="m-0 mb-3 text-[12.5px] leading-relaxed text-muted">
            You are signed in here as{" "}
            <span className="break-all font-semibold text-ink">
              {signedInAs}
            </span>
            . Opening this account signs that one out in this browser.
          </p>
        )}
        {refused && <p className={cn(cardRefusal, "mb-3")}>{refused}</p>}
        <button
          type="submit"
          disabled={pending || opened}
          className={mainButton}
        >
          {pending || opened ? "Opening…" : "Open PUMMA"}
        </button>
        {/* The answer can get lost after the password was set, and then it works already. */}
        {refused && (
          <Link href="/login" className={cn(otherButton, "mt-2")}>
            {PICKED}
          </Link>
        )}
      </form>
    </LinkCard>
  );
}
