// Notes folders live on their tags: what the folder actions refuse, and what keeps a folder's tag alive.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(),
}));

import { putTagsInFolderAction } from "@/lib/actions/note-folders";
import { cleanUnusedTagsAction, restoreTagsAction } from "@/lib/actions/tags";
import { ensureLifeTags, insertTag } from "@/lib/db/memory/tags";
import { getCurrentUserId, getStore, resetStore } from "@/lib/store/memory";

const userId = getCurrentUserId();
const COLOR = "oklch(0.6 0.13 155)";

const tag = async (name: string) =>
  (await insertTag(userId, name, { projectId: null, isProjectPrimary: false, color: COLOR }))!;

const stored = (id: string) => getStore().tags.find((t) => t._id === id);

describe("notes folders", () => {
  beforeEach(async () => {
    resetStore();
    await ensureLifeTags(userId);
  });

  it("keeps a tag that sits in a folder through Clean unused tags, though no note carries it", async () => {
    const ideas = await tag("ideas");
    const stray = await tag("stray");
    await putTagsInFolderAction({ name: "Brain", tagIds: [ideas.id] });

    const res = await cleanUnusedTagsAction();

    expect(res.ok && res.data?.names).toEqual(["stray"]);
    expect(stored(ideas.id)?.folder).toBe("Brain");
    expect(stored(stray.id)).toBeUndefined();
  });

  it("brings a restored tag back into its folder", async () => {
    const ideas = await tag("ideas");
    await putTagsInFolderAction({ name: "Brain", tagIds: [ideas.id] });
    // What an Undo hands back: the tag as it was stored, folder included.
    const snapshot = [{ ...stored(ideas.id)! }];
    getStore().tags = getStore().tags.filter((t) => t._id !== ideas.id);

    await restoreTagsAction(snapshot);

    expect(stored(ideas.id)?.folder).toBe("Brain");
  });

  it("refuses a new folder whose name is taken, and adds to it when asked from a folder", async () => {
    const ideas = await tag("ideas");
    const lore = await tag("lore");
    await putTagsInFolderAction({ name: "Brain", tagIds: [ideas.id] });

    const fresh = await putTagsInFolderAction({ name: "brain", tagIds: [lore.id], fresh: true });
    expect(fresh.ok).toBe(false);
    expect(stored(lore.id)?.folder ?? null).toBeNull();

    const added = await putTagsInFolderAction({ name: "brain", tagIds: [lore.id] });
    expect(added.ok && added.data?.name).toBe("Brain");
    expect(stored(lore.id)?.folder).toBe("Brain");
  });

  it("never puts personal or work in a folder", async () => {
    const personal = getStore().tags.find((t) => t.userId === userId && t.name === "personal")!;

    const res = await putTagsInFolderAction({ name: "Life", tagIds: [personal._id] });

    expect(res.ok).toBe(false);
    expect(stored(personal._id)?.folder ?? null).toBeNull();
  });
});
