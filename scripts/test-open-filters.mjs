// ci: checks.3 order=63
// File → Open file's Notebooks filter (issue #6089): the desktop app's (app/src-tauri/src/disk.rs file_open_dialog)
// and a phone's (web/index.html, the dialog plugin's) list every extension File → Import accepts (but a replay
// bundle, which Open doesn't read), each in both cases where a case differs in use (R scripts are .R as often as .r,
// and GTK's filters are case-sensitive), so neither list falls behind Import again.
//
//   node scripts/test-open-filters.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const rs = readFileSync(join(root, "app", "src-tauri", "src", "disk.rs"), "utf8");
const html = readFileSync(join(root, "web", "index.html"), "utf8");
const list = (s) => JSON.parse(s.replace(/^&/, ""));

// Import's accept: the input's attribute and the menu's, the same
const accepts = [...html.matchAll(/accept(?:="|\s*=\s*ws \? "" : ")(\.[^"]*)"/g)].map((m) => m[1]);
assert.equal(accepts.length, 2, "Import's two accept strings found");
assert.equal(accepts[0], accepts[1], "the input's accept and the menu's agree");
const imported = accepts[0].split(",").map((e) => e.slice(1).toLowerCase()).filter((e) => e !== "sbreplay");

const desktop = rs.match(/add_filter\("Notebooks", (&\[[^\]]*\])\)/);
const phone = html.match(/filters: \[\{ name: "Notebooks", extensions: (\[[^\]]*\]) \}\]/);
assert.ok(desktop, "disk.rs's Notebooks filter found");
assert.ok(phone, "index.html's Notebooks filter found");
let n = 0;
for (const [who, exts] of [["desktop", list(desktop[1])], ["phone", list(phone[1])]]) {
  for (const e of imported) assert.ok(exts.includes(e), `${who}: Open lists .${e}, which Import accepts`), n++;
  for (const e of ["R", "r"]) assert.ok(exts.includes(e), `${who}: Open lists .${e} (an R script)`), n++;
  assert.ok(!exts.includes("sbreplay"), `${who}: no replay bundle`), n++;
}
assert.deepEqual(list(desktop[1]), list(phone[1]), "the desktop's and the phone's lists agree"), n++;
console.log(`test-open-filters: ${n} checks passed`);
