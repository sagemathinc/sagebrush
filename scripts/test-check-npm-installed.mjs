#!/usr/bin/env node
// ci: inline (ci.yml)
// scripts/check-npm-installed.mjs on small made-up installs: a complete one passes, and each way an install can be
// incomplete fails, naming the package, so a check that lets everything through (or nothing) can't pass.
//   node scripts/test-check-npm-installed.mjs
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check, forThisMachine, omitted } from "./check-npm-installed.mjs";

let checks = 0;
const fails = [];
const ok = (cond, what) => {
  checks++;
  if (!cond) {
    fails.push(what);
    console.log("FAIL " + what);
  }
};

const LOCK = {
  name: "site",
  lockfileVersion: 3,
  packages: {
    "": { name: "site", devDependencies: { miniflare: "4.1.0" } },
    "node_modules/miniflare": { version: "4.1.0", dev: true },
    "node_modules/miniflare/node_modules/undici": { version: "7.0.0", dev: true },
    "node_modules/@scope/tool": { version: "1.2.3" },
    "node_modules/workerd-linux-arm64": { version: "1.0.0", optional: true },
    "node_modules/local": { resolved: "../local", link: true },
  },
};
const root = mkdtempSync(join(tmpdir(), "npm-installed-"));
let n = 0;
// an install: the lockfile, and each [key, version] (version null: the directory with no package.json)
// (dangling: keys installed as symlinks into a store whose entry is gone, as npm's linked strategy leaves them)
function install(pkgs, { lock = LOCK, links = ["node_modules/local"], linkTo = "local", dangling = [] } = {}) {
  const dir = join(root, String(n++));
  mkdirSync(dir, { recursive: true });
  if (lock) writeFileSync(join(dir, "package-lock.json"), typeof lock === "string" ? lock : JSON.stringify(lock));
  for (const [key, version] of pkgs) {
    mkdirSync(join(dir, key), { recursive: true });
    if (version !== null) writeFileSync(join(dir, key, "package.json"), version === "bad" ? "{" : JSON.stringify({ version }));
  }
  mkdirSync(join(dir, "local"), { recursive: true });
  mkdirSync(join(dir, "node_modules"), { recursive: true });
  for (const l of links) symlinkSync(join(dir, linkTo), join(dir, l));
  for (const d of dangling) {
    mkdirSync(join(dir, d, ".."), { recursive: true });
    symlinkSync(join(dir, ".store", d.replaceAll("/", "+")), join(dir, d));
  }
  return dir;
}
const FULL = [["node_modules/miniflare", "4.1.0"], ["node_modules/miniflare/node_modules/undici", "7.0.0"], ["node_modules/@scope/tool", "1.2.3"]];
const without = (key) => FULL.filter(([k]) => k !== key);
// (npm omitting nothing, whatever NODE_ENV this runs under; the omit cases pass their own)
const first = (dir, omit = new Set()) => check(dir, omit)[0] ?? "ok";

