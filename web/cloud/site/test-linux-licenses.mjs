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
const wants = [`| unkernel | ${names.unkernel} |`, `| Vulkan translator, with naga | ${names.unkernel} |`, `(image ${names.Debian})`, `| Claude Code | ${names.Claude} |`, `| Codex | ${names.Codex} | Apache 2.0, [source](https://github.com/openai/codex/tree/rust-v${names.Codex}) |`, `xterm.js/tree/${names.xterm}) ${names.xterm} with`, `addon ${names.addon}`];
ok(wants.every((w) => md.includes(w)), "the page names the versions served: " + JSON.stringify(names) + "; missing: " + JSON.stringify(wants.filter((w) => !md.includes(w))));
const known = /^(unkernel-|debian-|agents\/claude-|agents\/codex-|xterm-\d|xterm-addon-web-links-\d)/;
ok(paths.every((p) => known.test(p)), "...and nothing is served that it doesn't speak of: " + paths.filter((p) => !known.test(p)).join());
const rows = [...md.matchAll(/^\| (\S+) \| \[([^\]]+)\]\(https:\/\/snapshot\.debian\.org\/package\/([^/]+)\/([^/]+)\/\) \| (.+) \|$/gm)];
const [, packages, sources] = /It contains (\d+) of Debian's packages, built from the (\d+) source packages/.exec(md) ?? [];
ok(rows.length === +sources && rows.reduce((n, r) => n + r[5].split(", ").length, 0) === +packages && rows.every((r) => r[1] === r[3] && decodeURIComponent(r[4]) === r[2].replaceAll("\\", "")), `${packages} packages from ${sources} sources, each with the address of its own version`);
const bins = rows.flatMap((r) => r[5].split(", "));
ok(new Set(rows.map((r) => r[1])).size === rows.length && new Set(bins).size === bins.length, "  ...and none of them twice");
// (a branch goes on: what built this version is a commit)
const at = [...md.matchAll(/https:\/\/[^\s)]*\/(?:tree|blob)\/([^\s)/]+)/g)].map((m) => m[1]);
ok(at.length > 8 && at.every((r) => /^[0-9a-f]{40}$/.test(r) || /^(rust-)?v?\d+\.\d+\.\d+/.test(r)), "every source tree is linked at a commit or a version's tag, never at a branch: " + at.filter((r) => !/^[0-9a-f]{40}$/.test(r)).join(", "));
ok(md.includes("1.37.0-r32 | GPL 2.0 |") && md.includes("/tree/b52cea3aa8201f39769a614bd1a3d422eafc8a1c/main/busybox"), "BusyBox's changes are those of its package 1.37.0-r32");
ok(md.includes("](https://github.com/sagemathinc/sagebrush-linux-sources)"), "the repository with all these sources is linked");
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
