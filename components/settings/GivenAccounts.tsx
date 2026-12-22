"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { PersonFace, smallButton } from "@/components/projects/ProjectPeople";
import { useTimezone } from "@/components/shell/TimeZoneProvider";
import { useConfirm } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { LinkToCopy } from "@/components/ui/link-to-copy";
import {
  endAccessAction,
  giveAccountAction,
  giveBackAction,
  newAccountLinkAction,
  removeUnopenedAction,
  switchOnAction,
} from "@/lib/actions/given";
import { dueDatePart, formatDay, iso, shortDate } from "@/lib/date";
import type { GivenAccount } from "@/lib/given/rules";
import { trySave } from "@/lib/try-save";
import type { ActionResult } from "@/lib/types";
import { cn } from "@/lib/utils";

/** A link that was just made, for the one time it is shown. */
type Made = {
  name: string;
  /** The account is in use, so the link sets a new password. */
  opened: boolean;
  /** There may be an older link out there, which this one ended. */
  again: boolean;
  url: string;
  expiresAt: string;
};

const linkTo = (token: string) => `${window.location.origin}/welcome#${token}`;

/** The accounts this owner gave: make one, and what can be done to each. Only an owner's Settings has it. */
export function GivenAccounts({ accounts }: { accounts: GivenAccount[] }) {
  const confirm = useConfirm();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [made, setMade] = useState<Made | null>(null);
  const [pending, startTransition] = useTransition();

  const make = (e: React.FormEvent) => {
    e.preventDefault();
    if (pending) return;
    const who = { name: name.trim(), email: email.trim() };
    startTransition(async () => {
      const res = await trySave(() => giveAccountAction(who));
      if (!res?.ok || !res.data) return;
      const { link } = res.data;
      if (link) {
        setMade({
          name: who.name,
          opened: false,
          again: false,
          url: linkTo(link.token),
          expiresAt: link.expiresAt,
        });
      } else if (!(await giveToExisting(who.email))) {
        return;
      }
      setName("");
      setEmail("");
    });
  };

  /** Their address has an account already, so there is nothing to make and no link to send. */
  const giveToExisting = async (address: string) => {
    const ok = await confirm({
      title: "They have an account already",
      description: `Give ${address} the whole app, with no subscription? They keep their password and everything they wrote, so there is no link to send.`,
      confirmLabel: "Give it",
    });
    if (!ok) return false;
    const res = await trySave(() => switchOnAction(address));
    if (!res) return false;
    toast.success(`${address} has the whole app now`);
    return true;
  };

  return (
    <div className="max-w-2xl">
      <form
        onSubmit={make}
        className="flex flex-col gap-2 border-b border-border2 pb-4 sm:flex-row"
      >
        <Input
          aria-label="Their name"
          placeholder="Name"
          required
          maxLength={64}
          autoComplete="off"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="sm:flex-1"
        />
        <Input
          aria-label="Their email"
          placeholder="Email"
          type="email"
          required
          maxLength={254}
          autoComplete="off"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="sm:flex-[1.4]"
        />
        <button
          type="submit"
          disabled={pending}
          className="h-9 shrink-0 rounded-lg bg-ink px-3.5 text-[12.5px] font-bold text-background transition-colors hover:bg-ink/90 disabled:opacity-60"
        >
          {pending ? "Making it…" : "Make account"}
        </button>
      </form>
      {accounts.length ? (
        <ul className="m-0 mt-1.5 list-none p-0">
          {accounts.map((a) => (
            <Account key={a.id} account={a} onLink={setMade} />
          ))}
        </ul>
      ) : (
        <p className="m-0 mt-4 text-[12px] text-faint">
          Nobody yet. An account you make shows up here.
        </p>
      )}
      <Dialog open={made !== null} onOpenChange={(open) => !open && setMade(null)}>
        <DialogContent
          className="max-w-[400px] gap-0 rounded-[13px] p-0"
          style={{ boxShadow: "2px 2px 0 var(--shadow)" }}
        >
          {made && <NewLink made={made} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function NewLink({ made }: { made: Made }) {
  return (
    <>
      <div className="border-b border-border2 bg-surface2/60 px-5 py-4">
        <DialogHeader className="gap-1 text-left">
          <DialogTitle className="break-words pr-8 text-base font-extrabold tracking-tight">
            {made.opened
              ? `A new password for ${made.name}`
              : `${made.name} has an account`}
          </DialogTitle>
          <p className="m-0 text-[13px] leading-relaxed text-muted">
            Send them this link yourself. They pick a password, and you never
            know it.
          </p>
        </DialogHeader>
      </div>
      <LinkToCopy url={made.url} label="Link to their account">
        Works once, until {formatDay(iso(new Date(made.expiresAt)))}. It is not
        shown again, so copy it now.
        {made.again && " Any link you made for them before stopped working."}
      </LinkToCopy>
    </>
  );
}

function Account({
  account,
  onLink,
}: {
  account: GivenAccount;
  onLink: (made: Made) => void;
}) {
  const { id, name, email, state, day } = account;
  const confirm = useConfirm();
  const timezone = useTimezone();
  const [pending, startTransition] = useTransition();

  const save = (run: () => Promise<ActionResult>) =>
    startTransition(async () => {
      await trySave(run);
    });

  const newLink = () =>
    startTransition(async () => {
      const res = await trySave(() => newAccountLinkAction(id));
      if (!res?.ok || !res.data) return;
      onLink({
        name,
        opened: state === "in",
        again: true,
        url: linkTo(res.data.link.token),
        expiresAt: res.data.link.expiresAt,
      });
    });

  const end = async () => {
    const ok = await confirm({
      title: `End ${name}'s access?`,
      description:
        "From the next click PUMMA stays closed for this account. Everything in it is kept, for when you give it back.",
      confirmLabel: "End access",
      destructive: true,
    });
    if (ok) save(() => endAccessAction(id));
  };

  const remove = async () => {
    const ok = await confirm({
      title: `Remove ${name}'s account?`,
      description:
        "Nobody has opened it, so nothing gets lost. The link you sent stops working.",
      confirmLabel: "Remove",
      destructive: true,
    });
    if (ok) save(() => removeUnopenedAction(id));
  };

  // The year only when it isn't this one.
  const thisYear = iso(new Date(), timezone).slice(0, 4);
  const on = day.startsWith(thisYear) ? dueDatePart(day) : shortDate(day);
  const line = {
    waiting: "Not opened yet",
    in: `In since ${on}`,
    ended: `Ended ${on}`,
  }[state];

  return (
    <li
      className={cn(
        "grid grid-cols-[26px_minmax(0,1fr)] items-center gap-x-2.5 gap-y-1.5 border-b border-border2 py-2.5 last:border-b-0 last:pb-0",
        "sm:grid-cols-[26px_minmax(0,1fr)_118px_206px]",
        state === "ended" && "text-faint",
      )}
    >
      <PersonFace name={name} />
      <span className="min-w-0">
        <span
          className={cn(
            "block truncate text-[13px] font-semibold leading-tight",
            state !== "ended" && "text-ink",
          )}
        >
          {name}
        </span>
        <span className="block truncate font-mono text-[10.5px] text-faint">
          {email}
        </span>
      </span>
      <span className="col-start-2 text-[12px] text-muted sm:col-start-auto">
        {line}
      </span>
      <span className="col-start-2 flex items-center gap-1.5 sm:col-start-auto sm:justify-end">
        {state === "ended" ? (
          <button
            type="button"
            disabled={pending}
            onClick={() => save(() => giveBackAction(id))}
            className={smallButton}
          >
            Give back
          </button>
        ) : (
          <>
            <button
              type="button"
              disabled={pending}
              onClick={newLink}
              className={smallButton}
            >
              {state === "in" ? "New password" : "New link"}
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => void (state === "in" ? end() : remove())}
              className={smallButton}
            >
              {state === "in" ? "End access" : "Remove"}
            </button>
          </>
        )}
      </span>
    </li>
  );
}
