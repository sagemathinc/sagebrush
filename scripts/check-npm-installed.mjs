#!/usr/bin/env node
// After `npm ci` in DIR: every package its package-lock.json installs is on disk, at the locked version.  npm ci
// can exit 0 having left node_modules incomplete (Dec 2 2026: a merge group's web-sync (client) job then failed in
// its tests with "Cannot find module 'miniflare'", where it should have failed in setup).  This makes such an
// install a setup failure that names what is missing.
//
// Checked: each lockfile entry under node_modules/ (lockfileVersion 2 or 3) that isn't optional: its directory's
// package.json exists (a link entry: the link itself), and its version is the locked one.  Optional entries (a
// platform's own binaries, which npm rightly skips elsewhere) are checked only if present.
//   node scripts/check-npm-installed.mjs DIR
// scripts/ci-npm-ci.sh runs it after each install; scripts/test-check-npm-installed.mjs tests it.
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** The problems with DIR's install: [] when every locked package is there at its version. */
export function check(dir) {
  const lockPath = join(dir, "package-lock.json");
  if (!existsSync(lockPath)) return [`${lockPath}: no lockfile`];
  const lock = JSON.parse(readFileSync(lockPath, "utf8"));
  if (!(lock.lockfileVersion >= 2) || typeof lock.packages !== "object") return [`${lockPath}: lockfileVersion ${lock.lockfileVersion}, not 2 or 3 (no "packages")`];
  const problems = [];
  for (const [key, entry] of Object.entries(lock.packages)) {
    if (!key.startsWith("node_modules/") && !key.includes("/node_modules/")) continue;
    const at = join(dir, key);
    if (entry.link) {
      if (!existsSync(at) && !isLink(at)) problems.push(`${key}: missing (a link to ${entry.resolved})`);
      continue;
    }
    const pj = join(at, "package.json");
    if (!existsSync(pj)) {
      if (!entry.optional) problems.push(`${key}: missing`);
      continue;
    }
    let version;
    try {
      version = JSON.parse(readFileSync(pj, "utf8")).version;
    } catch (e) {
      problems.push(`${key}: package.json unreadable (${e.message})`);
      continue;
    }
    if (entry.version !== undefined && version !== entry.version) problems.push(`${key}: version ${version}, locked ${entry.version}`);
  }
  return problems;
}

function isLink(p) {
  try {
    return lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const dir = process.argv[2];
  if (!dir) {
    console.error("usage: node scripts/check-npm-installed.mjs DIR");
    process.exit(2);
  }
  const problems = check(dir);
  if (problems.length) {
    console.log(`::error title=npm ci::${dir}: npm ci left ${problems.length} locked package(s) missing or wrong`);
    for (const p of problems.slice(0, 20)) console.log(`  ${p}`);
    if (problems.length > 20) console.log(`  ... and ${problems.length - 20} more`);
    process.exit(1);
  }
  console.log(`${dir}: every locked package installed`);
}
