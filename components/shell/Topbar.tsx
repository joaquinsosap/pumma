"use client";

import { MobileShell } from "@/components/shell/MobileShell";
import { CheckCircle2, CheckSquare } from "@/components/icons";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { greeting, iso } from "@/lib/date";
import { formatTopbarDateLine } from "@/lib/date-context";
import { DEFAULT_USER_NAME } from "@/lib/user-display";
import { ActiveTaskTimer } from "@/components/shell/ActiveTaskTimer";
import { CaptureButton } from "@/components/shell/CaptureButton";
import { captureButtonFor } from "@/lib/capture-context";
import { TopbarProjectPill } from "@/components/shell/TopbarProjectPill";
import { NotificationCenter } from "@/components/notifications/NotificationCenter";
import { useTimezone } from "@/components/shell/TimeZoneProvider";
import { useLifeView } from "@/components/shell/LifeAreaToggle";
import { hrefWithLife } from "@/lib/life-area";
import { cn } from "@/lib/utils";

type ActiveProject = {
  title: string;
  color: string;
  onClear?: () => void;
};

type Props = {
  title: string;
  dayPct: number;
  habitsLabel: string;
  topStreak: number;
  showGreeting?: boolean;
  userName?: string;
  activeProject?: ActiveProject;
  birthDate?: string | null;
  lifeSpanYears?: number;
  /** A page's own door, drawn right after its New button: Projects puts its Jira import here. */
  afterNew?: React.ReactNode;
  mobileAction?: React.ReactNode;
};

export function Topbar({
  title,
  dayPct,
  habitsLabel,
  topStreak,
  showGreeting = false,
  userName = DEFAULT_USER_NAME,
  activeProject,
  birthDate = null,
  lifeSpanYears,
  afterNew,
  mobileAction,
}: Props) {
  const timeZone = useTimezone();
  const now = new Date();
  const dateLine = formatTopbarDateLine(now, {
    birthDate,
    lifeSpanYears,
    timeZone,
  });

  // Where each stat goes. These used to be passed in, which meant only the
  // home page bothered — everywhere else the same three numbers sat there
  // looking identical and doing nothing. They are the same destinations on
  // every page, so the bar works them out itself.
  //
  // A stat pointing at the page you are already on stays plain text: a link
  // that goes nowhere is worse than no link, because you learn to distrust
  // the other two.
  const pathname = usePathname();
  const newKind = captureButtonFor(pathname);
  const [life] = useLifeView();
  const linkTo = (path: string) => {
    const [base] = path.split("?");
    return base === pathname ? undefined : hrefWithLife(path, life);
  };
  const statLinks = {
    calendar: linkTo(`/calendar?day=${iso(now, timeZone)}`),
    dayDone: linkTo("/tasks?tab=today"),
    habits: linkTo("/habits"),
    streak: linkTo("/habits"),
  };

  return (
    <div className="mb-1.5 flex shrink-0 flex-col gap-1 min-[34rem]:mb-2 min-[34rem]:flex-row min-[34rem]:items-center min-[34rem]:justify-between min-[34rem]:gap-4 lg:mb-4 lg:items-end lg:gap-0">
      <div className="hidden min-w-0 lg:block">
        {statLinks.calendar ? (
          <Link
            href={statLinks.calendar}
            className="mb-1 block max-w-[min(100%,52rem)] truncate font-mono text-[10px] leading-relaxed tracking-wide text-faint transition-colors hover:text-muted sm:text-[11px]"
          >
            {dateLine}
          </Link>
        ) : (
          <div className="mb-1 max-w-[min(100%,52rem)] truncate font-mono text-[10px] leading-relaxed tracking-wide text-faint sm:text-[11px]">
            {dateLine}
          </div>
        )}
        <div className="flex h-8 min-w-0 items-center gap-2.5 sm:h-9 sm:gap-3">
          <h1 className="m-0 min-w-0 truncate text-xl font-extrabold tracking-tight text-ink sm:shrink-0 sm:text-[26px]">
            {showGreeting ? greeting(userName, timeZone) : title}
          </h1>
          {activeProject ? (
            <TopbarProjectPill
              title={activeProject.title}
              color={activeProject.color}
              onClear={activeProject.onClear}
            />
          ) : null}
          {/* Wide screens only: there the bar it points at is on screen. A phone has the dock's plus. */}
          {newKind ? (
            <CaptureButton type={newKind} tight className="max-lg:hidden" />
          ) : null}
          {afterNew}
          <ActiveTaskTimer className="min-w-0 flex-1" />
        </div>
      </div>
      {/* Side by side, the stats keep their width and the left gives way: its
          date line is the widest thing in the bar and the one that can be cut
          short. Left to shrink together, the date line's full length claimed
          room it never drew in, and the streak slid off the edge for it. */}
      <div className="contents lg:flex lg:shrink-0 lg:items-center lg:gap-1">
        <MobileShell>
          <NotificationCenter />
        </MobileShell>
        <div className="flex min-w-0 items-center justify-between gap-2 min-[34rem]:order-first min-[34rem]:flex-1 lg:contents">
          <h1 className="m-0 min-w-0 truncate text-[19px] font-extrabold tracking-tight text-ink lg:hidden">
            {showGreeting ? `Hi, ${userName}` : title}
          </h1>
          {mobileAction && (
            <div className="shrink-0 lg:hidden">{mobileAction}</div>
          )}
          <div
            className={cn(
              "flex items-center gap-1 lg:contents",
              mobileAction && "max-lg:hidden",
            )}
          >
            <StatRule />
            <Stat
              value={`${dayPct}`}
              suffix="%"
              label="DAY DONE"
              href={statLinks.dayDone}
            />
            <StatRule />
            <Stat
              value={habitsLabel}
              label="HABITS"
              className="text-habits"
              href={statLinks.habits}
            />
            <StatFrom />
            <Stat
              value={String(topStreak)}
              label="STREAK"
              href={statLinks.streak}
            />
          </div>
        </div>
      </div>
      <ActiveTaskTimer className="w-full max-w-full aria-hidden:hidden min-[34rem]:max-w-[28%] lg:hidden" />
    </div>
  );
}

