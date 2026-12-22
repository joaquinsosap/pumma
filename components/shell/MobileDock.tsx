"use client";

import { SpaceLink } from "@/components/shell/NavigationPending";
import { usePresence } from "@/components/ui/use-presence";
import { useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { spacePath } from "@/lib/capture-context";
import {
  Calendar,
  CheckCircle2,
  FileText,
  Folder,
  Hourglass,
  House,
  ListTodo,
  MoreHorizontal,
  Plus,
  Settings,
  Newspaper,
  Sparkles,
  Target,
} from "@/components/icons";
import {
  LifeAreaToggle,
  type LifeAutoConfig,
  useLifeView,
} from "@/components/shell/LifeAreaToggle";
import { AboutPummaButton } from "@/components/shell/AboutPummaButton";
import { hrefWithLife } from "@/lib/life-area";
import { CAPTURE_SHEET_EVENT } from "@/lib/ask-capture";
import { cn } from "@/lib/utils";

function sectionMetaFor(pathname: string) {
  const item = [...DOCK, ...MORE].find(
    (d) => pathname === d.href || pathname.startsWith(d.href + "/"),
  );
  return { color: item?.color ?? "var(--ink)" };
}

const reviewBadge =
  "ml-auto min-w-[16px] shrink-0 rounded-full bg-primary px-1 text-center font-mono text-[10px] font-semibold leading-4 text-background";
const badgeCount = (n: number) => (n > 99 ? "99+" : n);

type DockItem = {
  href: string;
  label: string;
  icon: typeof House;
  color: string;
};

const DOCK: DockItem[] = [
  {
    href: "/",
    label: "Home",
    icon: House,
    color: "var(--primary)",
  },
  {
    href: "/tasks",
    label: "Tasks",
    icon: ListTodo,
    color: "var(--tasks)",
  },
  {
    href: "/calendar",
    label: "Calendar",
    icon: Calendar,
    color: "var(--calendar)",
  },
  {
    href: "/notes",
    label: "Notes",
    icon: FileText,
    color: "var(--notes)",
  },
];

const MORE: DockItem[] = [
  {
    href: "/habits",
    label: "Habits",
    icon: CheckCircle2,
    color: "var(--habits)",
  },
  {
    href: "/goals",
    label: "Goals",
    icon: Target,
    color: "var(--goals)",
  },
  {
    href: "/projects",
    label: "Projects",
    icon: Folder,
    color: "var(--projects)",
  },
  {
    href: "/life",
    label: "Life calendar",
    icon: Hourglass,
    color: "var(--life)",
  },
  {
    href: "/assistant",
    label: "Assistant",
    icon: Sparkles,
    color: "var(--assistant)",
  },
  {
    href: "/daily",
    label: "The Daily",
    icon: Newspaper,
    color: "var(--primary)",
  },
];

/**
 * Take a real row in the shell so the last item in a list is tappable.
 * Only the More menu floats above the content.
 */
export function MobileDock({
  lifeAuto,
  toReview = 0,
}: {
  lifeAuto?: LifeAutoConfig;
  /** What waits for an answer in The Daily. */
  toReview?: number;
}) {
  const pathname = spacePath(usePathname(), useSearchParams());
  const [life] = useLifeView();
  const [moreOpen, setMoreOpen] = useState(false);

  // Any capture opening (dock +, capture bar, keyboard) dismisses the menu.
  useEffect(() => {
    const close = () => setMoreOpen(false);
    window.addEventListener(CAPTURE_SHEET_EVENT, close);
    window.addEventListener("pumma:capture-opening", close);
    return () => {
      window.removeEventListener(CAPTURE_SHEET_EVENT, close);
      window.removeEventListener("pumma:capture-opening", close);
    };
  }, []);

  const showMore = usePresence(moreOpen);
  const activeItem =
    DOCK.find((d) =>
      d.href === "/" ? pathname === "/" : pathname.startsWith(d.href),
    ) ?? null;
  const moreActive =
    !activeItem && MORE.some((m) => pathname.startsWith(m.href));

  const { color } = sectionMetaFor(pathname);

  return (
    <>
      {showMore && (
        <button
          type="button"
          inert={!moreOpen} data-leaving={!moreOpen}
          aria-label="Close menu"
          onClick={() => setMoreOpen(false)}
          className="animate-pumma-fade fixed inset-0 z-[39] bg-black/25 lg:hidden"
        />
      )}
      <div className="pointer-events-none relative z-40 -mx-1.5 flex shrink-0 justify-center py-1 lg:hidden">
        <div className="relative flex w-full max-w-[416px] items-center justify-between">
          {/* The "More" bloom: a floating glass panel above the dock — fixed
            height on purpose (it's a menu, not a sheet). */}
          {showMore && (
            <div inert={!moreOpen} data-leaving={!moreOpen} className="animate-pumma-bloom pointer-events-auto absolute inset-x-3 bottom-[calc(100%+12px)] max-h-[calc(100dvh-140px)] overflow-y-auto pumma-floating rounded-[13px] border border-border bg-surface p-3.5">
              <p className="animate-pumma-rise mb-1.5 font-mono text-[10px] font-semibold uppercase tracking-widest text-faint2">
                Spaces
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {MORE.map((item, i) => {
                  const Icon = item.icon;
                  const active = pathname.startsWith(item.href);
                  return (
                    <SpaceLink
                      key={item.href}
                      href={hrefWithLife(item.href, life)}
                      onClick={() => setMoreOpen(false)}
                      className={cn(
                        "animate-pumma-rise flex items-center gap-2.5 rounded-xl border-2 px-3 py-3 text-[13px] font-semibold transition-all duration-150 active:scale-95",
                        !active && "border-border bg-surface text-muted",
                      )}
                      style={{
                        animationDelay: `${30 + i * 30}ms`,
                        ...(active
                          ? {
                              borderColor: item.color,
                              background: `color-mix(in oklab, ${item.color} 12%, transparent)`,
                              color: "var(--ink)",
                            }
                          : {}),
                      }}
                    >
                      <Icon
                        className="h-[18px] w-[18px]"
                        strokeWidth={2.2}
                        style={{ color: item.color }}
                      />
                      {item.label}
                      {item.href === "/daily" && toReview > 0 && (
                        <span
                          className={reviewBadge}
                          aria-label={`${toReview} to review`}
                        >
                          {badgeCount(toReview)}
                        </span>
                      )}
                    </SpaceLink>
                  );
                })}
              </div>
              <p
                className="animate-pumma-rise mb-1.5 mt-3.5 font-mono text-[10px] font-semibold uppercase tracking-widest text-faint2"
                style={{ animationDelay: "160ms" }}
              >
                Life area
              </p>
              <div
                className="animate-pumma-rise"
                style={{ animationDelay: "190ms" }}
              >
                <LifeAreaToggle
                  variant="fun"
                  auto={lifeAuto}
                  className="mb-0"
                />
              </div>
            </div>
          )}
          <div className="pointer-events-auto flex w-10 shrink-0 flex-col items-center overflow-hidden rounded-full border border-border bg-surface shadow-sm">
            <AboutPummaButton className="h-8 w-full rounded-none text-muted [&>svg]:size-4" />
            <SpaceLink
              href={hrefWithLife("/settings", life)}
              onClick={() => setMoreOpen(false)}
              aria-label="Settings"
              className={cn(
                "flex h-8 w-full items-center justify-center border-t transition-colors",
                pathname.startsWith("/settings")
                  ? "border-border bg-primary/10 text-primary"
                  : "border-border text-muted",
              )}
            >
              <Settings className="h-[18px] w-[18px]" strokeWidth={2} />
            </SpaceLink>
          </div>
          <div className="pointer-events-auto flex items-center gap-0.5 rounded-full border border-border bg-surface px-1.5 py-1.5 shadow-sm">
            {DOCK.map((item) => {
              const active = item === activeItem;
              const Icon = item.icon;
              return (
                <SpaceLink
                  key={item.href}
                  href={hrefWithLife(item.href, life)}
                  onClick={() => setMoreOpen(false)}
                  aria-label={item.label}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative flex items-center gap-1.5 rounded-full transition-all duration-200",
                    active
                      ? "px-3.5 py-2.5 max-[400px]:px-2"
                      : "p-2.5 text-muted",
                    "max-[350px]:px-2",
                  )}
                  style={
                    active
                      ? {
                          color: item.color,
                          background: `color-mix(in oklab, ${item.color} 14%, transparent)`,
                        }
                      : undefined
                  }
                >
                  <Icon
                    className={cn(
                      "shrink-0 transition-transform duration-200",
                      active ? "h-[22px] w-[22px]" : "h-[19px] w-[19px]",
                    )}
                    strokeWidth={active ? 2.4 : 2}
                  />
                  {active && (
                    <span className="text-[12px] font-bold max-[400px]:hidden">
                      {item.label}
                    </span>
                  )}
                </SpaceLink>
              );
            })}
            <button
              type="button"
              aria-label={toReview > 0 ? `More, ${toReview} to review` : "More"}
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen((v) => !v)}
              className={cn(
                "group relative flex items-center rounded-full p-2.5 max-[350px]:px-2 transition-all duration-200 active:scale-90",
                moreOpen
                  ? "bg-primary/15 text-primary shadow-[inset_0_0_0_1.5px_var(--primary)]"
                  : moreActive
                    ? "bg-hover text-ink"
                    : "text-muted",
              )}
            >
              <MoreHorizontal
                className={cn(
                  "h-[19px] w-[19px] transition-transform duration-200 group-active:rotate-90",
                  moreOpen && "rotate-90",
                )}
                strokeWidth={2}
              />
              {toReview > 0 && !moreOpen && (
                <span
                  aria-hidden
                  className={cn(reviewBadge, "absolute right-0 top-0 ml-0")}
                >
                  {badgeCount(toReview)}
                </span>
              )}
            </button>
          </div>
          {/* Capture in the current section */}
          <button
            type="button"
            aria-label="Capture"
            onClick={() => {
              setMoreOpen(false);
              window.dispatchEvent(new Event(CAPTURE_SHEET_EVENT));
            }}
            className="pointer-events-auto group flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 border-background text-background shadow-sm transition-all duration-300 hover:scale-105 active:scale-90"
            style={{ background: `color-mix(in oklab, ${color} 85%, var(--ink))` }}
          >
            <Plus
              className="h-[18px] w-[18px] transition-transform duration-200 group-active:rotate-90"
              strokeWidth={2.6}
            />
          </button>
        </div>
      </div>
    </>
  );
}
