import { describe, expect, it } from "vitest";
import {
  allFolded,
  foldOrOpenAll,
  openForTask,
  readFolded,
  rowsShown,
  toggleFold,
  type FoldGroup,
} from "@/lib/task-folding";

const groups: FoldGroup[] = [
  { id: "site", items: [{ id: "t1" }, { id: "t2" }] },
  { id: "home", items: [{ id: "t3" }] },
  { id: "empty", items: [] },
];

describe("what was kept on the device", () => {
  it("comes back as it was", () => {
    expect([...readFolded('["site","home"]')]).toEqual(["site", "home"]);
  });

  it("starts with every group open when missing, broken or not a list", () => {
    for (const raw of [null, "", "{oops", '"site"', "7", "null"])
      expect(readFolded(raw).size).toBe(0);
  });

  it("drops anything that is not an id", () => {
    expect([...readFolded('["site",3,null]')]).toEqual(["site"]);
  });
});

describe("folding", () => {
  it("folds an open group, opens a folded one, and leaves the given set alone", () => {
    const before = new Set(["home"]);
    expect([...toggleFold(before, "site")]).toEqual(["home", "site"]);
    expect([...toggleFold(before, "home")]).toEqual([]);
    expect([...before]).toEqual(["home"]);
  });

  it("folds the rest when some are folded, and opens all when all are", () => {
    const all = foldOrOpenAll(new Set(["home"]), groups);
    expect(allFolded(all, groups)).toBe(true);
    expect(foldOrOpenAll(all, groups).size).toBe(0);
  });

  it("leaves groups that are not on screen as they were", () => {
    const folded = foldOrOpenAll(new Set(["a-tag"]), groups);
    expect(folded.has("a-tag")).toBe(true);
    expect([...foldOrOpenAll(folded, groups)]).toEqual(["a-tag"]);
  });

  it("does not call an empty screen folded", () => {
    expect(allFolded(new Set(["site"]), [])).toBe(false);
  });
});

describe("an open task", () => {
  it("opens the group it sits in and no other", () => {
    expect([...openForTask(new Set(["site", "home"]), groups, "t3")]).toEqual([
      "site",
    ]);
  });

  it("changes nothing when its row already shows, or when it is in no group", () => {
    const folded = new Set(["home"]);
    expect(openForTask(folded, groups, "t1")).toBe(folded);
    expect(openForTask(folded, groups, "gone")).toBe(folded);
  });

  it("needs one open group when it wears several tags", () => {
    const tagged: FoldGroup[] = [
      { id: "work", items: [{ id: "t1" }] },
      { id: "idea", items: [{ id: "t1" }] },
    ];
    const half = new Set(["work"]);
    expect(openForTask(half, tagged, "t1")).toBe(half);
    expect([...openForTask(new Set(["work", "idea"]), tagged, "t1")]).toEqual([
      "idea",
    ]);
  });
});

describe("the rows a range can cover", () => {
  it("skips what is folded away", () => {
    expect(rowsShown(new Set(["site"]), groups)).toEqual(["t3"]);
    expect(rowsShown(new Set(), groups)).toEqual(["t1", "t2", "t3"]);
  });

  it("counts a group that cannot fold", () => {
    expect(rowsShown(new Set(["site"]), [{ items: [{ id: "t9" }] }])).toEqual([
      "t9",
    ]);
  });
});
