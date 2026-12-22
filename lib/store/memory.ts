import type { SeedData } from "@/lib/seed";
import { createSeedData } from "@/lib/seed";
import { oid } from "@/lib/date";
import type {
  AccountLinkDoc,
  ProjectInviteDoc,
  ProjectMemberDoc,
} from "@/lib/schemas";

export type MemoryStore = SeedData & {
  seeded: boolean;
  /** Who is in whose project. Never seeded: a sample account shares nothing. */
  projectMembers: ProjectMemberDoc[];
  projectInvites: ProjectInviteDoc[];
  /** The ways into accounts that were given. */
  accountLinks: AccountLinkDoc[];
};

const globalForStore = globalThis as unknown as {
  __pummaStore?: MemoryStore;
};

const SEED_USER_ID = "seed-user-alex";

function freshStore(): MemoryStore {
  return {
    ...createSeedData(SEED_USER_ID),
    projectMembers: [],
    projectInvites: [],
    accountLinks: [],
    seeded: true,
  };
}

export function getStore(): MemoryStore {
  globalForStore.__pummaStore ??= freshStore();
  return globalForStore.__pummaStore;
}

export function resetStore(): MemoryStore {
  globalForStore.__pummaStore = freshStore();
  return globalForStore.__pummaStore;
}

export function getCurrentUserId(): string {
  return SEED_USER_ID;
}

export function newId(): string {
  return oid();
}
