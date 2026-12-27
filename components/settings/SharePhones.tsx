"use client";

import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check } from "@/components/icons";
import { smallButton } from "@/components/projects/ProjectPeople";
import { useTimezone } from "@/components/shell/TimeZoneProvider";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { addPhoneAction, removePhoneAction } from "@/lib/actions/share";
import { iso } from "@/lib/date";
import type { SharePhone } from "@/lib/share/phone-server";
import { sinceDay } from "@/lib/share/words";
import { dayOfStamp, formatTimeHMInTz } from "@/lib/timezone";
import { trySave } from "@/lib/try-save";
import { cn } from "@/lib/utils";

/** The signed shortcut, served by this PUMMA itself. Its file name is what the share menu calls it. See scripts/share-shortcut.py. */
const SHORTCUT = "/PUMMA.shortcut";
/** How often the page looks for the first share of a new code. */
const LOOK_EVERY = 3_000;

const bigButton =
  "inline-flex cursor-pointer items-center justify-center rounded-lg px-3.5 py-2 text-[12.5px] font-bold no-underline disabled:opacity-60";

const noChanges = () => () => {};

/** Putting PUMMA in an iPhone's share menu: three steps, and the phones that have it. */
export function SharePhones({ phones }: { phones: SharePhone[] }) {
  const [made, setMade] = useState<{ id: string; code: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [works, setWorks] = useState(false);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const field = useRef<HTMLInputElement>(null);

  /** The code is asked for once, and copied again from here afterwards. */
  const copyCode = () => {
    const asked = made
      ? Promise.resolve(made.code)
      : trySave(() => addPhoneAction()).then((res) => {
          if (!res?.ok || !res.data) throw new Error("no code");
          const { phone, token } = res.data;
          const code = `${window.location.origin}#${token}`;
          setMade({ id: phone.id, code });
          setWorks(false);
          return code;
        });
    startTransition(async () => {
      try {
        // Safari copies after a wait only what it was promised during the click.
        if (typeof ClipboardItem === "function" && navigator.clipboard?.write) {
          await navigator.clipboard.write([
            new ClipboardItem({
              "text/plain": asked.then((code) => new Blob([code], { type: "text/plain" })),
            }),
          ]);
        } else {
          await navigator.clipboard.writeText(await asked);
        }
        setCopied(true);
      } catch {
        // Refused by the server, which said why, or by the browser: then the code is in the box below.
        if (await asked.catch(() => null)) {
          toast("Your browser did not let PUMMA copy. Select the code and copy it.");
          field.current?.select();
        }
      }
    });
  };

  const canShare = useSyncExternalStore(
    noChanges,
    () => typeof navigator.share === "function" && navigator.maxTouchPoints > 0,
    () => false,
  );
  const sharePage = () => {
    const url = `${window.location.origin}/settings`;
    // It says no when somebody closes the menu, which is nothing to report.
    void navigator.share({ url }).catch(() => {});
  };

  // Waits for the new code's first share, while somebody is looking at the page.
  const waiting = made && !works ? made.id : null;
  useEffect(() => {
    if (!waiting) return;
    let asking = false;
    const look = async () => {
      if (asking || document.visibilityState !== "visible") return;
      asking = true;
      try {
        const res = await fetch("/api/share/phones");
        const { phones: now } = (await res.json()) as { phones: SharePhone[] };
        if (now.some((p) => p.id === waiting && p.lastUsedAt)) {
          setWorks(true);
          router.refresh();
        }
      } catch {
        // No answer: the next look asks again.
      } finally {
        asking = false;
      }
    };
    const timer = setInterval(() => void look(), LOOK_EVERY);
    document.addEventListener("visibilitychange", look);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, [waiting, router]);

  return (
    <div className="max-w-2xl">
      <ol className="m-0 flex list-none flex-col gap-4 p-0">
        <Step n={1} title="Copy your phone code">
          It can add things and read your tag names, nothing else.
          <span className="mt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={pending}
              onClick={copyCode}
              className={cn(bigButton, "border-none bg-ink text-background")}
            >
              {copied ? "Copied" : pending ? "Making it…" : "Copy code"}
            </button>
            {made && (
              <input
                ref={field}
                readOnly
                aria-label="Your phone code"
                value={made.code}
                onFocus={(e) => e.currentTarget.select()}
                className="min-w-0 flex-1 rounded-lg border border-border bg-surface2 px-2.5 py-2 font-mono text-[11px] text-ink outline-none focus:border-faint"
              />
            )}
          </span>
          {made && (
            <span className="mt-1.5 block text-[11.5px] text-faint">
              For one phone. It is not shown again after you leave this page.
            </span>
          )}
        </Step>
        <Step n={2} title="Add the PUMMA shortcut">
          Open it from the blue arrow in Safari&apos;s address bar, under
          Downloads. Paste the code when it asks, and press Done.
          <span className="mt-2 block">
            <a
              href={SHORTCUT}
              download
              className={cn(bigButton, "border border-border bg-surface text-ink")}
            >
              Get the shortcut
            </a>
          </span>
        </Step>
        <Step n={3} title={works ? "It works" : "Try it"} done={works}>
          {works
            ? "This phone is connected. Share from any app and pick PUMMA."
            : "Share this page and pick PUMMA. When your iPhone asks, press Always Allow and Allow. This line turns green."}
          {!works && canShare && (
            <span className="mt-2 block">
              <button
                type="button"
                onClick={sharePage}
                className={cn(bigButton, "border border-border bg-surface text-ink")}
              >
                Share this page
              </button>
            </span>
          )}
        </Step>
      </ol>
      {phones.length > 0 && (
        <>
          <h4 className="m-0 mt-5 font-mono text-[10px] font-semibold uppercase tracking-widest text-faint2">
            Phones
          </h4>
          <ul className="m-0 mt-1 list-none p-0">
            {phones.map((phone) => (
              <Phone key={phone.id} phone={phone} />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function Step({
  n,
  title,
  done = false,
  children,
}: {
  n: number;
  title: string;
  done?: boolean;
  children: React.ReactNode;
}) {
  return (
    <li className="grid grid-cols-[24px_minmax(0,1fr)] gap-x-3">
      <span
        aria-hidden
        className={cn(
          "flex h-6 w-6 items-center justify-center rounded-full font-mono text-[11px] font-bold",
          done ? "bg-habits text-white" : "bg-hover text-ink",
        )}
      >
        {done ? <Check className="h-3 w-3" strokeWidth={3.2} /> : n}
      </span>
      <div
        role={n === 3 ? "status" : undefined}
        className="text-[12.5px] leading-relaxed text-muted"
      >
        <b className={cn("block text-[13.5px] leading-6", done ? "text-habits" : "text-ink")}>
          {title}
        </b>
        {children}
      </div>
    </li>
  );
}

function Phone({ phone }: { phone: SharePhone }) {
  const timezone = useTimezone();
  const confirm = useConfirm();
  const [pending, startTransition] = useTransition();
  const { lastUsedAt: used } = phone;
  const day = dayOfStamp(used, timezone);

  const turnOff = async () => {
    const ok = await confirm({
      title: `Turn off ${phone.name}?`,
      description:
        "From its next share on, that phone can't add anything. What it saved stays. To use it again, connect it again.",
      confirmLabel: "Turn off",
      destructive: true,
    });
    if (!ok) return;
    startTransition(async () => {
      await trySave(() => removePhoneAction(phone.id));
    });
  };

  return (
    <li className="flex items-center gap-3 border-b border-border2 py-2.5 last:border-b-0 last:pb-0">
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-semibold leading-tight text-ink">
          {phone.name}
        </span>
        <span className="block font-mono text-[10.5px] text-faint">
          {used && day
            ? `Last used ${sinceDay(day, iso(new Date(), timezone))}, ${formatTimeHMInTz(new Date(used), timezone)}`
            : "Not used yet"}
        </span>
      </span>
      <button
        type="button"
        disabled={pending}
        aria-label={`Turn off ${phone.name}`}
        onClick={() => void turnOff()}
        className={smallButton}
      >
        Turn off
      </button>
    </li>
  );
}
