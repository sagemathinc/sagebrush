#!/usr/bin/env node
// ci: inline (ci.yml)
// The wasm source leaves out SOURCE_EXCLUDED (scripts/wasm-modules.mjs): engine/py, less its Cargo.toml.  That's only
// right while no module is built from it, so this holds it to the truth, in the checks job of every ci run:
//   1. the module crates: each scripts/build-*.mjs in SOURCE_PATHS names the crate it builds (cargo -p NAME);
//   2. their dependency closure, from engine/Cargo.lock (every edge, any target or feature: a superset of the build),
//      has no crate whose directory is an excluded path or under one;
//   3. no file of a crate in that closure includes or names an excluded path: include_str!/include_bytes!/include!
//      and #[path] in its .rs files, and any string literal in a build.rs, resolved from where they're read.
// A failure names the module crate, the crate and the file, and says to remove the exclusion or the new edge.
// Then the key itself, in a scratch repository: an edit under engine/py leaves the source (and engine-cache.mjs's
// key) unchanged, and an edit to engine/py/Cargo.toml, or to any other engine path, changes it.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, normalize, posix } from "node:path";
import { ROOT, SOURCE_EXCLUDED, SOURCE_PATHS, sourceOf } from "./wasm-modules.mjs";
import { sourceKey } from "./engine-cache.mjs";

