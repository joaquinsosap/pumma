import type { Metadata } from "next";
import { ShareCard } from "@/components/share/ShareCard";
import { requireUserId } from "@/lib/auth/session";
import { rowOf, tagsByUse } from "@/lib/share/menu";
import { listNotes, listTags, listTasks } from "@/lib/sharing/access";

export const metadata: Metadata = {
  title: "Save to PUMMA · P.U.M.M.A",
  referrer: "no-referrer",
};

/** What an Android phone shares lands here, in the "#" part of the address. Nothing is saved before Save is pressed: any page can open this one. */
export default async function SharePage() {
  const userId = await requireUserId();
  const [tags, tasks, notes] = await Promise.all([
    listTags(userId),
    listTasks(userId),
    listNotes(userId),
  ]);
  return (
    <ShareCard
      tags={tagsByUse(tags, [...tasks, ...notes]).map((t) => ({
        row: rowOf(t),
        name: t.name,
        color: t.color,
        project: Boolean(t.projectId),
      }))}
    />
  );
}
