// Better Auth 1.7.0 to 1.7.2 found a password account by (issuer, accountId).
// Rows without an issuer were invisible to sign-in there, and the refusal was
// "User not found". 1.7.3 went back to (providerId, accountId), so this only
// matters when an image older than 1.7.3 is put back, which is what the
// backfill script is kept for.
//
// These pin the one predicate that decides which rows the backfill touches.
// The interesting part is not "absent" but the two spellings that are easy to
// forget: an explicit null and an empty string both failed the match exactly
// like absence did.
import { describe, expect, it } from "vitest";
import {
  CREDENTIAL_ISSUER,
  MISSING_ISSUER,
  UNMIGRATED_CREDENTIAL,
  needsIssuerBackfill,
} from "@/lib/auth/credential-issuer";

describe("credential issuer", () => {
  it("matches what Better Auth 1.7.1 wrote on sign-up", () => {
    // Verified against a real 1.7.1 sign-up against a real mongod.
    expect(CREDENTIAL_ISSUER).toBe("local:credential");
  });

  it("treats absent, null and blank as needing the backfill", () => {
    const base = { providerId: "credential" };
    expect(needsIssuerBackfill({ ...base })).toBe(true);
    expect(needsIssuerBackfill({ ...base, issuer: null })).toBe(true);
    expect(needsIssuerBackfill({ ...base, issuer: "" })).toBe(true);
  });

  it("leaves already-migrated rows alone", () => {
    expect(
      needsIssuerBackfill({ providerId: "credential", issuer: CREDENTIAL_ISSUER }),
    ).toBe(false);
  });

  it("never claims a non-credential account", () => {
    // OAuth identities live in a separate issuer namespace; guessing one for
    // them would write a value that is wrong in a way nobody can see.
    expect(needsIssuerBackfill({ providerId: "google" })).toBe(false);
    expect(needsIssuerBackfill({ providerId: "google", issuer: null })).toBe(false);
  });

  it("keeps the query filter and the predicate in agreement", () => {
    // The migration runs the filter in Mongo and the test runs the predicate
    // here; they are only useful if they describe the same set of rows.
    expect(UNMIGRATED_CREDENTIAL.providerId).toBe("credential");
    expect(UNMIGRATED_CREDENTIAL.$or).toEqual(MISSING_ISSUER.$or);
    expect(MISSING_ISSUER.$or).toEqual([
      { issuer: { $exists: false } },
      { issuer: null },
      { issuer: "" },
    ]);
  });
});
