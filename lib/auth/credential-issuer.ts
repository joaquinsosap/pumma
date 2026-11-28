/**
 * One definition of "this credential account has no `issuer`".
 *
 * Only Better Auth 1.7.0 to 1.7.2 need the field: they find a password account
 * by `(issuer, accountId)`. 1.7.3 went back to `(providerId, accountId)` and
 * stopped writing it, so accounts made since have none. That is harmless on
 * 1.7.3 and later, and it is why the boot warning about it was removed. It
 * matters again only if an image older than 1.7.3 is put back: run
 * `npm run db:migrate-auth-issuer` before it serves traffic.
 *
 * The migration and the test share this so they agree on which rows count.
 * No "server-only": the migration runs under tsx rather than Next.
 */

/**
 * The issuer Better Auth 1.7.0 to 1.7.2 wrote for email/password accounts,
 * read off a real 1.7.1 sign-up. Written out because 1.7.3 dropped the helper
 * that produced it.
 */
export const CREDENTIAL_ISSUER = "local:credential";

/**
 * Absent, null and empty all fail the sign-in match, so all three count.
 *
 * Left mutable rather than `as const`: these go straight into the driver's
 * `Filter<Document>`, which will not take a readonly `$or`.
 */
export const MISSING_ISSUER = {
  $or: [{ issuer: { $exists: false } }, { issuer: null }, { issuer: "" }],
};

/** Credential rows that sign-in can no longer find. */
export const UNMIGRATED_CREDENTIAL = {
  providerId: "credential",
  ...MISSING_ISSUER,
};

/** Whether one account row still needs the backfill. */
export function needsIssuerBackfill(row: {
  providerId?: unknown;
  issuer?: unknown;
}): boolean {
  if (row.providerId !== "credential") return false;
  return row.issuer === undefined || row.issuer === null || row.issuer === "";
}
