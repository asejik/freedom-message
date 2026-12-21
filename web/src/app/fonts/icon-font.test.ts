import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The icon font is a subset that contains only the icons listed in material-symbols.json.
// `npm run icons` rebuilds the font from that list and records which icons it was built with.
const dir = join(process.cwd(), "src", "app", "fonts");
const listed: string[] = JSON.parse(readFileSync(join(dir, "material-symbols.json"), "utf8")).icons;

describe("self-hosted icon font", () => {
  it("was rebuilt after the last change to the icon list (run `npm run icons`)", () => {
    const builtWith = readFileSync(join(dir, "material-symbols-outlined.icons.txt"), "utf8").trim().split(/\r?\n/);
    expect(builtWith).toEqual(listed);
  });

  it("keeps the icon list alphabetical and without repeats, as Google's subsetting requires", () => {
    expect(listed).toEqual([...new Set(listed)].sort());
  });

  it("is a real woff2 file", () => {
    const font = readFileSync(join(dir, "material-symbols-outlined.woff2"));
    expect(font.subarray(0, 4).toString("latin1")).toBe("wOF2");
  });
});
