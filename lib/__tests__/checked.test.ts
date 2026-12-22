// A change to a stored row is checked before it is written. A row that does not
// read back stops every page that lists it, and in a shared project those are
// other people's pages.
import { describe, expect, it } from "vitest";
import { changesTo } from "@/lib/db/checked";
import { taskSchema, type TaskDoc } from "@/lib/schemas";

const change = changesTo<TaskDoc>(taskSchema);

describe("a change to a stored row", () => {
  it("keeps what it says, and says nothing about the rest", () => {
    expect(change({ title: "Oil the hinges", due: null })).toEqual({
      title: "Oil the hinges",
      due: null,
    });
    // The schema gives these a default, which would empty them.
    expect(change({ status: "done" })).not.toHaveProperty("description");
    expect(change({ status: "done" })).not.toHaveProperty("subtasks");
  });

  it("leaves a field alone when it came as undefined", () => {
    const kept = change({ title: undefined, priority: "low" });
    expect(Object.keys(kept)).toEqual(["priority"]);
  });

  it("never changes whose row it is, or which row", () => {
    const kept = change({ _id: "other", userId: "somebody", title: "Mine" });
    expect(kept).toEqual({ title: "Mine" });
  });

  it("drops a field no row has", () => {
    expect(change({ title: "a", $where: "1" } as Partial<TaskDoc>)).toEqual({
      title: "a",
    });
  });

  it("is refused when a value has another shape", () => {
    const wrong = [
      { title: 5 },
      { title: null },
      { due: { $ne: null } },
      { status: "later" },
      { tagIds: [null] },
      { subtasks: [{ id: "s1" }] },
      { order: Number.NaN },
    ];
    for (const patch of wrong) {
      expect(() => change(patch as never), JSON.stringify(patch)).toThrow();
    }
  });
});
