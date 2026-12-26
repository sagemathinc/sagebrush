#!/usr/bin/env node
// ci: inline (ci.yml)
// scripts/check-npm-installed.mjs on small made-up installs: a complete one passes, and each way an install can be
// incomplete fails, naming the package, so a check that lets everything through (or nothing) can't pass.
// Then scripts/ci-npm-ci.sh, the wrapper that runs it, with a stand-in npm: an incomplete install is retried once.
//   node scripts/test-check-npm-installed.mjs
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { check, forThisMachine } from "./check-npm-installed.mjs";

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
const first = (dir) => check(dir)[0] ?? "ok";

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
  const many = check(install([]));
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
    ok(pkg({ exports: { ".": { import: "./dist/index.mjs", require: "./dist/index.cjs" } } }, ["dist/index.mjs", "dist/index.cjs"]) === "ok", "exports with its import and its require file there passes");
    // (#4226: the require target there hid the import target gone; Node's import() then fails ERR_MODULE_NOT_FOUND)
    ok(/miniflare: entry point \.\/dist\/index\.mjs missing/.test(pkg({ exports: { ".": { import: "./dist/index.mjs", require: "./dist/index.cjs" } } }, ["dist/index.cjs"])), "exports whose require file is there but import file gone fails, naming the import file (#4226)");
    ok(/entry point \.\/dist\/index\.cjs missing/.test(pkg({ exports: { import: "./dist/index.mjs", require: "./dist/index.cjs" } }, ["dist/index.mjs"])), "and the other way round, with the conditions at the top of exports");
    ok(/entry point \.\/dist\/index\.mjs missing/.test(pkg({ main: "./dist/index.cjs", exports: { ".": { import: "./dist/index.mjs", default: "./dist/index.cjs" } } }, ["dist/index.cjs"])), "a main that is there doesn't hide a missing import target (Node ignores main with exports)");
    ok(pkg({ main: "./gone.js", exports: { ".": "./dist/index.js" } }, ["dist/index.js"]) === "ok", "nor does a missing main fail a package whose exports target is there");
    ok(pkg({ exports: { ".": { types: "./gone.d.ts", browser: "./gone.js", import: "./dist/index.mjs", default: "./dist/index.js" } } }, ["dist/index.mjs", "dist/index.js"]) === "ok", "targets for conditions Node doesn't use (types, browser) aren't required");
    ok(pkg({ exports: { ".": { import: { types: "./gone.d.ts" }, default: "./dist/index.js" } } }, ["dist/index.js"]) === "ok", "a condition that resolves to nothing falls through to the next key, as in Node");
    ok(pkg({ exports: { ".": { "module-sync": "./dist/index.mjs", import: "./gone.mjs", require: "./gone.cjs" } } }, ["dist/index.mjs"]) === "ok", "module-sync, first and on by default in Node 24, is what both import and require load");
    ok(/entry point \.\/dist\/index\.mjs missing/.test(pkg({ exports: { ".": { node: { import: "./dist/index.mjs" }, default: "./dist/index.js" } } }, ["dist/index.js"])), "nested conditions resolve as Node does (node, then import)");
    ok(pkg({ exports: { ".": { import: null, default: "./dist/index.js" } } }, ["dist/index.js"]) === "ok", "an import blocked with null names no file");
    ok(pkg({ exports: { ".": [{ browser: "./gone.js" }, "./dist/index.js"] } }, ["dist/index.js"]) === "ok", "an array's first entry that resolves is the target");
    ok(/entry point \.\/gone\.js missing/.test(pkg({ exports: { ".": ["./gone.js", "./dist/index.js"] } }, ["dist/index.js"])), "but a missing file doesn't fall through to the next entry (Node fails it)");
    ok(/entry point \.\/dist\/index missing/.test(pkg({ exports: "./dist/index" }, ["dist/index.js"])), "an exports target has no extension added, unlike a main");
    // (Codex review of #8296, each case run through Node 24's import and require)
    ok(/entry point \.\/gone\.cjs missing/.test(pkg({ exports: { ".": [null, "./gone.cjs"] } })), "a null array entry is skipped: the missing file after it fails");
    ok(pkg({ exports: { ".": [null] } }) === "ok", "an array of only null blocks (names no file)");
    ok(pkg({ exports: { ".": { import: [], require: "./dist/index.cjs", default: "./gone.mjs" } } }, ["dist/index.cjs"]) === "ok", "an empty array blocks its condition: no fall through to default");
    ok(pkg({ exports: { ".": { import: [{ browser: "./x.js" }], default: "./dist/index.cjs" } } }, ["dist/index.cjs"]) === "ok", "an array that matches nothing does fall through (Node loads default)");
    ok(pkg({ exports: { ".": ["./../alternate.cjs", "./dist/index.cjs"] } }, ["dist/index.cjs"]) === "ok", "an invalid array entry (a .. segment) is skipped for the next one");
    for (const bad of ["./dist/./x.cjs", "./%2e%2e/x.cjs", "./NODE_MODULES/x.cjs", "bad"]) ok(pkg({ exports: { ".": [bad, "./dist/index.cjs"] } }, ["dist/index.cjs"]) === "ok", `an invalid array entry ${bad} is skipped`);
    ok(pkg({ exports: { ".": { import: "bad", require: "./dist/index.cjs", default: "./gone.mjs" } } }, ["dist/index.cjs"]) === "ok", "an invalid target under a condition fails resolution there (Node: ERR_INVALID_PACKAGE_TARGET), no fall through to default");
    ok(pkg({ exports: { ".": { import: "./dist/index.mjs?variant=1", require: "./dist/index.cjs#x" } } }, ["dist/index.mjs", "dist/index.cjs"]) === "ok", "a target's query and fragment aren't part of its file name");
    ok(pkg({ exports: { ".": "./dist/entry%20point.mjs" } }, ["dist/entry point.mjs"]) === "ok", "a percent-encoded target names its decoded file");
    ok(/entry point \.\/dist\/entry%20point\.mjs missing/.test(pkg({ exports: { ".": "./dist/entry%20point.mjs" } }, ["dist/entry%20point.mjs"])), "and the literal %20 file isn't it (Node's import fails)");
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
      // (an intermediate node_modules: inner@2, nested under middle, asks for binding@2, which npm puts under middle,
      //  not under inner@2 itself; Node loads it from there, before the root's binding@1, so its absence fails)
      const mid = lock(here);
      mid.packages["node_modules/inner"] = { version: "1.0.0", optionalDependencies: { "@rolldown/binding-here": "1.0.0" } };
      mid.packages["node_modules/middle"] = { version: "1.0.0", dependencies: { inner: "2.0.0" } };
      mid.packages["node_modules/middle/node_modules/inner"] = { version: "2.0.0", optionalDependencies: { "@rolldown/binding-here": "2.0.0" } };
      mid.packages["node_modules/middle/node_modules/@rolldown/binding-here"] = { version: "2.0.0", optional: true, ...here };
      const midFull = [...FULL, ["node_modules/@rolldown/binding-here", "1.0.0"], ["node_modules/inner", "1.0.0"], ["node_modules/middle", "1.0.0"], ["node_modules/middle/node_modules/inner", "2.0.0"]];
      ok(first(install([...midFull, ["node_modules/middle/node_modules/@rolldown/binding-here", "2.0.0"]], { lock: mid })) === "ok", "a binding@2 in an intermediate node_modules, asked for from below it, passes when it's there");
      ok(/^node_modules\/middle\/node_modules\/@rolldown\/binding-here: missing \(optional, but for this machine/.test(first(install(midFull, { lock: mid }))), "and fails when it's gone, though the root's binding@1 is there (resolved from inner@2 up through middle's node_modules, not straight to the root)");
    }
    ok(first(install(FULL, { lock: lock({ ...here, hasInstallScript: true }) })) === "ok", "a missing optional package for this machine with an install script passes (npm removes one whose script failed)");
    const linux = { os: "linux", cpu: "x64", libc: "glibc" };
    ok(forThisMachine({ os: ["linux"], cpu: ["x64"], libc: ["glibc"] }, linux) === true, "linux x64 glibc fits a linux-x64-gnu binding");
    ok(forThisMachine({ os: ["linux"], cpu: ["x64"], libc: ["musl"] }, linux) === false, "but not a musl one");
    ok(forThisMachine({ os: ["linux"], cpu: ["arm64"] }, linux) === false, "nor another cpu");
    ok(forThisMachine({ os: ["darwin"], libc: ["glibc"] }, { os: "darwin", cpu: "arm64", libc: null }) === false, "a libc-bound package doesn't fit a machine with no libc (not Linux)");
    ok(forThisMachine({}, linux) === false, "an optional package with no os/cpu/libc isn't required (npm may skip it for other reasons)");
  }
  // the command itself: its exit status and what it says (CI runs it, not check())
  const cli = (dir) => spawnSync(process.execPath, [join(import.meta.dirname, "check-npm-installed.mjs"), dir], { encoding: "utf8" });
  const good = cli(install(FULL)), bad = cli(install(without("node_modules/@scope/tool")));
  ok(good.status === 0 && /every locked package installed/.test(good.stdout), `the command exits 0 on a complete install: ${good.status} ${good.stdout}`);
  ok(bad.status === 1 && /::error title=npm ci::/.test(bad.stdout) && /@scope\/tool: missing/.test(bad.stdout), `and 1 on an incomplete one, naming what's missing: ${bad.status} ${bad.stdout}`);
  {
    // the wrapper CI runs, scripts/ci-npm-ci.sh, with a stand-in npm on PATH that installs the one locked package only
    // on its call number `installOn` (0: never) and exits `codes[call - 1]` (default 0): an attempt counts only once
    // the check passes, so an npm ci that exits 0 leaving node_modules incomplete gets the retry (issue #4146).
    // It logs each call's arguments and does nothing but exit 2 for any subcommand other than ci, so every attempt,
    // the retry too, must be `npm ci` (Codex review: an `npm install` retry rewrites the lockfile, and passed)
    const bin = join(root, "bin");
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, "npm"), `#!/bin/sh
echo "$*" >> argv; n=$(wc -l < argv | tr -d " ")
[ "$1" = ci ] || exit 2
if [ "$n" = "$INSTALL_ON" ]; then mkdir -p node_modules/a && echo '{"version":"1.0.0"}' > node_modules/a/package.json; fi
code=$(echo "$CODES" | cut -d" " -f"$n" -s); exit $((code + 0))
`, { mode: 0o755 });
    const wrapper = (installOn, codes = []) => {
      const dir = install([], { lock: { lockfileVersion: 3, packages: { "": { name: "proj" }, "node_modules/a": { version: "1.0.0" } } }, links: [] });
      const env = { ...process.env, PATH: [bin, dirname(process.execPath), process.env.PATH].join(delimiter), INSTALL_ON: String(installOn), CODES: codes.join(" ") + " " };
      const r = spawnSync("bash", [join(import.meta.dirname, "ci-npm-ci.sh"), dir], { encoding: "utf8", env });
      let argv = [];
      try {
        argv = readFileSync(join(dir, "argv"), "utf8").split("\n").filter(Boolean);
      } catch {}
      ok(argv.every((a) => /^ci( |$)/.test(a)), `the wrapper runs npm ci on every attempt, never another subcommand: ${JSON.stringify(argv)}`);
      return { status: r.status, calls: argv.length, out: r.stdout + r.stderr };
    };
    let w = wrapper(1);
    ok(w.status === 0 && w.calls === 1, `the wrapper: a complete first install exits 0 after 1 attempt: ${w.status} ${w.calls} ${w.out}`);
    w = wrapper(2);
    ok(w.status === 0 && w.calls === 2 && /node_modules\/a: missing/.test(w.out) && /attempt 1 of 2/.test(w.out), `npm ci exiting 0 with node_modules incomplete is retried: exit 0 after exactly 2 attempts: ${w.status} ${w.calls} ${w.out}`);
    w = wrapper(0);
    ok(w.status === 1 && w.calls === 2 && /attempt 2 of 2/.test(w.out), `two incomplete installs (each exiting 0) exit 1 after 2 attempts: ${w.status} ${w.calls} ${w.out}`);
    w = wrapper(2, [1]);
    ok(w.status === 0 && w.calls === 2, `an npm ci that exits 1 is retried: ${w.status} ${w.calls} ${w.out}`);
    w = wrapper(1, [1, 1]);
    ok(w.status === 1 && w.calls === 2, `npm ci exiting 1 twice exits 1, though node_modules is complete: ${w.status} ${w.calls} ${w.out}`);
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}

console.log(`${checks - fails.length}/${checks} passed`);
if (fails.length) process.exit(1);
