// ci: checks.3 order=156 runner=bun
// File → Open file's Notebooks filter (issue #6089): the desktop app's (app/src-tauri/src/disk.rs file_open_dialog)
// and a phone's (web/open-filters.ts, for the dialog plugin's open in web/index.html) list every extension File → Import
// accepts (but a replay bundle, which Open doesn't read), R in both cases (R scripts are .R as often as .r, and GTK's
// filters are case-sensitive), so neither list falls behind Import again. On Android no filter at all: the plugin
// turns extensions into MIME types through Android's table, which knows none of .ipynb, .sage, .m, .R or .r (PR #7734's
// review), so a filter there hides the very files it lists.
//
//   bun web/test-open-filters.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { OPEN_EXTENSIONS, phoneOpenFilters } from "./open-filters.ts";

const root = join(import.meta.dirname, "..");
const rs = readFileSync(join(root, "app", "src-tauri", "src", "disk.rs"), "utf8");
const html = readFileSync(join(root, "web", "index.html"), "utf8");
let n = 0;

// Import's accept: the input's attribute and the menu's, the same
const accepts = [...html.matchAll(/accept(?:="|\s*=\s*ws \? "" : ")(\.[^"]*)"/g)].map((m) => m[1]);
assert.equal(accepts.length, 2, "Import's two accept strings found");
assert.equal(accepts[0], accepts[1], "the input's accept and the menu's agree");
const imported = accepts[0].split(",").map((e) => e.slice(1).toLowerCase()).filter((e) => e !== "sbreplay");

const desktop = rs.match(/add_filter\("Notebooks", &(\[[^\]]*\])\)/);
assert.ok(desktop, "disk.rs's Notebooks filter found");
for (const [who, exts] of [["desktop", JSON.parse(desktop[1])], ["phone", OPEN_EXTENSIONS]]) {
  for (const e of imported) assert.ok(exts.includes(e), `${who}: Open lists .${e}, which Import accepts`), n++;
  for (const e of ["R", "r"]) assert.ok(exts.includes(e), `${who}: Open lists .${e} (an R script)`), n++;
  assert.ok(!exts.includes("sbreplay"), `${who}: no replay bundle`), n++;
}
assert.deepEqual(JSON.parse(desktop[1]), OPEN_EXTENSIONS, "the desktop's and the phone's lists agree"), n++;

// the page's phone dialog takes its filters from phoneOpenFilters, not a list of its own
assert.match(html, /TAURI\.dialog\.open\(\{ multiple: false, filters: phoneOpenFilters\(\) \}\)/, "index.html's phone Open uses phoneOpenFilters"), n++;
assert.ok(!/name: "Notebooks", extensions: \[/.test(html), "index.html keeps no Notebooks list of its own"), n++;

// per phone: iOS (and an iPad, which says Macintosh) filters on the list; Android on nothing
const IOS = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
const IPAD = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36";
for (const ua of [IOS, IPAD]) assert.deepEqual(phoneOpenFilters(ua), [{ name: "Notebooks", extensions: OPEN_EXTENSIONS }], `iOS filters: ${ua}`), n++;
assert.deepEqual(phoneOpenFilters(ANDROID), [], "Android: no filter (every file selectable)"), n++;
console.log(`test-open-filters: ${n} checks passed`);