let failed = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? "ok  " : "FAIL"} ${msg}`);
  if (!cond) failed++;
};
const git = (root, ...args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: 1 << 30 }).trim();

// --- pure parts (exported for the planted cases below) ---

// The crate a build script builds: its `"-p", "NAME"` (the cargo package), or null.
export const builtCrate = (text) => /"-p",\s*"([a-z0-9_-]+)"/.exec(text)?.[1] ?? null;

// Cargo.lock's packages: name -> { source, deps: [names] } (a name in the lock is unique among path crates here).
export function parseLock(text) {
  const out = new Map();
  for (const block of text.split(/^\[\[package\]\]$/m).slice(1)) {
    const name = /^name = "([^"]+)"$/m.exec(block)?.[1];
    if (!name) continue;
    const source = /^source = "([^"]+)"$/m.exec(block)?.[1] ?? null;
    const list = /^dependencies = \[([\s\S]*?)^\]$/m.exec(block)?.[1] ?? "";
    const deps = [...list.matchAll(/"([^" ]+)[^"]*"/g)].map((m) => m[1]);
    const prev = out.get(name);
    out.set(name, { source: prev && !prev.source ? prev.source : source, deps: [...new Set([...(prev?.deps ?? []), ...deps])] });
  }
  return out;
}
// Every crate reachable from `roots`, each with the path of names that reaches it.
export function closure(lock, roots) {
  const via = new Map(roots.map((r) => [r, [r]]));
  const todo = [...roots];
  while (todo.length) {
    const n = todo.shift();
    for (const d of lock.get(n)?.deps ?? []) if (!via.has(d)) { via.set(d, [...via.get(n), d]); todo.push(d); }
  }
  return via;
}
// A path (repository-relative, posix) under an exclusion and not one of its kept files: that exclusion, else null.
export function excludedBy(path, excluded = SOURCE_EXCLUDED) {
  const p = posix.normalize(path).replace(/\/$/, "");
  for (const x of excluded) {
    if (p === x.path) return x;
    if (p.startsWith(x.path + "/") && !x.keep.includes(p.slice(x.path.length + 1))) return x;
  }
  return null;
}
// The paths a source file reads, repository-relative: include_str!/include_bytes!/include! and #[path] from a .rs
// file's directory; in a build.rs also every string literal, from the crate's directory (cargo runs it there).
export function readsOf(file, text, crateDir) {
  const out = [];
  const rel = (base, lit) => posix.normalize(posix.join(base, lit));
  // (a string literal: "...", or raw r"..." / r#"..."#, #13116)
  const LIT = String.raw`(?:r(#*)"([^"]*)"\1|"([^"]+)")`;
  const litOf = (m, i) => m[i + 1] ?? m[i + 2];
  for (const m of text.matchAll(new RegExp(String.raw`include(?:_str|_bytes)?!\s*\(\s*(concat!\s*\(\s*env!\s*\(\s*"CARGO_MANIFEST_DIR"\s*\)\s*,\s*)?` + LIT, "g"))) {
    const lit = litOf(m, 2);
    out.push(m[1] ? rel(crateDir, lit.replace(/^\//, "")) : rel(posix.dirname(file), lit));
  }
  for (const m of text.matchAll(new RegExp(String.raw`#\[path\s*=\s*` + LIT + String.raw`\s*\]`, "g"))) out.push(rel(posix.dirname(file), litOf(m, 1)));
  // (a build.rs literal as a whole, and its part after a "cargo:...=" directive's "=")
  if (posix.basename(file) === "build.rs") {
    for (const m of text.matchAll(/(?:r(#*)"([^"\n]*)"\1|"([^"\\\n]*)")/g)) {
      const lit = m[2] ?? m[3];
      if (!/\.\.|\//.test(lit)) continue;
      out.push(rel(crateDir, lit));
      if (lit.includes("=")) out.push(rel(crateDir, lit.slice(lit.lastIndexOf("=") + 1)));
    }
  }
  return out;
}

// --- the planted cases: each rule fails on the edge it's there for ---
{
  const lock = parseLock(`
[[package]]
name = "web"
version = "0.1.0"
dependencies = [
 "arith",
 "serde 1.0.0 (registry+https://github.com/rust-lang/crates.io-index)",
]

[[package]]
name = "arith"
version = "0.1.0"
dependencies = [
 "py",
]

[[package]]
name = "py"
version = "0.1.0"

[[package]]
name = "serde"
version = "1.0.0"
source = "registry+https://github.com/rust-lang/crates.io-index"
`);
  const c = closure(lock, ["web"]);
  ok(c.has("py") && c.get("py").join(" -> ") === "web -> arith -> py", "planted: a transitive edge to an excluded crate is found, with its path");
  ok(lock.get("serde").source && !lock.get("arith").source, "planted: registry crates keep their source, path crates have none");
  const ex = [{ path: "engine/py", keep: ["Cargo.toml"] }];
  ok(excludedBy("engine/py", ex) && excludedBy("engine/py/python/sagebrush/_sagelib/x.py", ex) && !excludedBy("engine/py/Cargo.toml", ex) && !excludedBy("engine/pyx/a.rs", ex) && !excludedBy("engine/py-mcp/a.rs", ex),
    "planted: excludedBy takes engine/py and below, but not its Cargo.toml, engine/pyx or engine/py-mcp");
  const r1 = readsOf("engine/arith/src/lib.rs", 'const S: &str = include_str!("../../py/python/x.py");', "engine/arith");
  ok(r1.some((p) => excludedBy(p, ex)), "planted: include_str! into engine/py from a sibling crate is caught");
  const r2 = readsOf("engine/arith/src/lib.rs", 'static B: &[u8] = include_bytes!(concat!(env!("CARGO_MANIFEST_DIR"), "/../py/src/a.bin"));', "engine/arith");
  ok(r2.some((p) => excludedBy(p, ex)), "planted: include_bytes! via CARGO_MANIFEST_DIR is caught");
  const r3 = readsOf("engine/arith/build.rs", 'fn main() { println!("cargo:rerun-if-changed=../py/python"); }', "engine/arith");
  ok(r3.some((p) => excludedBy(p, ex)), "planted: a build.rs naming ../py is caught");
  const r4 = readsOf("engine/arith/src/lib.rs", '#[path = "../../py/src/shared.rs"] mod shared;', "engine/arith");
  ok(r4.some((p) => excludedBy(p, ex)), "planted: #[path] into engine/py is caught");
  const r6 = readsOf("engine/arith/src/lib.rs", 'const S: &str = include_str!(r"../../py/python/x.py"); const T: &[u8] = include_bytes!(r#"../../py/a.bin"#);', "engine/arith");
  ok(r6.filter((p) => excludedBy(p, ex)).length === 2, "planted: raw-string include_str!/include_bytes! into engine/py are caught (#13116)");
  const r7 = readsOf("engine/arith/build.rs", 'fn main() { let p = r"../py/python"; }', "engine/arith");
  ok(r7.some((p) => excludedBy(p, ex)), "planted: a raw string in a build.rs naming ../py is caught");
  const r8 = readsOf("engine/arith/src/lib.rs", '#[path = r"../../py/src/shared.rs"] mod shared;', "engine/arith");
  ok(r8.some((p) => excludedBy(p, ex)), "planted: #[path] with a raw string is caught");
  const r5 = readsOf("engine/arith/src/lib.rs", 'const T: &str = include_str!("tables/a.txt");', "engine/arith");
  ok(!r5.some((p) => excludedBy(p, ex)), "planted: an include inside its own crate is fine");
  ok(builtCrate('execFileSync("cargo", ["build", "--release", "-p", "sagebrush-web", "--target"])') === "sagebrush-web" && builtCrate("no cargo here") === null, "planted: builtCrate reads -p NAME");
}

// --- the real check, on this checkout ---
const buildScripts = SOURCE_PATHS.filter((p) => /^scripts\/build-[a-z0-9-]+\.mjs$/.test(p));
const roots = [];
for (const s of buildScripts) {
  const crate = builtCrate(readFileSync(join(ROOT, s), "utf8"));
  if (s === "scripts/build-engine.mjs" || crate) ok(crate !== null, `${s} names the crate it builds (${crate})`);
  if (crate) roots.push(crate);
}
ok(roots.length >= 5, `the module crates: ${roots.join(", ")}`);

// path crates: package name -> directory, from every Cargo.toml under engine/
const dirOf = new Map();
for (const f of git(ROOT, "ls-files", "--", "engine/**/Cargo.toml", "engine/*/Cargo.toml").split("\n").filter(Boolean)) {
  const pkg = /^\[package\][^[]*?^name\s*=\s*"([^"]+)"/ms.exec(readFileSync(join(ROOT, f), "utf8"))?.[1];
  if (pkg && !dirOf.has(pkg)) dirOf.set(pkg, posix.dirname(f));
}
for (const r of roots) ok(dirOf.has(r), `${r} is a crate under engine/ (${dirOf.get(r)})`);

const lock = parseLock(readFileSync(join(ROOT, "engine", "Cargo.lock"), "utf8"));
const reach = closure(lock, roots);
const pathCrates = [...reach.keys()].filter((n) => lock.get(n) && !lock.get(n).source && dirOf.has(n));
ok(pathCrates.length >= roots.length, `the modules' path crates: ${pathCrates.length} (of ${reach.size} crates in the closure)`);

let edges = 0;
for (const n of pathCrates) {
  const x = excludedBy(dirOf.get(n));
  if (x) {
    edges++;
    ok(false, `module crate ${reach.get(n)[0]} depends on ${n} (${dirOf.get(n)}) via ${reach.get(n).join(" -> ")}, but SOURCE_EXCLUDED in scripts/wasm-modules.mjs takes ${x.path} out of the wasm source: remove that exclusion, or the dependency`);
  }
}
ok(edges === 0, "no module crate depends on an excluded crate");

let reads = 0, files = 0;
for (const n of pathCrates) {
  const dir = dirOf.get(n);
  for (const f of git(ROOT, "ls-files", "--", `${dir}/*.rs`, `${dir}/**/*.rs`).split("\n").filter(Boolean)) {
    // (a nested crate's files belong to it: it's checked when it's in the closure)
    const owner = [...dirOf.values()].filter((d) => f.startsWith(d + "/")).sort((a, b) => b.length - a.length)[0];
    if (owner !== dir) continue;
    files++;
    for (const p of readsOf(f, readFileSync(join(ROOT, f), "utf8"), dir)) {
      const x = excludedBy(p);
      if (x) {
        reads++;
        ok(false, `${f} (crate ${n}, built into a module via ${reach.get(n).join(" -> ")}) reads ${p}, but SOURCE_EXCLUDED in scripts/wasm-modules.mjs takes ${x.path} out of the wasm source: remove that exclusion, or the read`);
      }
    }
  }
}
ok(reads === 0, `no file of the modules' crates reads an excluded path (${files} files)`);

// --- the key, in a scratch repository ---
{
  const repo = mkdtempSync(join(tmpdir(), "wasm-source-"));
  try {
    const put = (p, text) => { mkdirSync(dirname(join(repo, p)), { recursive: true }); writeFileSync(join(repo, p), text); };
    git(repo, "init", "-q");
    git(repo, "config", "user.email", "t@example.invalid");
    git(repo, "config", "user.name", "t");
    put("engine/Cargo.toml", "[workspace]\n");
    put("engine/arith/src/lib.rs", "pub fn a() {}\n");
    put("engine/py/Cargo.toml", '[package]\nname = "py"\n');
    put("engine/py/python/sagebrush/_sagelib/x.py", "x = 1\n");
    put("engine/py/test_x.py", "def test(): pass\n");
    put("scripts/build-engine.mjs", "//\n");
    git(repo, "add", "-A");
    git(repo, "commit", "-qm", "a");
    const base = sourceOf(repo);
    const keyBase = sourceKey(repo, {}).key;
    const commit = (p, text, msg) => { put(p, text); git(repo, "commit", "-qam", msg); return sourceOf(repo); };

    put("engine/py/python/sagebrush/_sagelib/x.py", "x = 2\n");
    const k = sourceKey(repo, {});
    ok(!k.dirty && k.key === keyBase, "engine-cache: an uncommitted _sagelib edit leaves the key and the clean state alone");
    ok(commit("engine/py/python/sagebrush/_sagelib/x.py", "x = 2\n", "py") === base, "a committed _sagelib edit leaves the wasm source unchanged");
    ok(commit("engine/py/test_x.py", "def test(): assert 1\n", "t") === base, "an engine/py test edit leaves it unchanged");
    put("engine/py/Cargo.toml", '[package]\nname = "py"\nversion = "1"\n');
    ok(sourceKey(repo, {}).dirty, "engine-cache: an uncommitted edit to engine/py/Cargo.toml counts");
    const manifest = commit("engine/py/Cargo.toml", '[package]\nname = "py"\nversion = "1"\n', "m");
    ok(manifest !== base, "an edit to engine/py/Cargo.toml changes the source (it can change Cargo.lock's resolution)");
    ok(commit("engine/arith/src/lib.rs", "pub fn a() { }\n", "r") !== manifest, "an edit to any other engine crate changes it");
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
}

if (failed) {
  console.error(`${failed} check(s) failed`);
  process.exit(1);
}
console.log("wasm source exclusions: all checks passed");
