// ci: checks.3 order=130
// The offline inventory's build-time controls (plan-b8-offline r3.4 §2-§3; cases K2, K3): every LAZY path in exactly
// one item, no paths or hashes in the inventory, a library group no rule places refused, and a catalog over each cap
// refused.  Run on a built web/dist (its sw.js LAZY and DIGESTS) and on synthetic lists.
//
//   bun web/build.ts && node web/test-offline-inventory.mjs
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { OFFLINE_CAPS, itemOfGroup, itemCovers, checkStartCoverage, offlineInventory } from "./offline-inventory.mts";

let failures = 0;
const ok = (c, name) => (console.log((c ? "ok   " : "FAIL ") + name), c || failures++);
const refuses = (f, re) => { try { f(); return false; } catch (e) { return re.test(String(e)); } };
const here = new URL(".", import.meta.url).pathname;
const sw = readFileSync(join(here, "dist", "sw.js"), "utf8");
const literal = (name) => JSON.parse(new RegExp(`^const ${name} = (.*);$`, "m").exec(sw)[1]);
const LAZY = literal("LAZY"), DIGESTS = literal("DIGESTS");
const SHELL = literal("SHELL");
ok(LAZY.includes("sagebrush-plotly.js") && !SHELL.includes("sagebrush-plotly.js"), "Plotly is lazy and never installed as shell");
ok(["sagebrush-pdf.js", "sagebrush-pdf-worker.js", "sagebrush-pdf-cmaps.bin", "sagebrush-pdf-openjpeg.wasm", "sagebrush-pdf-jbig2.wasm"].every((f) => LAZY.includes(f) && !SHELL.includes(f) && DIGESTS[f]?.size > 0), "the PDF preview's chunk and worker are lazy, never installed as shell, and verified by their digests");
const invText = readFileSync(join(here, "dist", "offline-inventory.json"), "utf8"), inv = JSON.parse(invText);

const jit = LAZY.filter(f => /^lib\/mod-jit\.pre\.[0-9a-f]{16}\.json$/.test(f));
const broker = JSON.parse(readFileSync(join(here, "dist", "runner-fetch.json"), "utf8"));
ok(jit.length === 1 && !SHELL.includes(jit[0]) && DIGESTS[jit[0]]?.size > 0 && broker.files.includes(jit[0]),
  "one lazy JIT chunk in the offline and runner lists, outside the shell");

// K3: the built inventory partitions LAZY exactly, and names no path or hash
const CHUNK = /^lib\/([a-z0-9][a-z0-9-]*)\.(?:src|pre)\.[0-9a-f]{16}\.json$/;
const owner = (p) => {
  const hits = inv.items.filter((it) => it.rule === "engine" ? /^sagebrush-engine\.wasm/.test(p) : it.rule === "plotly" ? p === "sagebrush-plotly.js" : it.rule === "pdf" ? /^sagebrush-pdf[.-]/.test(p) : it.rule === "myst" ? p === "sagebrush-myst.js" : it.rule === "docs" ? /^docs-(index(-[a-z]+)?|upstream-[a-z]+)\.json$/.test(p) : it.rule === "tzdata" ? p.startsWith("lib/tzdata/") : (it.groups ?? []).includes(CHUNK.exec(p)?.[1]));
  return hits.map((it) => it.id);
};
const owners = LAZY.map(owner);
const widgets = LAZY.filter((p) => CHUNK.exec(p)?.[1] === "mod-ipywidgets");
ok(widgets.length === 2 && ["src", "pre"].every((kind) => widgets.some((p) => p.includes("." + kind + "."))) &&
  widgets.every((p) => owner(p)[0] === "scientific" && !SHELL.includes(p)) && !inv.items.some((it) => it.id === "ipywidgets"),
  "ipywidgets's two lazy files, in their own group, are the Scientific item's (as they were inside sci): " + JSON.stringify(widgets));
