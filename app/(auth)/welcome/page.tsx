import type { Metadata } from "next";
import { WelcomeCard } from "@/components/auth/WelcomeCard";
import { getSessionUser } from "@/lib/auth/session";

export const metadata: Metadata = {
  title: "Your account · P.U.M.M.A",
  referrer: "no-referrer",
};

// It says who is signed in, so it is never drawn ahead of time.
export const dynamic = "force-dynamic";

/** Where the link into a given account lands, signed in or not. The link is the "#" part of the address, so only the browser reads it. */
export default async function WelcomePage() {
  const session = await getSessionUser();
  return <WelcomeCard signedInAs={session?.email?.toLowerCase() ?? null} />;
}
