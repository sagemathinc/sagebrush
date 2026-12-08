#!/usr/bin/env node
// ci: inline (ci.yml)
// scripts/check-npm-installed.mjs on small made-up installs: a complete one passes, and each way an install can be
// incomplete fails, naming the package, so a check that lets everything through (or nothing) can't pass.
//   node scripts/test-check-npm-installed.mjs
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check } from "./check-npm-installed.mjs";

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
