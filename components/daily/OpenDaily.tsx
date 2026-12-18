"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { hrefWithLife, type LifeView } from "@/lib/life-area";

// A redirect thrown inside the streamed page can interrupt hydration of the
// app router. Replace only once it is mounted. Back should not reopen Home.
export function OpenDaily({ life }: { life: LifeView }) {
  const router = useRouter();
  const href = hrefWithLife("/daily", life);
  useEffect(() => {
    router.replace(href);
  }, [router, href]);

  return (
    <div className="daily-opening flex min-h-0 flex-1 items-center justify-center">
      <Link href={href} className="font-serif text-4xl font-bold text-ink">
        The Daily<span className="text-primary">.</span>
      </Link>
    </div>
  );
}
