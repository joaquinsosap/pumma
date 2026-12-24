"use client";

import { SpaceLink } from "@/components/shell/NavigationPending";
import { usePresence } from "@/components/ui/use-presence";
import { usePathname, useSearchParams } from "next/navigation";
import { spacePath } from "@/lib/capture-context";
import { useEffect, useRef, useState, type RefObject } from "react";
import {
  HomeTile,
  TasksTile,
  NotesTile,
  HabitsTile,
  GoalsTile,
  ProjectsTile,
  CalendarTile,
  LifeCalendarTile,
  AssistantTile,
  Settings,
  Newspaper,
  ChevronLeft,
  ChevronRight,
} from "@/components/icons";
import { cn } from "@/lib/utils";
import { LookMenu } from "./LookMenu";
import { TagRail } from "./TagRail";
import {
  LifeAreaToggle,
  useLifeView,
  hrefWithAppParams,
  type LifeAutoConfig,
} from "./LifeAreaToggle";
import { SignOutButton } from "@/components/auth/SignOutButton";
import { PummaWordmark } from "@/components/shell/PummaWordmark";
import { PummaMark } from "@/components/shell/PummaMark";
import { AboutPummaButton } from "@/components/shell/AboutPummaButton";
import { DemoBanner } from "@/components/shell/DemoBanner";
import type { Tag, ShellTask, ShellNote } from "@/lib/schemas";
import { isSlimPage } from "@/lib/slim-page";
import { SPACE_SHORTCUTS } from "@/lib/space-shortcuts";
import { FindButton } from "@/components/find/QuickFind";

const nav = [
  {
    href: "/",
    label: "Home",
    icon: HomeTile,
    color: "text-primary",
    countKey: null,
  },
  {
    href: "/tasks",
    label: "Tasks",
    icon: TasksTile,
    color: "text-tasks",
    countKey: "openTasks" as const,
  },
  {
    href: "/notes",
    label: "Notes",
    icon: NotesTile,
    color: "text-notes",
    countKey: "notes" as const,
  },
  {
    href: "/habits",
    label: "Habits",
    icon: HabitsTile,
    color: "text-habits",
    countKey: "habits" as const,
  },
  {
    href: "/goals",
    label: "Goals",
    icon: GoalsTile,
    color: "text-goals",
    countKey: "goals" as const,
  },
  {
    href: "/projects",
    label: "Projects",
    icon: ProjectsTile,
    color: "text-projects",
    countKey: "projects" as const,
  },
  {
    href: "/calendar",
    label: "Calendar",
    icon: CalendarTile,
    color: "text-faint",
    countKey: null,
  },
  {
    href: "/life",
    label: "Life calendar",
    icon: LifeCalendarTile,
    color: "text-primary",
    countKey: null,
  },
  {
    href: "/daily",
    label: "The Daily",
    icon: Newspaper,
    color: "text-primary",
    countKey: "toReview" as const,
  },
];

type Counts = {
  openTasks: number;
  notes: number;
  habits: number;
  goals: number;
  projects: number;
  /** Null with nothing to review: The Daily shows no zero. */
  toReview: number | null;
};

type Props = {
  counts: Counts;
  tags: Tag[];
  tasks: ShellTask[];
  notes: ShellNote[];
  userName: string;
  authEnabled: boolean;
  lifeAuto: LifeAutoConfig;
  demo?: { expiresAt: string | null } | null;
  /** Show the number-key hint on hover. Off when the shortcut is disabled. */
  spaceShortcuts?: boolean;
  tagSort?: import("@/lib/collection-sort").TagSort;
};