try {
  ok(first(install(FULL)) === "ok", "a complete install passes (the optional platform package absent, as npm skips it)");
  ok(first(install([...FULL, ["node_modules/workerd-linux-arm64", "1.0.0"]])) === "ok", "an optional package that is there, at its version, passes");
  ok(/^node_modules\/miniflare: missing$/.test(first(install(without("node_modules/miniflare").filter(([k]) => !k.startsWith("node_modules/miniflare/"))))), "a missing top-level package fails, named (the merge group's 'Cannot find module miniflare')");
  ok(/undici: missing/.test(first(install(without("node_modules/miniflare/node_modules/undici")))), "a missing nested package fails, named");
  ok(/@scope\/tool: missing/.test(first(install([...without("node_modules/@scope/tool"), ["node_modules/@scope/tool", null]]))), "a directory without its package.json (an install cut short) fails");
  ok(/@scope\/tool: version 1\.2\.2, locked 1\.2\.3/.test(first(install([...without("node_modules/@scope/tool"), ["node_modules/@scope/tool", "1.2.2"]]))), "a package at another version fails");
  ok(/@scope\/tool: package.json unreadable/.test(first(install([...without("node_modules/@scope/tool"), ["node_modules/@scope/tool", "bad"]]))), "a truncated package.json fails");
  ok(/workerd-linux-arm64: version 0\.9\.0, locked 1\.0\.0/.test(first(install([...FULL, ["node_modules/workerd-linux-arm64", "0.9.0"]]))), "an optional package that is there at another version fails");
  ok(/local: missing/.test(first(install(FULL, { links: [] }))), "a missing link fails");
  ok(/local: not a link/.test(first(install([...FULL, ["node_modules/local", null]], { links: [] }))), "an empty directory where the lockfile installs a link fails (Codex review: Node can't load it)");
  ok(/local: a dangling link/.test(first(install(FULL, { linkTo: "gone" }))), "a link whose target is gone fails");
  ok(/workerd-linux-arm64: no package.json/.test(first(install([...FULL, ["node_modules/workerd-linux-arm64", null]]))), "an optional package installed partly (its directory, no package.json) fails (Codex review)");
  // (npm's linked install strategy: a package is a symlink into its store; the store entry gone leaves it dangling)
  ok(/workerd-linux-arm64: no package\.json \(an optional package installed partly, a dangling link\)/.test(first(install(FULL, { dangling: ["node_modules/workerd-linux-arm64"] }))), "an optional package whose linked-install symlink dangles fails (Codex review)");
  {
    // (a node_modules/.store directory alone, as a postinstall's npm cache can make, says nothing: Codex review)
    const cached = install(FULL);
    mkdirSync(join(cached, "node_modules", ".store"), { recursive: true });
    ok(first(cached) === "ok", "a complete install with a node_modules/.store directory in it (an npm cache) passes");
  }
  ok(/@scope\/tool: a dangling link/.test(first(install(without("node_modules/@scope/tool"), { dangling: ["node_modules/@scope/tool"] }))), "a required package whose linked-install symlink dangles fails, named as such");
  ok(/no lockfile/.test(first(install(FULL, { lock: null }))), "no lockfile fails");
  ok(/lockfileVersion 1/.test(first(install(FULL, { lock: { lockfileVersion: 1, dependencies: {} } }))), "a version-1 lockfile (no packages) fails rather than passing unchecked");
  const many = check(install([]), new Set());
  ok(many.length === 3 && many.every((p) => /missing/.test(p)), `an empty node_modules reports every non-optional package: ${JSON.stringify(many)}`);
  {
    // (Codex review, claim 1: a package.json kept with the files it names gone, as a cut-short install leaves it;
    //  Node's import then fails ERR_MODULE_NOT_FOUND)
    const ENTRY = { ...LOCK, packages: { "": LOCK.packages[""], "node_modules/miniflare": { version: "4.1.0", dev: true } } };
    const pkg = (meta, files = []) => {
      const dir = install([], { lock: ENTRY, links: [] });
      mkdirSync(join(dir, "node_modules/miniflare/dist"), { recursive: true });
      writeFileSync(join(dir, "node_modules/miniflare/package.json"), JSON.stringify({ version: "4.1.0", ...meta }));
      for (const f of files) writeFileSync(join(dir, "node_modules/miniflare", f), "");
      return first(dir);
    };
    ok(pkg({ main: "./dist/index.js" }, ["dist/index.js"]) === "ok", "a package whose main is there passes");
    ok(/miniflare: entry point \.\/dist\/index\.js missing/.test(pkg({ main: "./dist/index.js" })), "a package whose main is gone fails, named (Codex review: Miniflare's entry point removed)");
    ok(pkg({ main: "dist/index" }, ["dist/index.js"]) === "ok", "a main without its extension resolves as Node does");
    ok(pkg({ exports: { ".": { import: "./dist/index.mjs", require: "./dist/index.cjs" } } }, ["dist/index.mjs"]) === "ok", "exports with one of its node/import/require/default files there passes");
    ok(/entry point \.\/dist\/index\.mjs missing/.test(pkg({ exports: { ".": { import: "./dist/index.mjs", require: "./dist/index.cjs", types: "./dist/index.d.ts" } } }, ["dist/index.d.ts"])), "exports with none of them there fails (a types file alone doesn't count)");
    ok(/entry point/.test(pkg({ exports: "./dist/index.js" })), "a string exports whose file is gone fails");
    ok(pkg({ exports: { "./sub/*": "./dist/*.js" } }) === "ok", "exports with only subpath patterns names no entry point to check");
    ok(pkg({}) === "ok", "a package naming no entry point passes");
    ok(pkg({ main: "./dist/index.js" }, ["index.js"]) === "ok", "a main that's absent with a root index.js passes, as Node's require falls back to it (Codex review, final round)");
    ok(/entry point/.test(pkg({ exports: "./dist/index.js" }, ["index.js"])), "but with exports there's no index.js fallback: still fails");
    ok(/entry point entry\.js missing/.test(pkg({ main: "entry.js" }, ["index.js.js"])), "an index.js.js is not the index.js fallback (Codex review)");
  }
  {
    // (Codex review, claim 2: an optional native binding for THIS machine, which npm installs here, gone: Rolldown
    //  then can't find its native binding)
    const here = { os: process.platform, cpu: process.arch };
    // (its consumer, installed, lists it as an optional dependency, as Rolldown lists its bindings)
    const lock = (extra, consumer = { version: "1.2.3", optionalDependencies: { "@rolldown/binding-here": "1.0.0" } }) => ({ ...LOCK, packages: { ...LOCK.packages, "node_modules/@scope/tool": consumer, "node_modules/@rolldown/binding-here": { version: "1.0.0", optional: true, ...extra } } });
    ok(/binding-here: missing \(optional, but for this machine/.test(first(install(FULL, { lock: lock(here) }))), "a missing optional package whose os and cpu are this machine's fails, named");
    ok(first(install([...FULL, ["node_modules/@rolldown/binding-here", "1.0.0"]], { lock: lock(here) })) === "ok", "and passes when it's there");
    ok(first(install(FULL, { lock: lock({ os: [process.platform === "aix" ? "sunos" : "aix"], cpu: [process.arch] }) })) === "ok", "a missing optional package for another os passes (npm skips it)");
    ok(first(install(FULL, { lock: lock({ os: ["!" + process.platform] }) })) === "ok", "one excluding this os (\"!os\") passes when missing");
    // (Codex review, final round: npm drops some optional packages for this machine on purpose)
    ok(first(install(FULL, { lock: lock(here, { version: "1.2.3" }) })) === "ok", "a missing optional package for this machine that no installed package asks for passes (its optional parent, for another platform, was skipped)");
    {
      const parentSkipped = lock(here, { version: "1.2.3" });
      parentSkipped.packages["node_modules/darwin-only"] = { version: "1.0.0", optional: true, os: [process.platform === "darwin" ? "win32" : "darwin"], optionalDependencies: { "@rolldown/binding-here": "1.0.0" } };
      ok(first(install(FULL, { lock: parentSkipped })) === "ok", "one asked for only by a skipped optional parent for another os passes");
      const rootWants = lock(here, { version: "1.2.3" });
      rootWants.packages[""] = { ...rootWants.packages[""], optionalDependencies: { "@rolldown/binding-here": "1.0.0" } };
      ok(/binding-here: missing \(optional, but for this machine/.test(first(install(FULL, { lock: rootWants }))), "one the project itself lists as optional fails when missing");
    }
    {
      // (Codex review: two optional packages of one name; each request resolved from its own parent, as Node does)
      const two = lock(here, { version: "1.2.3" });
      two.packages[""] = { ...two.packages[""], optionalDependencies: { "@rolldown/binding-here": "1.0.0" } };
      two.packages["node_modules/darwin-only"] = { version: "1.0.0", optional: true, os: [process.platform === "darwin" ? "win32" : "darwin"], optionalDependencies: { "@rolldown/binding-here": "2.0.0" } };
      two.packages["node_modules/darwin-only/node_modules/@rolldown/binding-here"] = { version: "2.0.0", optional: true, ...here };
      ok(first(install([...FULL, ["node_modules/@rolldown/binding-here", "1.0.0"]], { lock: two })) === "ok", "the project's binding v1 installed, a skipped other-os parent's nested v2 absent: passes");
      const nested = lock(here, { version: "1.2.3", optionalDependencies: { "@rolldown/binding-here": "2.0.0" } });
      nested.packages["node_modules/@scope/tool/node_modules/@rolldown/binding-here"] = { version: "2.0.0", optional: true, ...here };
      ok(/@scope\/tool\/node_modules\/@rolldown\/binding-here: missing \(optional, but for this machine/.test(first(install([...FULL, ["node_modules/@rolldown/binding-here", "1.0.0"]], { lock: nested }))), "an installed parent's own nested binding missing fails, though a same-named one is hoisted");
    }
    ok(first(install(FULL, { lock: lock({ ...here, hasInstallScript: true }) })) === "ok", "a missing optional package for this machine with an install script passes (npm removes one whose script failed)");
    const linux = { os: "linux", cpu: "x64", libc: "glibc" };
    ok(forThisMachine({ os: ["linux"], cpu: ["x64"], libc: ["glibc"] }, linux) === true, "linux x64 glibc fits a linux-x64-gnu binding");
    ok(forThisMachine({ os: ["linux"], cpu: ["x64"], libc: ["musl"] }, linux) === false, "but not a musl one");
    ok(forThisMachine({ os: ["linux"], cpu: ["arm64"] }, linux) === false, "nor another cpu");
    ok(forThisMachine({ os: ["darwin"], libc: ["glibc"] }, { os: "darwin", cpu: "arm64", libc: null }) === false, "a libc-bound package doesn't fit a machine with no libc (not Linux)");
    ok(forThisMachine({}, linux) === false, "an optional package with no os/cpu/libc isn't required (npm may skip it for other reasons)");
  }
  {
    // (#4148: npm leaves out dev entries under NODE_ENV=production / --omit=dev, optional under --omit=optional, peer
    //  under --omit=peer, devOptional only when both dev and optional are)
    const DEV = ["node_modules/miniflare", "node_modules/miniflare/node_modules/undici"];
    const prod = FULL.filter(([k]) => !DEV.includes(k));
    ok(first(install(prod), new Set(["dev"])) === "ok", "dev packages absent under omit=dev pass (npm left them out on purpose)");
    ok(/miniflare: missing/.test(first(install(prod))), "but fail when npm omits nothing");
    ok(/@scope\/tool: missing/.test(first(install([]), new Set(["dev"]))), "a non-dev package missing under omit=dev still fails");
    ok(/miniflare: version 4\.0\.0, locked 4\.1\.0/.test(first(install([...prod, ["node_modules/miniflare", "4.0.0"]]), new Set(["dev"]))), "an omitted package that is there is still checked (its version)");
    ok(/miniflare: missing/.test(first(install([...prod, ["node_modules/miniflare", null]]), new Set(["dev"]))), "an omitted package installed partly (no package.json) still fails");
    const here = { os: process.platform, cpu: process.arch };
    const optLock = { ...LOCK, packages: { ...LOCK.packages, "": { ...LOCK.packages[""], optionalDependencies: { "binding-here": "1.0.0" } }, "node_modules/binding-here": { version: "1.0.0", optional: true, ...here } } };
    ok(/binding-here: missing \(optional, but for this machine/.test(first(install(FULL, { lock: optLock }))), "an optional binding for this machine missing fails");
    ok(first(install(FULL, { lock: optLock }), new Set(["optional"])) === "ok", "but passes under omit=optional");
    const peerLock = { ...LOCK, packages: { ...LOCK.packages, "node_modules/react": { version: "19.0.0", peer: true } } };
    ok(/react: missing/.test(first(install(FULL, { lock: peerLock }))), "a peer package missing fails");
    ok(first(install(FULL, { lock: peerLock }), new Set(["peer"])) === "ok", "but passes under omit=peer");
    ok(/react: missing/.test(first(install(FULL, { lock: peerLock }), new Set(["dev"]))), "and still fails under omit=dev");
    ok(omitted({ dev: true, optional: true }, new Set(["optional"])) && omitted({ dev: true, optional: true }, new Set(["dev"])), "an optional dependency of a dev one (dev and optional) is omitted by either");
    ok(!omitted({ devOptional: true }, new Set(["dev"])) && !omitted({ devOptional: true }, new Set(["optional"])), "a devOptional one isn't omitted by dev or optional alone");
    ok(omitted({ devOptional: true }, new Set(["dev", "optional"])), "but is by both");
    ok(!omitted({}, new Set(["dev", "optional", "peer"])), "a production dependency is never omitted");
    // (the command asks npm itself: NODE_ENV=production means --omit=dev, unless include=dev)
    const env = (extra) => { const e = { ...process.env }; for (const k of Object.keys(e)) if (/^npm_config_(omit|include|production)$/i.test(k)) delete e[k]; return { ...e, ...extra }; };
    const run = (dir, extra) => spawnSync(process.execPath, [join(import.meta.dirname, "check-npm-installed.mjs"), dir], { encoding: "utf8", env: env(extra) });
    const prodDir = install(prod);
    const p1 = run(prodDir, { NODE_ENV: "production" });
    ok(p1.status === 0, `the command, NODE_ENV=production, dev packages absent: exits 0: ${p1.status} ${p1.stdout}`);
    const p2 = run(prodDir, { NODE_ENV: "development" });
    ok(p2.status === 1 && /miniflare: missing/.test(p2.stdout), `without it: exits 1: ${p2.status} ${p2.stdout}`);
    const p3 = run(prodDir, { NODE_ENV: "production", npm_config_include: "dev" });
    ok(p3.status === 1 && /miniflare: missing/.test(p3.stdout), `NODE_ENV=production with include=dev: exits 1: ${p3.status} ${p3.stdout}`);
    const p4 = run(install([]), { NODE_ENV: "production" });
    ok(p4.status === 1 && /@scope\/tool: missing/.test(p4.stdout) && !/miniflare/.test(p4.stdout), `NODE_ENV=production, a production package missing: exits 1, naming only it: ${p4.status} ${p4.stdout}`);
  }
  // the command itself: its exit status and what it says (CI runs it, not check())
  const cli = (dir) => spawnSync(process.execPath, [join(import.meta.dirname, "check-npm-installed.mjs"), dir], { encoding: "utf8" });
  const good = cli(install(FULL)), bad = cli(install(without("node_modules/@scope/tool")));
  ok(good.status === 0 && /every locked package installed/.test(good.stdout), `the command exits 0 on a complete install: ${good.status} ${good.stdout}`);
  ok(bad.status === 1 && /::error title=npm ci::/.test(bad.stdout) && /@scope\/tool: missing/.test(bad.stdout), `and 1 on an incomplete one, naming what's missing: ${bad.status} ${bad.stdout}`);
} finally {
  rmSync(root, { recursive: true, force: true });
}

console.log(`${checks - fails.length}/${checks} passed`);
if (fails.length) process.exit(1);
