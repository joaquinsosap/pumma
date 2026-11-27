"use client";

import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { Bell } from "@/components/icons";
import { useInstall } from "@/components/pwa/use-install";
import { updateSettingsAction } from "@/lib/actions/settings";
import { isIos, isStandalone } from "@/lib/pwa";
import { subscribePush } from "@/lib/push-subscribe";
import { isTutorialActive } from "@/lib/tutorial-lock";

// Later than the install card's 45s, so the two never stack.
const APPEAR_AFTER_MS = 60_000;

/** The reminder ask, once, and only with something to remind about: asked cold, it gets a "block" that sticks. */
export function NotifyNudge({
  offered,
  installOffered,
  hasReason,
  pushPublicKey,
}: {
  offered: boolean;
  installOffered: boolean;
  /** A task with a time or a subscribed calendar exists. */
  hasReason: boolean;
  pushPublicKey: string;
}) {
  const { route, installed } = useInstall();
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [, start] = useTransition();

  // The install card goes first wherever it can still show; this waits its turn.
  const installDone = installOffered || installed || route === "none";

  useEffect(() => {
    if (offered || !hasReason || !installDone) return;
    if (!("Notification" in window) || !("serviceWorker" in navigator)) return;
    if (Notification.permission !== "default") return;
    // iPhone has web push only for an installed app; the install card covers that.
    if (isIos() && !isStandalone()) return;
    const timer = window.setTimeout(() => {
      if (isTutorialActive()) return;
      setShow(true);
    }, APPEAR_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [offered, hasReason, installDone]);

  const mark = () =>
    start(async () => {
      // Not worth a message: unanswered, the card is offered once more.
      await updateSettingsAction({ notifyOffered: true }).catch(() => {});
    });

  const dismiss = () => {
    setShow(false);
    mark();
  };

  const turnOn = async () => {
    setBusy(true);
    try {
      let answer: NotificationPermission;
      try {
        answer = await Notification.requestPermission();
      } catch {
        answer = "default";
      }
      setShow(false);
      mark();
      if (answer !== "granted") {
        toast("Reminders stay off. Settings can turn them on later.");
        return;
      }
      let pushed = false;
      try {
        pushed = await subscribePush(pushPublicKey);
      } catch {
        // Permission alone already gives reminders while PUMMA is open.
        pushed = false;
      }
      toast.success(
        pushed
          ? "Reminders on, even with PUMMA closed"
          : "Reminders on while PUMMA is open",
      );
    } finally {
      setBusy(false);
    }
  };

  // The install card can become possible late (Chrome's offer arrives when it likes): it goes first.
  if (!show || !installDone) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-20 z-[185] flex justify-center px-3 sm:bottom-6 sm:left-auto sm:right-6 sm:justify-end sm:px-0">
      <div className="pumma-floating pointer-events-auto flex max-w-[min(100%,400px)] animate-pumma-rise items-center gap-2.5 rounded-xl border border-border px-3 py-2.5 shadow-[0_6px_20px_var(--shadow)]">
        <span
          aria-hidden
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/[0.12] text-primary"
        >
          <Bell className="h-3.5 w-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="m-0 text-[12.5px] font-semibold leading-snug text-ink">
            Want a heads-up before meetings and tasks with a time?
          </p>
          <p className="m-0 font-mono text-[10px] leading-relaxed text-faint">
            How early is yours to pick in Settings.
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void turnOn()}
          className="shrink-0 rounded-lg border border-ink bg-ink px-2.5 py-1.5 text-[11.5px] font-bold text-background disabled:opacity-60"
        >
          Turn on
        </button>
        <button
          type="button"
          onClick={dismiss}
          className="shrink-0 rounded-lg px-1.5 py-1.5 text-[11.5px] font-semibold text-muted transition-colors hover:text-ink"
        >
          Not now
        </button>
      </div>
    </div>
  );
}