/**
 * The rule between two stats.
 *
 * These used to be a `border-l` on the stat itself, but a stat is
 * `rounded-lg` — and a left border on a rounded box curves into the top and
 * bottom borders that aren't there, so each one tapered off into a hook at
 * both ends. A separate element is a straight line and stays one.
 */
function StatRule() {
  return (
    <span aria-hidden className="hidden h-7 w-px shrink-0 bg-border lg:block" />
  );
}

/**
 * Not a divider — a consequence.
 *
 * Day done and Habits are two unrelated readings and a rule between them says
 * so. Habits and Streak are not: the streak is what the habits ticked off
 * added up to, and separating them with the same line made three numbers that
 * happen to sit near each other. An arrow says the second is made out of the
 * first, which is the one thing about that number worth knowing.
 *
 * In the habits colour, so it belongs to the side it comes from.
 */
function StatFrom() {
  return (
    <span
      aria-hidden
      className="hidden shrink-0 px-0.5 font-mono lg:block text-[13px] leading-none text-habits/55"
    >
      →
    </span>
  );
}

function Stat({
  value,
  suffix,
  label,
  className = "",
  href,
}: {
  value: string;
  suffix?: string;
  label: "DAY DONE" | "HABITS" | "STREAK";
  className?: string;
  href?: string;
}) {
  const description = `${value}${suffix ?? ""} ${label.toLowerCase()}`;
  const classes = cn(
    "flex min-h-9 items-center justify-center gap-1 whitespace-nowrap rounded-lg px-1 text-xs font-bold tabular-nums text-ink lg:block lg:px-4 lg:text-right",
    href && "transition-colors hover:bg-hover lg:py-1",
    className,
  );
  const inner = (
    <>
      {label === "DAY DONE" && (
        <CheckSquare className="size-3.5 text-tasks lg:hidden" />
      )}
      {label === "HABITS" && (
        <CheckCircle2 className="size-3.5 text-habits lg:hidden" />
      )}
      {label === "STREAK" && (
        <span aria-hidden className="lg:hidden">
          🔥
        </span>
      )}
      <div className="text-ink lg:text-xl lg:font-extrabold">
        <span className="lg:hidden">{value.replaceAll(" ", "")}</span>
        <span className="max-lg:hidden">
          {value}
          {label === "STREAK" && "🔥"}
        </span>
        {suffix && <span className="lg:text-xs lg:text-faint">{suffix}</span>}
      </div>
      <div className="hidden font-mono text-[10px] font-normal text-faint lg:block">
        {label}
      </div>
    </>
  );

  return href ? (
    <Link
      href={href}
      title={description}
      aria-label={description}
      className={classes}
    >
      {inner}
    </Link>
  ) : (
    <div
      role="img"
      aria-label={description}
      title={description}
      className={classes}
    >
      {inner}
    </div>
  );
}
