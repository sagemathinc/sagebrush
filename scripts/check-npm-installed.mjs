#!/usr/bin/env node
// After `npm ci` in DIR: every package its package-lock.json installs is on disk, at the locked version.  npm ci
// can exit 0 having left node_modules incomplete (Dec 2 2026: a merge group's web-sync (client) job then failed in
// its tests with "Cannot find module 'miniflare'", where it should have failed in setup).  This makes such an
// install a setup failure that names what is missing.
//
// For npm's default (hoisted) layout, as CI installs: the lockfile's paths are that layout's.  (npm's linked strategy
// keeps most packages only in node_modules/.store, so its install would read as missing here; CI never uses it.)
// Checked: each lockfile entry under node_modules/ (lockfileVersion 2 or 3) that isn't optional: its directory's
// package.json exists (a link entry: a symlink, its target there), its version is the locked one, and its entry point
// (`main`, or the "." of `exports` for node/import/require/default) is there when it names one: a package.json kept
// with its files gone imports as ERR_MODULE_NOT_FOUND (Codex review).  Optional entries (a platform's own binaries,
// which npm rightly skips elsewhere) may be absent, but not partly there, and not when their os/cpu/libc are this
// machine's and a package that is installed lists them in its optionalDependencies: npm installs those, and without
// one a package such as Rolldown can't find its native binding (Codex review).  Not then either when npm may have
// dropped one on purpose: no installed package asks for it (an optional parent for another platform skipped), or it
// has an install script (npm removes an optional package whose script failed).  Codex review, final round.
// Nor is an entry npm omits on purpose required (#4148): `dev` under NODE_ENV=production or --omit=dev, `optional`
// under --omit=optional, `peer` under --omit=peer, `devOptional` only when both dev and optional are omitted (npm's
// package-lock.json docs).  The omit set is npm's own (`npm config get omit` in DIR, less `include`); such an entry
// may be absent, but when it is there it is checked as any other.
//   node scripts/check-npm-installed.mjs DIR
// scripts/ci-npm-ci.sh runs it after each install; scripts/test-check-npm-installed.mjs tests it.
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** The problems with DIR's install: [] when every locked package is there at its version (omit: the dependency
 *  types npm left out, as npmOmit gives them). */
export function check(dir, omit = npmOmit(dir)) {
  const lockPath = join(dir, "package-lock.json");
  if (!existsSync(lockPath)) return [`${lockPath}: no lockfile`];
  const lock = JSON.parse(readFileSync(lockPath, "utf8"));
  if (!(lock.lockfileVersion >= 2) || typeof lock.packages !== "object") return [`${lockPath}: lockfileVersion ${lock.lockfileVersion}, not 2 or 3 (no "packages")`];
  // (the lockfile entries installed packages, the project itself among them, ask for as optionalDependencies: each
  //  name resolved from its parent as Node does, its own node_modules first, then each one above it; so a same-named
  //  package nested under a skipped parent isn't the one the project asks for: Codex review)
  const wanted = new Set();
  for (const [key, entry] of Object.entries(lock.packages)) {
    if (key !== "" && !existsSync(join(dir, key, "package.json"))) continue;
    for (const name of Object.keys(entry?.optionalDependencies ?? {})) {
      const hit = resolveKey(lock.packages, key, name);
      if (hit !== null) wanted.add(hit);
    }
  }
  const problems = [];
  for (const [key, entry] of Object.entries(lock.packages)) {
    if (!key.startsWith("node_modules/") && !key.includes("/node_modules/")) continue;
    const at = join(dir, key);
    // (left out on purpose, and nothing there: fine; partly there is still an install cut short)
    if (omitted(entry, omit) && !existsSync(at) && !isLink(at)) continue;
    if (entry.link) {
      // (a link the lockfile installs: a symlink whose target is there; a directory in its place isn't the package)
      if (!isLink(at)) problems.push(`${key}: ${existsSync(at) ? "not a link" : "missing"} (a link to ${entry.resolved})`);
      else if (!existsSync(at)) problems.push(`${key}: a dangling link (to ${entry.resolved})`);
      continue;
    }
    const pj = join(at, "package.json");
    if (!existsSync(pj)) {
      // (an optional package npm skipped has no directory at all; one with a directory but no package.json was cut short)
      // (existsSync follows a link: npm's linked strategy installs a package as a symlink, so a dangling one counts too)
      if (!entry.optional) problems.push(`${key}: ${isLink(at) && !existsSync(at) ? "a dangling link" : "missing"}`);
      else if (!existsSync(at) && !isLink(at) && forThisMachine(entry) && !entry.hasInstallScript && wanted.has(key)) problems.push(`${key}: missing (optional, but for this machine: ${[entry.os, entry.cpu, entry.libc].filter(Boolean).flat().join(" ")})`);
      else if (existsSync(at) || isLink(at)) problems.push(`${key}: no package.json (an optional package installed partly${existsSync(at) ? "" : ", a dangling link"})`);
      continue;
    }
    let meta;
    try {
      meta = JSON.parse(readFileSync(pj, "utf8"));
    } catch (e) {
      problems.push(`${key}: package.json unreadable (${e.message})`);
      continue;
    }
    if (entry.version !== undefined && meta?.version !== entry.version) problems.push(`${key}: version ${meta?.version}, locked ${entry.version}`);
    // (only when none of its named entry files is there: a package naming one it doesn't ship, but loading by another,
    //  isn't an install cut short)
    const entries = entryFiles(meta);
    // (without exports, Node's require of a package whose main is absent falls back to its index.js: Codex review)
    const fallback = !exportsDot(meta) && ["index.js", "index.json", "index.node"].some((f) => isFile(join(at, f)));
    if (entries.length && !fallback && !entries.some((f) => fileThere(at, f))) problems.push(`${key}: entry point ${entries[0]} missing`);
  }
  return problems;
}

