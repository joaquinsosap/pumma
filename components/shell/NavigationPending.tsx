"use client";

import Link, { useLinkStatus } from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
} from "react";
import { createPortal } from "react-dom";
import { projectOnPath } from "@/lib/slim-page";
import { PagePlaceholder } from "./PagePlaceholder";

type Props = Omit<ComponentProps<typeof Link>, "href"> & { href: string };

// These dynamic routes have no loading.tsx boundary. Next's viewport
// prefetch gets just the router tree. Ask for the actual destination on
// intent instead, without fetching every space or every passing hover.
export function SpaceLink({ href, children, ...props }: Props) {
  const router = useRouter();
  const timer = useRef<number | undefined>(undefined);
  const cancel = () => window.clearTimeout(timer.current);
  useEffect(() => cancel, [href]);

  function warm() {
    cancel();
    // Life normalizes legacy week keys on entry. Only a visit should run it.
    if (href.split("?")[0] === "/life" || location.pathname + location.search === href) return;
    if (navigator.onLine === false) return;
    const { connection } = navigator as Navigator & {
      connection?: { saveData?: boolean };
    };
    if (!connection?.saveData) router.prefetch(href);
  }

  return (
    <Link
      {...props}
      className={`relative ${props.className ?? ""}`}
      href={href}
      prefetch={false}
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") timer.current = window.setTimeout(warm, 65);
      }}
      onPointerLeave={cancel}
      onPointerDown={warm}
      onFocus={(event) => {
        if (event.currentTarget.matches(":focus-visible")) warm();
      }}
    >
      <NavigationPending href={href} />
      {children}
    </Link>
  );
}

function NavigationPending({ href }: { href: string }) {
  const { pending } = useLinkStatus();
  return pending ? <PendingSpace href={href} /> : null;
}

function PendingSpace({ href }: { href: string }) {
  const [host, setHost] = useState<HTMLElement | null>(null);

  useEffect(() => {
    // Keep fast switches flash-free. A slow switch paints over the old
    // page without unmounting its drafts or changing its scroll position.
    const timer = window.setTimeout(() => {
      setHost(document.querySelector<HTMLElement>(".app-page"));
    }, 240);
    const dismiss = () => {
      window.clearTimeout(timer);
      setHost(null);
    };
    window.addEventListener("keydown", dismiss);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", dismiss);
    };
  }, []);

  // The grey shape of a project's own page stands under the thin bar, as the page will.
  const toProject = host !== null && projectOnPath(href.split("?")[0]) !== null;
  useLayoutEffect(() => {
    const frame = document.querySelector<HTMLElement>(".app-frame");
    if (!toProject || !frame) return;
    frame.dataset.coming = "";
    return () => {
      delete frame.dataset.coming;
    };
  }, [toProject]);

  return (
    <>
      <span aria-hidden className="nav-pending" />
      {host && createPortal(
        <div
          aria-hidden
          className="absolute inset-0 z-30 flex flex-col overflow-hidden bg-[var(--bg)]"
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            setHost(null);
          }}
        >
          <PagePlaceholder href={href} />
        </div>,
        host,
      )}
    </>
  );
}
