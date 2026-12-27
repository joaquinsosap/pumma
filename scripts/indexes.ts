/**
 * Create the recommended indexes for the MongoDB backend.
 * Safe to re-run: createIndex is idempotent for identical specs.
 *
 *   npm run db:indexes
 */
import { Db, MongoClient } from "mongodb";
import { loadScriptEnv } from "./_env";

/** Drop an index if it exists; say so, and never fail the run if it doesn't. */
async function dropIfPresent(db: Db, collection: string, index: string) {
  try {
    await db.collection(collection).dropIndex(index);
    console.log(`  dropped ${collection}.${index}`);
  } catch {
    // IndexNotFound, or the collection doesn't exist yet. Both fine.
  }
}

async function main() {
  loadScriptEnv();
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not set (check .env.local).");
  const dbName = process.env.MONGODB_DB ?? "puma";

  const client = new MongoClient(uri);
  await client.connect();
  try {
    const db = client.db(dbName);

    await db.collection("tasks").createIndexes([
      { key: { userId: 1, due: 1 } },
      { key: { userId: 1, status: 1 } },
      { key: { projectId: 1 } },
      // listTasks sorts by { createdAt: -1, order: 1 }. Without this the
      // planner picks one of the above and then sorts in memory, which is
      // free at a hundred tasks and is not at ten thousand.
      { key: { userId: 1, createdAt: -1, order: 1 } },
    ]);
    await db
      .collection("habitEntries")
      .createIndex({ userId: 1, habitId: 1, date: 1 }, { unique: true });
    await db.collection("habits").createIndex({ userId: 1 });
    await db.collection("goals").createIndex({ userId: 1, category: 1, order: 1 });
    // listNotes filters on userId and sorts by createdAt desc. Without this,
    // every notes read (and the shared page loader, which pulls notes on
    // every route) is a full collection scan followed by an in-memory sort —
    // the one collection here that had no userId index at all.
    await db
      .collection("notes")
      .createIndex({ userId: 1, createdAt: -1 });
    // Tag names are encrypted, and every write produces different bytes — a
    // unique index on the name would constrain nothing. `nameKey` is the
    // deterministic stand-in that carries the constraint instead. Partial, so
    // rows not yet backfilled don't all collide on a missing field.
    await db
      .collection("tags")
      .createIndex(
        { userId: 1, nameKey: 1 },
        { unique: true, partialFilterExpression: { nameKey: { $exists: true } } }
      );
    await dropIfPresent(db, "tags", "userId_1_name_1");
    // The text index on note content was never queried — nothing in lib/ uses
    // $text — and it cannot work against ciphertext. Search is a client-side
    // filter over already-loaded notes.
    await dropIfPresent(db, "notes", "title_text_body_text");
    // Every collection the shared page loader reads needs a userId index, or
    // the read is a full scan of everyone's rows. These four had none at all:
    // correct output, and a cost that grows with the whole table rather than
    // with one account.
    await db.collection("projects").createIndex({ userId: 1, createdAt: -1 });
    await db.collection("agenda").createIndex({ userId: 1 });
    await db.collection("calendarFeeds").createIndex({ userId: 1 });
    // externalEvents is read whole for the agenda and by date for the invite
    // bodies of the day on screen — see listExternalEventBodies.
    await db.collection("externalEvents").createIndex({ userId: 1, date: 1 });
    // The unique index on tags is partial (it carries the nameKey
    // constraint), and a partial index cannot serve a plain { userId } lookup.
    // listTags was scanning the collection on every page load because of it.
    await db.collection("tags").createIndex({ userId: 1, order: 1 });
    await db.collection("settings").createIndex({ userId: 1 }, { unique: true });
    await db
      .collection("lifeWeeks")
      .createIndex({ userId: 1, weekStart: 1 }, { unique: true });
    await db
      .collection("lifeDays")
      .createIndex({ userId: 1, date: 1 }, { unique: true });
    // One review per person and day. The second is for the clock, which asks
    // who had PUMMA open lately whoever they are.
    await db
      .collection("dailyReviews")
      .createIndex({ userId: 1, date: 1 }, { unique: true });
    await db.collection("dailyReviews").createIndex({ date: 1 });
    // What a helper offers to build. The badge counts the ones that wait on every page.
    await db.collection("improvements").createIndex({ userId: 1, state: 1 });
    await db.collection("improvementPictures").createIndex({ userId: 1 });

    // Shared projects. "What did I join" and "who is in mine" are both asked on
    // every page and again and again by an open one, so both need an index.
    await db
      .collection("projectMembers")
      .createIndexes([
        { key: { userId: 1 } },
        { key: { ownerId: 1, projectId: 1 } },
      ]);
    // A link is looked up by its fingerprint alone.
    await db
      .collection("projectInvites")
      .createIndex({ tokenHash: 1 }, { unique: true });
    await db.collection("projectInvites").createIndex({ userId: 1 });

    // A phone's code is looked up by its fingerprint alone.
    await db
      .collection("shareKeys")
      .createIndex({ tokenHash: 1 }, { unique: true });
    await db.collection("shareKeys").createIndex({ userId: 1 });

    // Billing + demo (landing/payments feature)
    await db
      .collection("subscriptions")
      .createIndex({ userId: 1 }, { unique: true });
    // Processed webhook ids only matter within the provider's retry window.
    await db
      .collection("webhookEvents")
      .createIndex({ receivedAt: 1 }, { expireAfterSeconds: 30 * 86_400 });
    // Demo/register rate-limit counters self-expire.
    await db
      .collection("rateLimits")
      .createIndex({ createdAt: 1 }, { expireAfterSeconds: 2 * 86_400 });
    await db.collection("users").createIndex({ isDemo: 1, demoExpiresAt: 1 });

    // MCP. The audit trail is read newest-first per account, so it wants the
    // compound index; ninety days is long enough to answer "what did that
    // thing do last quarter" and short enough not to accumulate forever.
    await db.collection("mcpAudit").createIndex({ userId: 1, at: -1 });
    await db
      .collection("mcpAudit")
      .createIndex({ at: 1 }, { expireAfterSeconds: 90 * 86_400 });
    // One rate-limit bucket per user, per client, per minute. Without the TTL
    // these rows are never read again and never deleted.
    await db.collection("mcpRate").createIndex({ key: 1 }, { unique: true });
    await db
      .collection("mcpRate")
      .createIndex({ at: 1 }, { expireAfterSeconds: 3600 });
    // Delete-confirmation handles. Unique so one cannot be issued twice, and
    // expiring so an unredeemed one stops being redeemable rather than
    // sitting there indefinitely waiting to authorise a delete.
    await db.collection("mcpConfirm").createIndex({ handle: 1 }, { unique: true });
    await db
      .collection("mcpConfirm")
      .createIndex({ at: 1 }, { expireAfterSeconds: 900 });

    console.log(`Indexes created on "${dbName}".`);
  } finally {
    await client.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