/** The dependency types (dev, optional, peer) npm omits when installing in DIR: its `omit` config (NODE_ENV=production,
 *  --omit, --production, an .npmrc), less its `include`.  None when npm can't be asked (then every entry is required). */
export function npmOmit(dir) {
  const get = (name) => {
    const r = spawnSync("npm", ["config", "get", name], { cwd: dir, encoding: "utf8", timeout: 60000 });
    return r.status === 0 ? r.stdout.split(/[\s,]+/).filter((t) => t && t !== "null" && t !== "undefined") : [];
  };
  const include = new Set(get("include"));
  return new Set(get("omit").filter((t) => !include.has(t)));
}
/** Whether npm leaves this lockfile entry out under omit (a Set of dev/optional/peer). */
export function omitted(entry, omit) {
  return Boolean((entry.dev && omit.has("dev")) || (entry.optional && omit.has("optional")) || (entry.peer && omit.has("peer")) ||
    (entry.devOptional && omit.has("dev") && omit.has("optional")));
}

// (npm's os/cpu/libc: a list of names, "!name" to exclude one; libc only on Linux, glibc or musl)
const THIS = { os: process.platform, cpu: process.arch, libc: process.platform === "linux" ? (process.report?.getReport?.().header?.glibcVersionRuntime ? "glibc" : "musl") : null };
function fits(list, value) {
  if (list === undefined) return true;
  const names = [list].flat().filter((x) => typeof x === "string");
  if (!names.length) return true;
  if (names.includes("!" + value)) return false;
  const wanted = names.filter((x) => !x.startsWith("!"));
  return wanted.length === 0 || wanted.includes(value);
}
/** Whether npm installs this optional lockfile entry on this machine (its os, cpu and libc all fit). */
export function forThisMachine(entry, here = THIS) {
  if (entry.os === undefined && entry.cpu === undefined && entry.libc === undefined) return false; // (optional for some other reason: npm may skip it)
  return fits(entry.os, here.os) && fits(entry.cpu, here.cpu) && (entry.libc === undefined || (here.libc !== null && fits(entry.libc, here.libc)));
}

// The files a package.json names as what `import`/`require` of the package loads: `main`, and the "." of `exports`
// under node/import/require/default (patterns, with "*", aren't checked).
function entryFiles(meta) {
  const out = [];
  if (typeof meta?.main === "string" && meta.main) out.push(meta.main);
  const dot = exportsDot(meta);
  const walk = (v) => {
    if (typeof v === "string") { if (v.startsWith("./") && !v.includes("*")) out.push(v); }
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") for (const c of ["node", "import", "require", "default"]) if (c in v) walk(v[c]);
  };
  walk(dot);
  return out;
}
// (the lockfile key a package at `from` ("" for the project) loads as `name`: from/node_modules/name, then up)
function resolveKey(packages, from, name) {
  for (let base = from; ; ) {
    const key = (base ? base + "/" : "") + "node_modules/" + name;
    if (key in packages) return key;
    if (!base) return null;
    const i = base.lastIndexOf("/node_modules/");
    base = i < 0 ? "" : base.slice(0, i);
  }
}
// (exactly this file, or a link to one)
function isFile(p) {
  try { return lstatSync(p).isFile() || (lstatSync(p).isSymbolicLink() && existsSync(p)); } catch { return false; }
}
// (the "." of a package.json's exports, or undefined)
function exportsDot(meta) {
  let dot = meta?.exports;
  if (dot && typeof dot === "object" && !Array.isArray(dot) && Object.keys(dot).some((k) => k.startsWith("."))) dot = dot["."];
  return dot ?? undefined;
}
// (as Node resolves a main: the file, or with .js/.json/.node, or a directory's index)
function fileThere(at, f) {
  const p = join(at, f);
  return [p, p + ".js", p + ".json", p + ".node", join(p, "index.js"), join(p, "index.json")].some((q) => { try { return lstatSync(q).isFile() || (lstatSync(q).isSymbolicLink() && existsSync(q)); } catch { return false; } });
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
