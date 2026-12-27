import { loadShellData } from "@/lib/data";
import { vapidPublicKey } from "@/lib/push";
import { displayName } from "@/lib/user-display";
import { resolveLifeView } from "@/lib/life-view-server";
import { isAuthEnabled, requireAccess } from "@/lib/auth/session";
import { getOwner } from "@/lib/auth/owner";
import { billingEnabled } from "@/lib/billing/access";
import { listGivenAccounts } from "@/lib/given/give-server";
import { accountDeletionBlock } from "@/lib/actions/account";
import { starterStatus } from "@/lib/actions/starter";
import { SettingsView } from "@/components/settings/SettingsView";
import { tagCounts } from "@/lib/metrics";
import { mcpAvailable, mcpResourceUrl } from "@/lib/mcp/config";
import { listMcpAudit } from "@/lib/db/mcp-audit";
import { listConnectedClients } from "@/lib/mcp/connections";
import { getSessionUserId } from "@/lib/auth/session";
import { jiraBaseUrl, jiraStatusMap } from "@/lib/jira/connection-server";
import { listPhones } from "@/lib/share/phone-server";
import { releaseOrphans } from "@/lib/tag-protection";

export default async function SettingsPage() {
  const lifeView = await resolveLifeView();
  const data = await loadShellData({ lifeView });
  // Billing card only for hosted subscribers — owners and demo accounts have
  // nothing to manage, and self-hosted installs never enable billing at all.
  const showSubscription =
    billingEnabled() && (await requireAccess()) === "subscribed";
  // Null for everybody but an owner of a hosted PUMMA, which is what hides it.
  const given = (await getOwner())
    ? await listGivenAccounts(data.timezone)
    : null;
  // Resolved on the server so the Data section can explain the block before
  // the user types anything, rather than failing after they commit.
  const deletionBlock = await accountDeletionBlock();
  // Null for an account that never had examples, or has finished with them —
  // which is what keeps the button from appearing to everyone forever.
  const starter = await starterStatus();
  // How often each tag is actually used — the "Most used" sort reads this,
  // and it is cheap here where the tasks and notes are already loaded.
  const usage = tagCounts(data.allTasks, data.notes);
  const counts = Object.fromEntries(
    data.tags.map((t) => [t.id, usage.get(t.id) ?? 0]),
  );

  // Empty when this instance does not serve MCP (memory mode, or the operator
  // kill switch), which is what hides the panel rather than showing switches
  // that could not do anything.
  const mcpEndpoint = mcpAvailable() ? mcpResourceUrl() : "";
  // Only worth reading when the panel will render it.
  const userId = mcpEndpoint ? await getSessionUserId() : null;
  const mcpActivity = userId ? await listMcpAudit(userId, 8) : [];
  const mcpClients = userId ? await listConnectedClients(userId) : [];
  // Opened on the server and handed over as the address only. The token never
  // leaves: the screen gets its last four characters, from the settings row.
  const viewerId = userId ?? (await getSessionUserId());
  const address = viewerId ? await jiraBaseUrl(viewerId) : null;
  const tokenLast4 = data.settings?.jiraTokenLast4 ?? null;
  const jira = {
    address,
    tokenLast4,
    statusMap:
      viewerId && address && tokenLast4 ? await jiraStatusMap(viewerId) : null,
  };

  return (
    <SettingsView
      settings={data.settings}
      userName={displayName(data.user)}
      userEmail={data.user?.email ?? null}
      authEnabled={isAuthEnabled()}
      showSubscription={showSubscription}
      given={given}
      deletionBlock={deletionBlock}
      starter={starter}
      tags={releaseOrphans(data.tags, new Set(data.allProjectIds))}
      tagCounts={counts}
      calendarFeeds={data.calendarFeeds}
      // Public half of the VAPID pair, read at runtime and handed over as a
      // prop. See vapidPublicKey() for why it is not a NEXT_PUBLIC_ variable.
      pushPublicKey={vapidPublicKey()}
      mcpEndpoint={mcpEndpoint}
      sharePhones={viewerId ? await listPhones(viewerId) : []}
      mcpActivity={mcpActivity}
      mcpClients={mcpClients}
      jira={jira}
      stats={{ dayPct: 0, habitsLabel: "-", topStreak: 0 }}
    />
  );
}
