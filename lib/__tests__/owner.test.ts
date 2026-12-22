// Who may give accounts away. Everybody else gets no list and no button, and a
// call made by hand gets a refusal.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({
  user: null as { id: string; email: string | null } | null,
}));
vi.mock("@/lib/auth/session", () => ({
  getSessionUser: async () => session.user,
  getSessionUserNow: async () => session.user,
}));
vi.mock("@/lib/db/users", () => ({ getUser: vi.fn() }));
vi.mock("@/lib/db/subscriptions", () => ({ getSubscriptionByUserId: vi.fn() }));

import { getOwner, getOwnerNow } from "@/lib/auth/owner";

const as = (email: string | null) => {
  session.user = { id: "u1", email };
};
/** The page and the change have to agree. */
const both = async () => {
  const [page, change] = [await getOwner(), await getOwnerNow()];
  expect(page).toEqual(change);
  return change;
};

beforeEach(() => {
  process.env.BILLING_ENABLED = "1";
  process.env.OWNER_EMAILS = "owner@example.com, Second@Example.com";
});
afterEach(() => {
  delete process.env.BILLING_ENABLED;
  delete process.env.OWNER_EMAILS;
  session.user = null;
});

describe("the owner", () => {
  it("is whoever signed in with an address on the list, however it is cased", async () => {
    as("Owner@Example.com");
    expect(await both()).toEqual({ id: "u1", email: "owner@example.com" });
    as("second@example.com");
    expect(await both()).toEqual({ id: "u1", email: "second@example.com" });
  });

  it.each([
    "ana@example.com",
    "owner@example.com.evil.org",
    "xowner@example.com",
    "owner@example.co",
    "owner@example.com,second@example.com",
    "оwner@example.com",
    "",
    null,
  ])("is not %s", async (email) => {
    as(email);
    expect(await both()).toBeNull();
  });

  it("is nobody while signed out", async () => {
    expect(await both()).toBeNull();
  });

  it("is nobody where billing is off, though everybody there has the whole app", async () => {
    as("owner@example.com");
    process.env.BILLING_ENABLED = "0";
    expect(await both()).toBeNull();
  });

  it("is nobody where the list is empty", async () => {
    as("owner@example.com");
    process.env.OWNER_EMAILS = " , ";
    expect(await both()).toBeNull();
    as("");
    expect(await both()).toBeNull();
  });
});