// (a browser that chose "keep everything downloaded" with Scientific Python before ipywidgets left sci: sw.js's keepUp
// fetches only the item ids it consented to, never a new one; those ids still cover the widgets, so they stay offline)
{
  const consented = ["python", "scientific", "modules"];
  const kept = LAZY.filter((_, i) => consented.includes(owners[i][0]));
  ok(widgets.every((p) => kept.includes(p)) && LAZY.filter((p) => CHUNK.exec(p)?.[1] === "sci").every((p) => kept.includes(p)),
    "a profile that consented to python, scientific and modules before the split still keeps sci and the widget files: " + JSON.stringify(widgets.map((p) => kept.includes(p))));
}
ok(owners.every((o) => o.length === 1), `K3: each of the ${LAZY.length} LAZY paths is in exactly one item (${owners.filter((o) => o.length !== 1).length} not)`);
const files = Object.fromEntries(inv.items.map((it) => [it.id, owners.filter((o) => o[0] === it.id).length]));
ok(inv.items.every((it) => it.files === files[it.id] && it.files > 0), "K3: each item's file count is its paths' count, and none is empty");
const stored = Object.fromEntries(inv.items.map((it) => [it.id, LAZY.filter((_, i) => owners[i][0] === it.id).reduce((t, p) => t + DIGESTS[p.split("?")[0]].size, 0)]));
ok(inv.items.every((it) => it.stored === stored[it.id]), "K3: each item's stored bytes are its files' DIGESTS sizes");
ok(inv.totals.files === LAZY.length && inv.totals.stored === Object.values(stored).reduce((a, b) => a + b, 0), "K3: the totals are the sums");
ok(!/lib\/|\.json|\?h=|[0-9a-f]{16}/.test(invText), "K3: the inventory names no path and no hash");
// (a Sage-layer module's own group is the Sage item's: Sage downloaded for offline use has finite-field matrices
// (mod-sage-ffmat, which the Sage start leaves to its first use) and curves over GF(p) without "Other Python modules")
const sageItem = inv.items.find((it) => it.id === "sage"), modulesItem = inv.items.find((it) => it.id === "modules");
ok(["mod-sage-ffmat", "mod-sage-ec-ff", "mod-sage-ffsub"].every((g) => sageItem?.groups.includes(g)), "the Sage item holds mod-sage-ffmat, mod-sage-ec-ff and mod-sage-ffsub: " + JSON.stringify(sageItem?.groups));
ok(!(modulesItem?.groups ?? []).some((g) => g.startsWith("mod-sage-")), "the modules item holds no mod-sage- group");

// Sprig, which no page can run (src/modes.ts), is online only (web/build.ts, ONLINE_ONLY): its files are built and
// fetchable, but nothing of it is in LAZY or DIGESTS, and the inventory has no item for it
const modes = /^export const MODE_NAMES = (\[.*\]) as const;$/m.exec(readFileSync(join(here, "..", "src", "modes.ts"), "utf8"))?.[1];
ok(broker.files.some((p) => /^lib\/sprig[.-]/.test(p)) && JSON.parse(modes).includes("r") && !JSON.parse(modes).includes("sprig"), "Sprig: its files are built, and it is no mode of a page (else it belongs in LAZY again): " + modes);
ok(![...LAZY, ...SHELL, ...Object.keys(DIGESTS)].some((p) => /^lib\/sprig[.-]/.test(p)) && !inv.items.some((it) => it.id === "sprig"), "Sprig: nothing of it is in the offline download, nor an item of the inventory");

