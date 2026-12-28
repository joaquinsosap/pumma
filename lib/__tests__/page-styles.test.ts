// Typing anywhere stays quick: no style makes the browser search the whole page on each letter.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..", "..");

function styleSheets(dir: string): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return styleSheets(path);
    return e.name.endsWith(".css") ? [path] : [];
  });
}

const wholePage = /(?:^|[\s,}>~+])(?::root|html|body|main|\.app-frame|\.app-shell|\.app-page)[^\s,{>~+]*:has\([^{]*/gm;

describe("the styles of the app", () => {
  const sheets = [...styleSheets("app"), ...styleSheets("components")];

  it("are all looked at", () => {
    expect(sheets).toContain(join("app", "globals.css"));
    expect(sheets).toContain(join("components", "projects", "map", "map.css"));
  });

  it.each(sheets)("in %s never look through the whole page", (path) => {
    const css = readFileSync(join(root, path), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(css.match(wholePage) ?? []).toEqual([]);
  });

  it("would be caught if one did", () => {
    expect(".app-frame:not(:has(.daily-page)) .x {".match(wholePage)).toHaveLength(1);
    expect("body:has(.map-page) .x {".match(wholePage)).toHaveLength(1);
    expect(".omni-box:has(.x) {".match(wholePage)).toBeNull();
  });
});
