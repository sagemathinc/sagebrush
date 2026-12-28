// ci: web-sync.11 order=52 runner=bun
// The page "Licenses and source: Linux in a tab" (web/docs/linux-in-a-tab-licenses.md) names what the Linux origin serves
// today: a new version there needs its own source, and for Debian its own packages, on that page first.
//   bun web/cloud/site/test-linux-licenses.mjs
import { readFileSync } from "node:fs";
import { FRAME_ASSETS, UK3 } from "../linux/src/assets.ts";

let failures = 0;
const ok = (c, msg) => { console.log((c ? "ok   " : "FAIL ") + msg); if (!c) failures++; };
const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const md = src("../../docs/linux-in-a-tab-licenses.md"), paths = Object.keys(FRAME_ASSETS);
const one = (re) => { const all = new Set(paths.map((p) => re.exec(p)?.[1]).filter(Boolean)); return all.size === 1 ? [...all][0] : `${all.size} of them`; };
const names = { unkernel: UK3.replace("unkernel-", ""), Debian: one(/^(debian-.+)\.erofs$/), Claude: one(/^agents\/claude-([\d.]+)-linux/), Codex: one(/^agents\/codex-([\d.]+)-linux/), xterm: one(/^xterm-([\d.]+)\//), addon: one(/^xterm-addon-web-links-([\d.]+)\//) };
const wants = [`| unkernel | ${names.unkernel} |`, `(image ${names.Debian})`, `| Claude Code | ${names.Claude} |`, `| Codex | ${names.Codex} |`, `xterm.js/tree/${names.xterm})`, `addon ${names.addon}`];
ok(wants.every((w) => md.includes(w)), "the page names the versions served: " + JSON.stringify(names) + "; missing: " + JSON.stringify(wants.filter((w) => !md.includes(w))));
const known = /^(unkernel|debian|agents\/claude|agents\/codex|xterm|xterm-addon-web-links)-/;
ok(paths.every((p) => known.test(p)), "...and nothing is served that it doesn't speak of: " + paths.filter((p) => !known.test(p)).join());
const rows = [...md.matchAll(/^\| (\S+) \| \[([^\]]+)\]\(https:\/\/snapshot\.debian\.org\/package\/([^/]+)\/([^/]+)\/\) \| (.+) \|$/gm)];
const [, packages, sources] = /It contains (\d+) of Debian's packages, built from the (\d+) source packages/.exec(md) ?? [];
ok(rows.length === +sources && rows.reduce((n, r) => n + r[5].split(", ").length, 0) === +packages && rows.every((r) => r[1] === r[3] && decodeURIComponent(r[4]) === r[2].replaceAll("\\", "")), `${packages} packages from ${sources} sources, each with the address of its own version`);
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