// Hidden items (the coordinator's ruling on #847, Nov 8; the agents UI agent's three points): an item of a mode the page can't run is in
// the inventory, so every control above counts it, but hidden, and the service worker drops a hidden item where it
// loads the inventory, so it is never listed, in "download all", or named as a new item.  None is built now
const hidden = inv.items.filter((it) => it.hidden === true);
ok(hidden.length === 0, "hidden: no item of the built inventory: " + JSON.stringify(hidden.map((it) => it.id)));
{
  const ps = ["lib/sprig.src.0123456789abcdef.json", "lib/sprig-plot.src.0123456789abcdef.json", "lib/core.src.0123456789abcdef.json"];
  const one = offlineInventory(ps, new Map(ps.map((p) => [p, 5])), new Map(ps.map((p) => [p, 2])));
  const it = one.items.find((x) => x.hidden === true);
  ok(it?.id === "sprig" && JSON.stringify(it.groups) === '["sprig","sprig-plot"]' && one.items.filter((x) => x.hidden).length === 1 && one.totals.files === 3, "hidden: a mode's item marked so owns its groups, and the totals (and so the caps) count it: " + JSON.stringify(one.items));
}
// (R's item is shown, the page runs R, and owns every rill-* group)
const rItem = inv.items.find((it) => it.id === "rill");
ok(rItem && rItem.hidden !== true && rItem.groups.length > 0 && rItem.groups.every((g) => /^rill(-|$)/.test(g)), "R's item: shown, owning the rill groups: " + JSON.stringify(rItem));
ok(inv.totals.files === inv.items.reduce((t, it) => t + it.files, 0), "the totals (and so the caps) count every item");
ok(/const inventory = \(\) => \(invP \?\?= invGet\(\)[\s\S]{0,400}inv\.items = inv\.items\.filter\(\(it\) => it\.hidden !== true\);/.test(sw), "hidden: sw.js's inventory() drops hidden items as it loads the inventory");
ok((sw.match(/\binvGet\(\)\./g) ?? []).length === 1 && (sw.match(/\binvGet\(/g) ?? []).length === 2, "hidden: inventory() is the one reader of the inventory in sw.js (ids(\"all\"), the keep record's new list, fetch and remove all go through it)");
const visible = inv.items.filter((it) => it.hidden !== true);
const allPaths = LAZY.filter((_, i) => visible.some((it) => it.id === owners[i][0]));
ok(allPaths.length === LAZY.length && allPaths.some((p) => /^lib\/_?rill/.test(p)), `"download all" over the visible items fetches every LAZY path, R's among them (${allPaths.length} paths)`);

// K2: a group no rule places, and each cap exceeded, are refused by the build
ok(refuses(() => itemOfGroup("brand-new-group"), /belongs to no item/), "K2: a library group no rule places is refused");
ok(itemOfGroup("mod-sage-ffmat") === "sage" && itemOfGroup("mod-sage-ec-ff") === "sage" && itemOfGroup("mod-sagex") === "modules", "a mod-sage- group is the Sage item's; mod-sagex isn't one");
ok(itemOfGroup("core") === "python" && itemOfGroup("sci") === "scientific" && itemOfGroup("sage-x") === "sage" && itemOfGroup("pkg-foo") === "pkg-foo" && itemOfGroup("mod-bar") === "modules", "K2: the rules place the known groups");
const h = "0123456789abcdef";
const lazy = (n) => Array.from({ length: n }, (_, i) => `lib/core.src.${(h + i.toString(16)).slice(-16)}.json`);
const sizes = (ps, s) => new Map(ps.map((p) => [p, s]));
const build = (ps, s, t) => offlineInventory(ps, sizes(ps, s), sizes(ps, t));
ok(!refuses(() => build(lazy(OFFLINE_CAPS.files), 1, 1), /./), "K2: exactly the file cap passes");
ok(refuses(() => build(lazy(OFFLINE_CAPS.files + 1), 1, 1), /files >/), "K2: one file over the cap is refused");
{
  // (split into equal entries under the entry cap, so only the stored cap is at its boundary: the first count over the
  // fewest that divides the cap exactly; 92 MiB in 7 isn't whole bytes, in 8 it's 11.5 MiB each)
  let n = Math.ceil(OFFLINE_CAPS.stored / OFFLINE_CAPS.maxEntry) + 1;
  while (OFFLINE_CAPS.stored % n) n++;
  const each = OFFLINE_CAPS.stored / n;
  ok(Number.isInteger(each) && each < OFFLINE_CAPS.maxEntry && n <= OFFLINE_CAPS.files, `K2 (setup): ${n} entries of ${each} bytes`);
  ok(!refuses(() => build(lazy(n), each, 1), /./) && refuses(() => offlineInventory(lazy(n), new Map(lazy(n).map((p, i) => [p, each + (i === 0 ? 1 : 0)])), sizes(lazy(n), 1)), /stored bytes >/), "K2: the stored cap: exactly passes, 1 byte over is refused");
}
ok(!refuses(() => build(lazy(2), 1, OFFLINE_CAPS.transfer / 2), /./) && refuses(() => offlineInventory(lazy(2), sizes(lazy(2), 1), new Map(lazy(2).map((p, i) => [p, OFFLINE_CAPS.transfer / 2 + i]))), /transfer bytes >/), "K2: the transfer cap: exactly passes, 1 byte over is refused");
ok(!refuses(() => build(lazy(1), OFFLINE_CAPS.maxEntry, 1), /./) && refuses(() => build(lazy(1), OFFLINE_CAPS.maxEntry + 1, 1), /an entry of/), "K2: the largest-entry cap: exactly passes, 1 byte over is refused");
ok(refuses(() => offlineInventory(["lib/core.src.0123456789abcdef.json", "lib/core.src.0123456789abcdef.json"], sizes(["lib/core.src.0123456789abcdef.json"], 1), sizes(["lib/core.src.0123456789abcdef.json"], 1)), /twice/), "K2: a path listed twice is refused");
ok(refuses(() => build(["something/else.bin"], 1, 1), /belongs to no item/), "K2: a LAZY path of no item is refused");
// (the PDF preview's chunk and worker: one item of their own, "PDF previews", by its rule)
{
  const ps = ["sagebrush-pdf.js", "sagebrush-pdf-worker.js", "sagebrush-pdf-cmaps.bin", "sagebrush-pdf-openjpeg.wasm", "sagebrush-pdf-jbig2.wasm", "sagebrush-plotly.js"], pdf = build(ps, 5, 2).items.find((it) => it.id === "pdf");
  ok(pdf?.kind === "pdf" && pdf.rule === "pdf" && pdf.title === "PDF previews" && pdf.files === 5 && pdf.stored === 25 && !pdf.groups, "the PDF rule: its chunk, worker and data, one item: " + JSON.stringify(pdf));
}
ok(inv.items.find((it) => it.id === "pdf")?.files === 5, "the built inventory's PDF previews item holds the chunk, its worker and its data");
// (a mode's start fetches only groups its item holds or needs: what each item covers, and the build's check refusing a
// start that fetches another's group, naming the mode, the group and its item)
ok(itemCovers("sage", "sage") && itemCovers("sage", "python") && itemCovers("sage", "modules") && itemCovers("magma", "sage") && itemCovers("matlab", "scientific"),
  "an item covers itself and what it needs");
ok(!itemCovers("sage", "matlab") && !itemCovers("rill", "sage") && !itemCovers("python", "modules") && !itemCovers("matlab", "sage") && !itemCovers("nope", "python"),
  "an item covers nothing else: sage not matlab, rill not sage, python not modules, matlab not sage, an unknown item nothing");
ok(!refuses(() => checkStartCoverage({ matlab: ["core", "sci", "matlab", "mod-scipy"], magma: ["core", "sage", "magma-x", "mod-y"] }), /./),
  "a start that fetches only its own, its needs' and the modules' groups passes");
// (a package's group is an item of its own, which no mode's item needs: a start that fetched one would be refused)
ok(refuses(() => checkStartCoverage({ matlab: ["core", "matlab", "pkg-scipy-io"] }), /matlab's start fetches pkg-scipy-io, whose item pkg-scipy-io/),
  "a start that fetches a package's group is refused (each package is an item of its own)");
ok(refuses(() => checkStartCoverage({ sage: ["core", "sage", "matlab"] }), /sage's start fetches matlab, whose item matlab the sage item neither holds nor needs/),
  "a start that fetches another mode's group is refused, naming the mode, the group and its item");
ok(refuses(() => checkStartCoverage({ rill: ["core", "rill-a", "sage-ec"] }), /rill's start fetches sage-ec, whose item sage/),
  "...and rill's start fetching a sage group too");
console.log(failures ? `${failures} failure(s)` : "offline inventory: all controls pass");
process.exit(failures ? 1 : 0);
