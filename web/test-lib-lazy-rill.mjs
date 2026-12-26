// ci: web-browser/board-unit.2 order=133 runner=bun
// What an import of one of Rill's parts (lib/_rill/parts/<part>/, a group rill-<part>: web/lib-chunks.mts) says when its
// files can't be fetched (web/lib-lazy.ts missing()): offline, it names the offline item R, which has every such group,
// and the page is told, to offer the download; a part that is online only (web/build.ts, ONLINE_ONLY; the manifest's
// onlineOnly) is in no item, so its functions say that they need a connection and nothing is offered; online, both say
// what couldn't be fetched, and never "offline".
//   bun web/test-lib-lazy-rill.mjs
import { libChunks } from "./lib-chunks.mts";
import { itemOfGroup } from "./offline-inventory.mts";

let fails = 0, checks = 0;
const ok = (c, what) => { checks++; if (!c) { fails++; console.log("FAIL " + what); } else console.log("ok   " + what); };
const { manifest } = libChunks({ "core.py": "", "_rill/parts/dist_t/joined.py": "J = 1\n", "_rill/parts/plots/joined.py": "P = 1\n" }, { py: { build: "b", modules: {} } }, "b");
const items = Object.fromEntries(Object.keys(manifest.chunks).map((g) => [g, itemOfGroup(g)]));

let n = 0;
/** What reading the file says, and what the page is told, with this manifest and connection */
async function read(path, more, onLine) {
  const g = globalThis;
  g.__SB_LIB__ = { ...manifest, ...more };
  g.__SB_BASE__ = "http://x/";
  g.__SAGEBRUSH_FETCH_SYNC__ = () => { throw Object.assign(new Error("HTTP 503"), { status: 503 }); };
  Object.defineProperty(g, "navigator", { value: { onLine }, configurable: true });
  const m = await import("./lib-lazy.ts?rill=" + ++n);
  const told = [];
  m.onOfflineMissing((x) => told.push(x));
  let said = "";
  try { void g.__PYJS_LIB__[path]; } catch (e) { said = String(e.message); }
  return { said, told };
}
const PART = "_rill/parts/dist_t/joined.py", ONLINE = "_rill/parts/plots/joined.py";
const more = { items, onlineOnly: ["rill-plots"] };
const NEEDS = "This function needs a connection: this part of R isn't kept for offline use.";

let r = await read(PART, more, false);
ok(r.said === "The R library (rill-dist-t) is not on this device and this device is offline. Storage → Offline lists what is downloaded", "offline, a part's import names the item R: " + r.said);
ok(r.told.length === 1 && r.told[0].item === "rill" && r.told[0].code === "SB_OFFLINE_MISSING", "...and the page is told which item to offer: " + JSON.stringify(r.told));
r = await read(PART, { onlineOnly: ["rill-plots"] }, false);
ok(r.said.startsWith("The R library (rill-dist-t) ") && r.told[0]?.item === "rill", "...also without the manifest's items: " + r.said);
r = await read(ONLINE, more, false);
ok(r.said === NEEDS, "offline, a part that is online only says that it needs a connection: " + r.said);
ok(r.told.length === 0, "...and no download is offered: " + JSON.stringify(r.told));
r = await read(ONLINE, { items }, false);
ok(r.said.startsWith("The R library (rill-plots) "), "a build with no online-only part has no such sentence: " + r.said);
for (const p of [PART, ONLINE]) {
  r = await read(p, more, true);
  ok(r.said.startsWith("Could not fetch the Python library's rill-") && r.said.includes("HTTP 503") && !/offline|connection/.test(r.said) && r.told[0]?.code === "SB_FETCH_FAILED", `online, ${p}: what couldn't be fetched, never "offline": ` + r.said);
}
console.log(`${checks - fails}/${checks} checks passed`);
if (fails) process.exit(1);