export function Sidebar({
  counts,
  tags,
  tasks,
  notes,
  userName,
  authEnabled,
  lifeAuto,
  demo,
  spaceShortcuts = true,
  tagSort = "custom",
}: Props) {
  const pathname = spacePath(usePathname(), useSearchParams());
  const [life] = useLifeView();
  // On tablets and The Daily the full menu opens over the icon rail.
  const [openOn, setOpenOn] = useState<string | null>(null);
  if (openOn !== null && openOn !== pathname) setOpenOn(null);
  const open = openOn !== null;
  const openButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const asideRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open) return;
    closeButton.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === "Tab") {
        // Over the page, Tab goes round the menu instead of into the dimmed page behind.
        const box = asideRef.current;
        if (!box?.contains(document.activeElement)) return;
        const stops = [
          ...box.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        ].filter((el) => el.getClientRects().length > 0);
        const first = stops[0];
        const last = stops.at(-1);
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
        return;
      }
      // A menu or dialog inside closes first: Radix marks the key as used.
      if (e.key !== "Escape") return;
      setOpenOn(null);
      openButton.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // A tablet can grow into a desktop while the drawer is still open.
  useEffect(() => {
    if (!open || isSlimPage(pathname)) return;
    const wide = matchMedia("(min-width: 80rem)");
    const close = () => { if (wide.matches) setOpenOn(null); };
    wide.addEventListener("change", close);
    return () => wide.removeEventListener("change", close);
  }, [open, pathname]);

  const showMenu = usePresence(open);
  return (
    <>
      <SidebarRail
        counts={counts}
        lifeAuto={lifeAuto}
        pathname={pathname}
        life={life}
        spaceShortcuts={spaceShortcuts}
        openButton={openButton}
        onOpenMenu={() => setOpenOn(pathname)}
      />
      {showMenu && (
        <div
          data-leaving={!open}
          inert={!open}
          aria-hidden
          onClick={() => setOpenOn(null)}
          className="sidebar-shade animate-pumma-fade fixed inset-0 z-[59] bg-black/25"
        />
      )}
      <aside
        ref={asideRef}
        data-leaving={showMenu && !open}
        // Over the page it is a dialog: the capture bar leaves Tab alone inside one.
        role={open ? "dialog" : undefined}
        aria-modal={open ? true : undefined}
        aria-label={open ? "Menu" : undefined}
        // Any link closes it, the page it is already on included.
        onClick={
          open
            ? (e) => {
                if ((e.target as HTMLElement).closest("a[href]")) setOpenOn(null);
              }
            : undefined
        }
        className={cn(
          "sidebar-full h-full min-h-0 w-[236px] shrink-0 flex-col overflow-x-hidden overflow-y-auto border-r border-border bg-surface2 px-3 py-4",
          showMenu
            ? "flex animate-menu-slide fixed inset-y-0 left-0 z-[60] bg-[var(--floating)] shadow-[0_18px_60px_rgba(0,0,0,0.28)]"
            : "hidden",
        )}
      >
        <div className="relative mb-3 flex shrink-0 items-center gap-2 px-2 py-1.5">
          <PummaMark className="h-7 w-7 shrink-0 rounded-lg" />
          <PummaWordmark className="text-[15px] font-bold tracking-tight" />
          <AboutPummaButton />
          <div className="ml-auto flex items-center gap-1">
            <LookMenu />
            <button
              ref={closeButton}
              type="button"
              onClick={() => {
                setOpenOn(null);
                openButton.current?.focus();
              }}
              title="Fold the menu"
              aria-label="Fold the menu"
              className="sidebar-fold flex h-7 w-7 items-center justify-center rounded-[7px] text-faint transition-colors hover:bg-hover hover:text-ink"
            >
              <ChevronLeft className="h-4 w-4" strokeWidth={2} />
            </button>
          </div>
        </div>
        {demo && (
          <div className="mb-2 px-1">
            <DemoBanner expiresAt={demo.expiresAt} />
          </div>
        )}

        <LifeAreaToggle auto={lifeAuto} />

        <div className="mb-3 shrink-0">
          <FindButton variant="row" />
        </div>

        <div className="shrink-0">
          <div className="px-2 pb-2 font-mono text-[10px] tracking-widest text-faint2">
            SPACES
          </div>
          <nav className="flex flex-col gap-px">
            {nav.map((item) => {
              const active =
                item.href === "/"
                  ? pathname === "/"
                  : pathname.startsWith(item.href);
              const Icon = item.icon;
              const count = item.countKey ? counts[item.countKey] : null;
              const shortcut = SPACE_SHORTCUTS.find(
                (sc) => sc.href === item.href,
              )?.key;
              return (
                <SpaceLink
                  key={item.href}
                  href={hrefWithAppParams(item.href, life)}
                  className={cn(
                    "group relative flex items-center gap-[11px] rounded-lg px-2.5 py-2 text-[13.5px] text-muted transition-all duration-150 hover:translate-x-[2px] hover:bg-hover",
                    active && "bg-surface font-semibold text-ink shadow-sm",
                  )}
                >
                  <Icon
                    className={cn(
                      "h-[17px] w-[17px] transition-transform duration-150 group-hover:scale-110",
                      item.color,
                    )}
                    strokeWidth={2}
                  />
                  {item.label}
                  <span className="ml-auto flex items-center gap-2">
                    {/* The key that gets you here, on hover only. A shortcut
                        nobody can find is a shortcut nobody uses, but eight
                        permanent digits down the sidebar is clutter you would
                        read every day to learn once. */}
                    {spaceShortcuts && shortcut && (
                      <kbd className="hidden font-mono text-[10px] text-faint2 group-hover:inline">
                        {shortcut}
                      </kbd>
                    )}
                    {count !== null && (
                      <span
                        className={cn(
                          "font-mono text-[11px] font-semibold",
                          item.countKey === "openTasks"
                            ? "text-tasks"
                            : item.countKey === "toReview"
                              ? "text-primary"
                              : "text-faint2",
                        )}
                        title={
                          item.countKey === "toReview"
                            ? `${count} to review`
                            : undefined
                        }
                      >
                        {count}
                      </span>
                    )}
                  </span>
                </SpaceLink>
              );
            })}
          </nav>
        </div>

        <div className="mt-2 flex min-h-0 flex-1 flex-col overflow-hidden">
          <TagRail tags={tags} tasks={tasks} notes={notes} sort={tagSort} />
        </div>

        <div className="flex shrink-0 items-center gap-2.5 border-t border-border px-2.5 py-3">
          {/* No avatar: the app has no profile pictures, so a decorative blob
              just reads as a broken image. The name carries the identity. */}
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-muted">
            {userName}
          </span>
          {/* The assistant is a helper you call up, not a space you move
              between, so it sits here rather than in the list above. */}
          <SpaceLink
            href={hrefWithAppParams("/assistant", life)}
            title="Assistant"
            aria-label="Assistant"
            className={cn(
              "flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] text-faint transition-colors hover:bg-hover hover:text-ink",
              pathname.startsWith("/assistant") && "bg-surface text-ink shadow-sm",
            )}
          >
            <AssistantTile className="h-4 w-4 text-primary" strokeWidth={2} />
          </SpaceLink>
          <SpaceLink
            href={hrefWithAppParams("/settings", life)}
            title="Settings"
            className={cn(
              "flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] text-faint transition-colors hover:bg-hover hover:text-ink",
              pathname.startsWith("/settings") && "bg-surface text-ink shadow-sm",
            )}
          >
            <Settings className="h-4 w-4" strokeWidth={2} />
          </SpaceLink>
          {authEnabled && <SignOutButton variant="icon" />}
        </div>
      </aside>
    </>
  );
}

