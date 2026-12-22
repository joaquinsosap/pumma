import type { Metadata } from "next";
import { JoinCard } from "@/components/auth/JoinCard";
import { getSessionUser } from "@/lib/auth/session";
import { getAccessLevel } from "@/lib/billing/access";
import { getUser } from "@/lib/db/users";
import { resolveLifeView } from "@/lib/life-view-server";
import { personName } from "@/lib/sharing/rules";

export const metadata: Metadata = {
  title: "Join a project · P.U.M.M.A",
  referrer: "no-referrer",
};

/** Where an invite link lands, signed in or not. The invite is the "#" part of the address, so only the browser reads it. */
export default async function JoinPage() {
  const session = await getSessionUser();
  if (!session) return <JoinCard me={null} />;
  const [user, access, lifeView] = await Promise.all([
    getUser(session.id),
    getAccessLevel(session.id),
    resolveLifeView(),
  ]);
  return (
    <JoinCard
      me={{
        name: personName(user?.name),
        email: session.email,
        needsPlan: access === "none",
      }}
      lifeView={lifeView}
    />
  );
}
