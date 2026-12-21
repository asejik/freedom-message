// Rebuilds the self-hosted Material Symbols icon font from src/app/fonts/material-symbols.json.
// Run `npm run icons` after adding an icon name to that list (keep it alphabetical), then commit
// the three files in src/app/fonts/. Google subsets the font to just these icons (~12 KB).
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const fontsDir = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "app", "fonts");
const { icons } = JSON.parse(readFileSync(join(fontsDir, "material-symbols.json"), "utf8"));
if (!Array.isArray(icons) || icons.length === 0) throw new Error("material-symbols.json has no icons");
if (icons.join() !== [...new Set(icons)].sort().join()) throw new Error("Keep the icon list alphabetical, without repeats");

// A modern browser user agent makes Google answer with a woff2 font
const userAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
const cssUrl = "https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:wght,FILL@100..700,0..1" +
  `&icon_names=${icons.join(",")}&display=block`;

const cssResponse = await fetch(cssUrl, { headers: { "User-Agent": userAgent } });
if (!cssResponse.ok) throw new Error(`Google Fonts stylesheet: HTTP ${cssResponse.status}`);
const fontUrl = (await cssResponse.text()).match(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)\s*format\('woff2'\)/)?.[1];
if (!fontUrl) throw new Error("No woff2 font found in Google's stylesheet");

const fontResponse = await fetch(fontUrl, { headers: { "User-Agent": userAgent } });
if (!fontResponse.ok) throw new Error(`Font download: HTTP ${fontResponse.status}`);
const font = Buffer.from(await fontResponse.arrayBuffer());
if (font.subarray(0, 4).toString("latin1") !== "wOF2") throw new Error("Download is not a woff2 font");

writeFileSync(join(fontsDir, "material-symbols-outlined.woff2"), font);
writeFileSync(join(fontsDir, "material-symbols-outlined.built.json"), JSON.stringify({ builtWith: icons }, null, 2) + "\n");
console.log(`Icon font rebuilt: ${icons.length} icons, ${(font.length / 1024).toFixed(1)} KB`);