/** Every space as an icon, the rest one tap away. */
function SidebarRail({
  counts,
  lifeAuto,
  pathname,
  life,
  spaceShortcuts,
  openButton,
  onOpenMenu,
}: {
  counts: Counts;
  lifeAuto: LifeAutoConfig;
  pathname: string;
  life: ReturnType<typeof useLifeView>[0];
  spaceShortcuts: boolean;
  openButton: RefObject<HTMLButtonElement | null>;
  onOpenMenu: () => void;
}) {
  const railIcon =
    "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-faint transition-colors hover:bg-hover hover:text-ink";
  return (
    <div className="sidebar-rail flex h-full min-h-0 w-16 shrink-0 flex-col items-center border-r border-border bg-surface2 py-3">
      <PummaMark className="h-7 w-7 shrink-0 rounded-lg" />
      <button
        ref={openButton}
        type="button"
        onClick={onOpenMenu}
        title="Open the full menu"
        aria-label="Open the full menu"
        className={cn(railIcon, "mt-2 text-muted")}
      >
        <ChevronRight className="h-[18px] w-[18px]" strokeWidth={2} />
      </button>
      <LifeAreaToggle auto={lifeAuto} variant="rail" className="mt-2 shrink-0" />
      <FindButton variant="icon" className={cn(railIcon, "mt-2 text-muted")} />
      <nav
        aria-label="Spaces"
        className="mt-1.5 flex min-h-0 w-full flex-1 flex-col items-center gap-px overflow-y-auto [scrollbar-width:none]"
      >
        {nav.map((item) => {
          const active =
            item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
          const Icon = item.icon;
          const count = item.countKey ? counts[item.countKey] : null;
          const shortcut = SPACE_SHORTCUTS.find((sc) => sc.href === item.href)?.key;
          const tasks = item.countKey === "openTasks";
          const review = item.countKey === "toReview";
          return (
            <SpaceLink
              key={item.href}
              href={hrefWithAppParams(item.href, life)}
              title={spaceShortcuts && shortcut ? `${item.label} (${shortcut})` : item.label}
              aria-label={
                count
                  ? `${item.label}, ${count}${review ? " to review" : ""}`
                  : item.label
              }
              aria-current={active ? "page" : undefined}
              className={cn(
                "group relative flex h-10 min-h-8 w-11 items-center justify-center rounded-lg transition-colors duration-150 hover:bg-hover",
                active && "bg-surface shadow-sm",
              )}
            >
              <Icon
                className={cn(
                  "h-[18px] w-[18px] transition-transform duration-150 group-hover:scale-110",
                  item.color,
                )}
                strokeWidth={2}
              />
              {/* Open tasks and a waiting review are the counts worth a glance, so only they get a badge. The review keeps its own on the paper: it stands until it is answered. */}
              {count && (review || pathname !== "/daily") ? (
                <span
                  className={cn(
                    "absolute right-0 top-0.5 min-w-[15px] rounded-full px-[3px] text-center font-mono text-[9px] font-semibold leading-[14px]",
                    tasks
                      ? "bg-tasks text-background"
                      : review
                        ? "bg-primary text-background"
                        : "text-faint2",
                  )}
                >
                  {count > 99 ? "99+" : count}
                </span>
              ) : null}
            </SpaceLink>
          );
        })}
      </nav>
      <div className="mt-1.5 flex shrink-0 flex-col items-center gap-1 border-t border-border pt-2">
        <SpaceLink
          href={hrefWithAppParams("/assistant", life)}
          title="Assistant"
          aria-label="Assistant"
          className={cn(railIcon, pathname.startsWith("/assistant") && "bg-surface text-ink shadow-sm")}
        >
          <AssistantTile className="h-[17px] w-[17px] text-primary" strokeWidth={2} />
        </SpaceLink>
        <SpaceLink
          href={hrefWithAppParams("/settings", life)}
          title="Settings"
          aria-label="Settings"
          className={cn(railIcon, pathname.startsWith("/settings") && "bg-surface text-ink shadow-sm")}
        >
          <Settings className="h-[17px] w-[17px]" strokeWidth={2} />
        </SpaceLink>
      </div>
    </div>
  );
}
