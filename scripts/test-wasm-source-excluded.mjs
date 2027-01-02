#!/usr/bin/env node
// ci: inline (ci.yml)
// The wasm source leaves out SOURCE_EXCLUDED (scripts/wasm-modules.mjs): engine/py, less its Cargo.toml; and
// SOURCE_EXCLUDED_TESTS: each engine crate's integration tests, engine/<crate>/tests/.  That's only right while no
// module is built from them, so this holds it to the truth, in the checks job of every ci run:
//   1. the module crates: each scripts/build-*.mjs in SOURCE_PATHS names the crate it builds (cargo -p NAME);
//   2. their dependency closure, from engine/Cargo.lock (every edge, any target or feature: a superset of the build),
//      has no crate whose directory is an excluded path or under one;
//   3. no file of a crate in that closure includes or names an excluded path: include_str!/include_bytes!/include!
//      and #[path] in its .rs files, and any string literal in a build.rs, resolved from where they're read; nor does
//      a path or build script in its Cargo.toml, a tracked symlink of the source, or a build script of the modules.
//      (A crate's tests/ may read tests/, and so may its examples/ and benches/, which no module is built from either:
//      so no other file may read those two, or it could reach tests/ through them.)
//   4. what 3 can't resolve fails closed.  A build script runs any code, so a module crate has none but those in
//      REVIEWED_BUILD_SCRIPTS, by content.  No source file sits in a crate's own directory, where "mod tests;" would be
//      the integration tests.  And a string that names a tests/, examples/ or benches/ directory in a file compiled into
//      a module, however its path is put together ("{root}/tests/a.txt"), fails unless it's in REVIEWED_NAMES or is
//      the plain argument of an include or #[path] with no "..", which stays under the file's own directory.
// A failure names the module crate, the crate and the file, and says to remove the exclusion or the new edge.
// Then the key itself, in a scratch repository: an edit under engine/py leaves the source (and engine-cache.mjs's
// key) unchanged, and so does one under a crate's tests/; an edit to engine/py/Cargo.toml, or to any other engine path,
// changes it.  And the ids of trees git can hold but no checkout has: empty ones.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, normalize, posix } from "node:path";
import { ROOT, SOURCE_EXCLUDED, SOURCE_PATHS, SOURCE_RULES, inCrateTests, sourceIds, sourceOf, sourcePathspecs, sourceRulesOf } from "./wasm-modules.mjs";
import { sourceKey } from "./engine-cache.mjs";

let failed = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? "ok  " : "FAIL"} ${msg}`);
  if (!cond) failed++;
};
const git = (root, ...args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: 1 << 30 }).trim();

// Read and found to read nothing the source leaves out; an entry that's no longer there fails too.
// The build scripts of the modules' crates: { file, sha256 (of its text), why }.  None today.
const REVIEWED_BUILD_SCRIPTS = [];
// Strings naming a tests/, examples/ or benches/ directory in a file compiled into a module: { file, lit, why }.
const REVIEWED_NAMES = [
  { file: "engine/interrupt/src/progress.rs", lit: "tests", why: "a progress unit, \"12 tests\"" },
  ...["tests", "examples", "benches"].map((lit) => ({ file: "engine/poly/src/l2.rs", lit, why: "a unit test's list of directories its walk skips" })),
  // (an integration test, which cargo builds for "cargo test" alone; and cloud-core's tests/ stays in the source, as only
  //  engine's crates' are left out)
  ...["/tests/vectors", "a made-up volume, its key made up with it (cloud-core/tests/vectors.rs)"].map((lit) => ({ file: "cloud-core/tests/vectors.rs", lit, why: "cloud-core's own integration test, in no module: where its volumes lie, and a note it writes into one" })),
];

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
// (a crate's tests/ directory itself counts: a build.rs could list it)
export function excludedBy(path, excluded = SOURCE_EXCLUDED) {
  const p = posix.normalize(path).replace(/\/$/, "");
  for (const x of excluded) {
    if (p === x.path) return x;
    if (p.startsWith(x.path + "/") && !x.keep.includes(p.slice(x.path.length + 1))) return x;
  }
  if (inCrateTests(`${p}/x`)) return { path: p.split("/").slice(0, 3).join("/"), keep: [] };
  return null;
}
// A file cargo builds only as an example or a bench, engine/<crate>/examples/ or benches/: in no module.
export const isExample = (path) => /^engine\/[^/]+\/(?:examples|benches)(?:\/|$)/.test(posix.normalize(path));
// The paths a Cargo.toml builds or depends on (path = "...", build = "..."), repository-relative, but not those of its
// tests, examples and benches, nor its dev-dependencies': none of them is built for a module.
export function manifestReads(text, dir) {
  const out = [];
  let section = "";
  for (const line of text.split("\n")) {
    const s = /^\s*(\[[^\]]*\]+)/.exec(line);
    if (s) section = s[1].replace(/\s/g, "");
    if (/^\s*#/.test(line) || /^\[\[(?:test|example|bench)\]\]$|dev-dependencies/.test(section)) continue;
    for (const m of line.matchAll(/\b(?:path|build)["']?\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) out.push(posix.normalize(posix.join(dir, m[1] ?? m[2])));
  }
  return out;
}
// The paths a source file may read, repository-relative, from its string literals ("...", r"...", r#"..."#), each
// resolved from the file's directory and from the crate's (include!/#[path] read from the first, a build.rs and
// CARGO_MANIFEST_DIR from the second). Every literal counts, not only an include!'s own argument: a macro or a
// format!/concat! can carry the path in pieces (Codex #13115 r1), so a literal that only names a piece of an excluded
// path is reported by `piecesOf` below, which fails closed.
// (the plain argument of an include or #[path], with no "..", is read from the file's directory alone: isOwnInclude)
export function readsOf(file, text, crateDir) {
  const out = [];
  const rel = (base, lit) => posix.normalize(posix.join(base, lit));
  for (const { lit, own } of literalsAt(text)) {
    if (!/[./]/.test(lit)) continue;
    if (own) { out.push(rel(posix.dirname(file), lit)); continue; }
    for (const part of [lit, ...(lit.includes("=") ? [lit.slice(lit.lastIndexOf("=") + 1)] : [])]) {
      const p = part.replace(/^\{\}/, "");
      out.push(rel(posix.dirname(file), p), rel(crateDir, p.replace(/^\//, "")));
    }
  }
  return out;
}
// The string literals of a Rust source, read the way rustc lexes them (Codex #13115 r2): "...", b"...", c"...", and raw
// r"...", r#"..."#, br/cr forms. A char literal is skipped whole ('"', '\'', '\u{22}'), so a double quote inside it
// doesn't start a string and hide the literals after it; a lifetime or label ('a) is a single quote with no closing one;
// line comments and (nested) block comments are skipped, so an apostrophe or quote in a comment can't desynchronize
// the scan either. An unterminated literal or comment ends the scan, keeping what was read before it.
const CHAR_LIT = /'(?:\\(?:u\{[0-9a-fA-F_]{1,8}\}|x[0-9a-fA-F]{2}|[^\n])|[^\\'\n\r])'/uy;
const RAW_START = /(?:b|c)?r(#*)"/y;
const STR_START = /(?:b|c)?"/y;
export const literals = (text) => literalsAt(text).map((l) => l.lit);
// Is the literal between `before` and `after` the whole argument of include!/include_str!/include_bytes! or #[path = ...],
// with no ".."?  rustc reads it from the directory of the file it's in (of the call, for a macro's; of the inline module,
// for a #[path] in one), so never from a directory above.
const isOwnInclude = (lit, before, after) =>
  !/^\/|(?:^|[/\\])\.\.(?:[/\\]|$)|[\\{}]/.test(lit) && (/\binclude(?:_str|_bytes)?\s*!\s*[([{]\s*$/.test(before) ? /^\s*,?\s*[)\]}]/ : /#!?\s*\[\s*path\s*=\s*$/.test(before) ? /^\s*\]/ : /$^/).test(after);
function literalsAt(text) {
  const out = [];
  const push = (lit, from, to, raw) => out.push({ lit, raw, own: isOwnInclude(lit, text.slice(Math.max(0, from - 200), from), text.slice(to, to + 200)) });
  const ident = (c) => c !== undefined && /[\p{XID_Continue}]/u.test(c);
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === "/" && text[i + 1] === "/") { const e = text.indexOf("\n", i); i = e < 0 ? text.length : e + 1; continue; }
    if (ch === "/" && text[i + 1] === "*") {
      let depth = 1; i += 2;
      while (i < text.length && depth) {
        if (text[i] === "/" && text[i + 1] === "*") { depth++; i += 2; } else if (text[i] === "*" && text[i + 1] === "/") { depth--; i += 2; } else i++;
      }
      continue;
    }
    if (ch === "'") {
      CHAR_LIT.lastIndex = i;
      const m = CHAR_LIT.exec(text);
      i = m ? i + m[0].length : i + 1; // (a char literal whole, else a lifetime or label's quote)
      continue;
    }
    if (!ident(text[i - 1])) {
      RAW_START.lastIndex = i;
      const r = RAW_START.exec(text);
      if (r) {
        const close = '"' + r[1];
        const start = i + r[0].length, end = text.indexOf(close, start);
        if (end < 0) break;
        push(text.slice(start, end), i, end + close.length, true);
        i = end + close.length;
        continue;
      }
      STR_START.lastIndex = i;
      const s = STR_START.exec(text);
      if (s) {
        let j = i + s[0].length;
        while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
        if (j >= text.length) break;
        push(text.slice(i + s[0].length, j), i, j + 1, false);
        i = j + 1;
        continue;
      }
    }
    i++;
  }
  return out;
}
// A literal that names a piece of an excluded path without resolving into it whole: a parent step (..) and, later, the
// excluded directory's own name as a path segment ("../../py/fixtures/" in a macro, "{}/../py/x.json" in a format!);
// in a build.rs, the name as a segment at all (format!("{}/{}", dir, "py")). The crate path makes these reads.
export function piecesOf(file, text, excluded = SOURCE_EXCLUDED) {
  const hits = [];
  const build = posix.basename(file) === "build.rs";
  for (const lit of literals(text)) {
    const segs = lit.split(/[\/\\]/);
    for (const x of excluded) {
      const base = posix.basename(x.path);
      const at = segs.indexOf(base);
      if (at < 0) continue;
      if (segs.slice(0, at).includes("..") || (build && (segs.length === 1 || segs.includes("..") || /\{\}/.test(lit)))) hits.push({ lit, x });
    }
  }
  return hits;
}

// Does a string name a tests/, examples/ or benches/ directory: the whole of it, or with a slash or a format
// placeholder on either side?  (not prose, "12 tests", nor a Rust path, "a::tests::b")
const NAMES_DIR = /^\s*(?:tests|examples|benches)\s*$|[/\\{}$](?:tests|examples|benches)(?![\w-])|(?<![\w-])(?:tests|examples|benches)[/\\{}$]/;
// (an ordinary literal's escapes that could hide a letter or a line end: \x74, \u{74}, a backslash at the line's end)
const unescaped = (lit) => lit.replace(/\\\r?\n\s*/g, "").replace(/\\(?:x([0-9a-fA-F]{2})|u\{([0-9a-fA-F_]+)\})/g, (_, x, u) => { const c = parseInt((x ?? u).replace(/_/g, ""), 16); return c <= 0x10ffff ? String.fromCodePoint(c) : ""; });
export const namedDirs = (text) => literalsAt(text).filter(({ lit, raw, own }) => !own && (NAMES_DIR.test(lit) || (!raw && NAMES_DIR.test(unescaped(lit))))).map(({ lit }) => lit);
// The build script of a crate whose Cargo.toml is `text`: its [package] build = "...", else build.rs when `has` says the
// crate has one; null for none or build = false.  A build key that can't be read is reported as it is: it's on no list.
export function buildScriptOf(text, dir, has) {
  const pkg = /^\s*\[\s*package\s*\]([\s\S]*?)(?=^\s*\[|(?![\s\S]))/m.exec(text)?.[1] ?? "";
  const m = /^\s*(?:build|"build"|'build')\s*=\s*(.*)$/m.exec(pkg) ?? /^\s*package\s*\.\s*build\s*=\s*(.*)$/m.exec(text);
  if (!m) return has(posix.join(dir, "build.rs")) ? posix.join(dir, "build.rs") : null;
  const v = m[1].replace(/\s+#.*$/, "").trim();
  if (v === "false") return null;
  const q = /^(?:"([^"\\]*)"|'([^']*)')$/.exec(v);
  return q ? posix.normalize(posix.join(dir, q[1] ?? q[2])) : `${dir}/Cargo.toml build = ${v}`;
}

// A Cargo.toml's [package] name, with either TOML string quote (name = "x" or name = 'x'); null when there is none.
export function packageName(text) {
  const m = /^\[package\][^[]*?^name\s*=\s*(?:"([^"]+)"|'([^']+)')/ms.exec(text);
  return m ? (m[1] ?? m[2]) : null;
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
  const r9 = readsOf("engine/arith/src/lib.rs", 'static B: &[u8] = include_bytes!(concat!(env!("CARGO_MANIFEST_DIR"), r"/../py/a.bin"));', "engine/arith");
  ok(r9.some((p) => excludedBy(p, ex)), "planted: a raw string inside concat!(env!(\"CARGO_MANIFEST_DIR\"), r\"...\") is caught (#13117)");
  const mac = 'macro_rules! fixture { ($name:literal) => { include_str!(concat!("../../py/fixtures/", $name, ".json")) }; }';
  ok(piecesOf("engine/nd/src/lib.rs", mac, ex).length > 0, "planted: an include_str! through a fixture macro, its path in pieces, is caught (Codex #13115 r1)");
  const fmt = 'let p = format!("{}/../py/fixtures/matrix_checks_sage.json", env!("CARGO_MANIFEST_DIR"));';
  ok(piecesOf("engine/nd/build.rs", fmt, ex).length > 0, "planted: a format!-built path in a build.rs is caught");
  ok(piecesOf("engine/nd/build.rs", 'let p = Path::new(&dir).join("..").join("py");', ex).length > 0, "planted: a build.rs joining \"..\" and \"py\" is caught");
  ok(piecesOf("engine/nd/src/lib.rs", 'let s = "copy"; let t = "python"; let u = "../pyx/a";', ex).length === 0, "planted: other words and paths aren't caught");
  // (Codex #13115 r2: a char literal holding a double quote, before an include_str!, hid it from the scan)
  const svg = "fn quote(c: char) -> bool { c == '\"' }\nconst PALETTE: &str = include_str!(\"../../py/fixtures/sage_colors.json\");\npub fn parse() {}";
  ok(readsOf("engine/raster/src/svg.rs", svg, "engine/raster").some((p) => excludedBy(p, ex)), "planted: an include_str! after the char literal '\"' is caught (Codex #13115 r2)");
  const tricky = [
    "let a = '\\''; let b = '\\\\'; let c = '\\u{22}'; let d = '\\x22'; let e = b'\"';",
    "fn f<'a>(x: &'a str) -> &'a str { 'outer: loop { break 'outer x; } }",
    "// it's a \"comment with an apostrophe and a quote\n/* nested /* it's \" */ still */",
    'let g = br#"raw " bytes"#; let h = c"cstr"; let i = b"by\\"tes";',
  ].join("\n");
  const lits = literals(tricky + '\nconst P: &str = include_str!("../../py/x.json");');
  ok(lits.at(-1) === "../../py/x.json" && lits.includes('raw " bytes') && lits.includes("cstr") && lits.includes('by\\"tes') && !lits.some((l) => /comment|still/.test(l)),
    `planted: escaped and quote char literals, lifetimes, labels, comments with quotes, raw/byte/C strings don't hide a later literal (${JSON.stringify(lits)})`);
  // (each crate's tests/)
  ok(excludedBy("engine/arith/tests/a.rs") && excludedBy("engine/arith/tests") && excludedBy("engine/arith/tests/data/x.txt") && !excludedBy("engine/arith/src/tests/a.rs") && !excludedBy("engine/arith/src/tests.rs") && !excludedBy("engine/tests/src/a.rs") && !excludedBy("engine/arith/testsx/a.rs") && !excludedBy("cloud-core/tests/a.rs"),
    "planted: excludedBy takes engine/<crate>/tests and below, but not src/tests, a crate named tests, testsx, or cloud-core/tests");
  const reads = (file, text) => readsOf(file, text, "engine/arith").some((p) => excludedBy(p));
  ok(reads("engine/arith/src/lib.rs", 'const T: &str = include_str!("../tests/data/a.txt");') && reads("engine/arith/src/a/b.rs", '#[path = "../../tests/common.rs"] mod common;') &&
    reads("engine/arith/src/lib.rs", 'static B: &[u8] = include_bytes!(concat!(env!("CARGO_MANIFEST_DIR"), "/tests/a.bin"));') && reads("engine/arith/src/lib.rs", 'include!("../../group/tests/t.rs");') && reads("engine/arith/build.rs", 'println!("cargo:rerun-if-changed=tests/a.txt");'),
    "planted: include_str!, #[path], include_bytes! via CARGO_MANIFEST_DIR, a sibling crate's include!, and a build.rs, each into a tests/, are caught");
  const own = [{ path: "engine/arith/tests", keep: [] }];
  ok(piecesOf("engine/arith/build.rs", 'let p = dir.join("tests");', own).length > 0 && piecesOf("engine/arith/src/lib.rs", 'mod tests { const S: &str = "tests"; }', own).length === 0, "planted: a build.rs joining \"tests\" is caught; the word in a source file isn't");
  const toml = '[package]\nbuild = "tests/build.rs"\n[lib]\npath = "src/lib.rs"\n[[test]]\npath = "tests/a.rs"\n[dev-dependencies]\nh = { path = "tests/helper" }\n[dependencies]\nk = { path = "../group/tests/k" }\n';
  ok(manifestReads(toml, "engine/arith").filter((p) => excludedBy(p)).join() === "engine/arith/tests/build.rs,engine/group/tests/k", "planted: a manifest's build script or dependency in a tests/ is caught; its [[test]] and dev-dependencies aren't");
  ok(isExample("engine/group/examples/a.rs") && isExample("engine/group/benches") && !isExample("engine/group/src/examples/a.rs"), "planted: isExample takes a crate's own examples/ and benches/ only");
  // (fail closed: Codex on #22517, a build.rs reading format!("{root}/tests/fixtures/rows.txt"))
  const named = (t) => namedDirs(t).length;
  for (const [t, what] of [['format!("{root}/tests/fixtures/rows.txt")', "a named placeholder"], ['format!("{}/tests/a", d)', "a positional one"], ['format!("{0}/tests/a", d)', "a numbered one"], ['format!("{root:?}{sep}tests{sep}a")', "placeholders on both sides"],
    ['dir.join("tests")', "a join's piece"], ['r#"{root}/tests/a"#', "a raw string"], ['concat!("../", "tests/a.txt")', "a concat!'s piece"], ['"/\\x74ests/a"', "an escaped letter"], ['"/te\\\n   sts/a"', "a line continuation"], ['"C:\\\\x\\\\tests\\\\a"', "backslashes"],
    ['include_str!("../tests/a.txt")', "an include with .."], ['include_str!("/w/tests/a.txt")', "an absolute include"], ['format!("{root}/examples/a.rs")', "examples/"], ['include!(concat!(env!("CARGO_MANIFEST_DIR"), "/benches/a.rs"))', "benches/"]])
    ok(named(t) > 0, `planted: a string naming the directory is caught: ${what}`);
  for (const [t, what] of [['include_str!("tests/rows.txt")', "an include under the file's own directory"], ['#[path = "tests/a.rs"] mod a;', "a #[path] there"], ['assert!(x, "{} tests", n)', "prose"], ['"ntt32::tests::a"', "a Rust path"], ['"mytests/a latests/b tests-x/c"', "other words"], ['// "{root}/tests/a"\n', "a comment"]])
    ok(named(t) === 0, `planted: not caught: ${what}`);
  ok(!reads("engine/arith/src/wasm.rs", 'const R: &str = include_str!("tests/rows.txt");') && reads("engine/arith/lib.rs", 'const R: &str = include_str!("tests/rows.txt");') && reads("engine/arith/src/a.rs", 'const R: &str = include_str!("../tests/rows.txt");'),
    "planted: include_str!(\"tests/rows.txt\") reads src/tests/ from src/wasm.rs, and the crate's tests/ from its own directory");
  const bs = (t, file) => buildScriptOf(t, "engine/a", (f) => f === file);
  ok(bs("[package]\nname = \"a\"\n", "engine/a/build.rs") === "engine/a/build.rs" && bs("[package]\nname = \"a\"\n") === null && bs('[package]\nbuild = "gen/main.rs" # x\n[lib]\n') === "engine/a/gen/main.rs" && bs("[package]\nbuild = false\n", "engine/a/build.rs") === null &&
    bs('[package]\n"build" = ["a.rs", "b.rs"]\n')?.includes("a.rs") && bs('[dependencies]\nbuild = "1"\n') === null, "planted: a crate's build script is found by name or by default, and a build key that can't be read isn't none");
  ok(packageName("[package]\nname = 'matrix-shared'\n") === "matrix-shared" && packageName('[package]\nname = "a"\n') === "a" && packageName("[workspace]\n") === null, "planted: a manifest's name is read with either quote");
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
  const pkg = packageName(readFileSync(join(ROOT, f), "utf8"));
  if (pkg && !dirOf.has(pkg)) dirOf.set(pkg, posix.dirname(f));
}
for (const r of roots) ok(dirOf.has(r), `${r} is a crate under engine/ (${dirOf.get(r)})`);

const lock = parseLock(readFileSync(join(ROOT, "engine", "Cargo.lock"), "utf8"));
const reach = closure(lock, roots);
const pathCrates = [...reach.keys()].filter((n) => lock.get(n) && !lock.get(n).source);
// (fail closed: a path crate in the closure whose directory isn't known can't be checked, Codex #13115 r1)
const unknown = pathCrates.filter((n) => !dirOf.has(n));
ok(unknown.length === 0, `every path crate in the modules' closure has a Cargo.toml found under engine/${unknown.length ? `: not found for ${unknown.join(", ")} (via ${unknown.map((n) => reach.get(n).join(" -> ")).join("; ")})` : ""}`);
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
const usedNames = new Set(), usedScripts = new Set();
const sha = (f) => createHash("sha256").update(readFileSync(join(ROOT, f))).digest("hex");
// (cloud-core/ is a crate of its own, outside engine/'s workspace and lock file: its files are read the same way)
const scanned = [...pathCrates.map((n) => ({ n, dir: dirOf.get(n), via: reach.get(n).join(" -> ") })), { n: "sagebrush-cloud-core", dir: "cloud-core", via: "sagebrush-cloud-core" }];
const bad = (what, p, x) => {
  reads++;
  ok(false, `${what} reads ${p}, but scripts/wasm-modules.mjs takes ${x.path} out of the wasm source: remove that exclusion, or the read`);
};
for (const { n, dir, via } of scanned) {
  const manifest = readFileSync(join(ROOT, dir, "Cargo.toml"), "utf8");
  const script = buildScriptOf(manifest, dir, (f) => existsSync(join(ROOT, f)));
  if (script) {
    const r = REVIEWED_BUILD_SCRIPTS.find((x) => x.file === script && existsSync(join(ROOT, script)) && x.sha256 === sha(script));
    if (r) usedScripts.add(r);
    else { reads++; ok(false, `${script} is the build script of ${n} (built into a module via ${via}), and it can read anything: once it's read and found to read no crate's tests/, nor engine/py, list it with its sha256 in REVIEWED_BUILD_SCRIPTS`); }
  }
  for (const p of manifestReads(manifest, dir)) if (excludedBy(p)) bad(`${dir}/Cargo.toml (built into a module via ${via})`, p, excludedBy(p));
  for (const f of git(ROOT, "ls-files", "--", `${dir}/*.rs`, `${dir}/**/*.rs`).split("\n").filter(Boolean)) {
    // (a nested crate's files belong to it: it's checked when it's in the closure)
    const owner = [...dirOf.values()].filter((d) => f.startsWith(d + "/")).sort((a, b) => b.length - a.length)[0];
    if ((owner ?? dir) !== dir) continue;
    if (inCrateTests(f)) continue; // (out of the source itself, and in no module unless a file read here reads it)
    files++;
    const example = isExample(f);
    const text = readFileSync(join(ROOT, f), "utf8");
    if (posix.dirname(f) === dir && f !== script) { reads++; ok(false, `${f} is a source file in the crate's own directory, where a module named tests is its integration tests: move it into src/`); }
    if (!example)
      for (const lit of namedDirs(text)) {
        const r = REVIEWED_NAMES.find((x) => x.file === f && x.lit === lit);
        if (r) { usedNames.add(r); continue; }
        reads++;
        ok(false, `${f} (crate ${n}, built into a module via ${via}) names a tests/, examples/ or benches/ directory in ${JSON.stringify(lit)}: the wasm source leaves out each crate's tests/, so read nothing there; if it reads none, list it in REVIEWED_NAMES`);
      }
    for (const { lit, x } of piecesOf(f, text, example ? SOURCE_EXCLUDED : [...SOURCE_EXCLUDED, { path: `${dir}/tests`, keep: [] }])) {
      reads++;
      ok(false, `${f} (crate ${n}, built into a module via ${via}) names a piece of ${x.path} in the literal ${JSON.stringify(lit)}, but SOURCE_EXCLUDED in scripts/wasm-modules.mjs takes ${x.path} out of the wasm source: remove that exclusion, or the read`);
    }
    for (const p of readsOf(f, text, dir)) {
      const x = excludedBy(p);
      if (x && !(example && inCrateTests(`${p}/x`))) bad(`${f} (crate ${n}, built into a module via ${via})`, p, x);
      if (!example && isExample(p)) {
        reads++;
        ok(false, `${f} (crate ${n}, built into a module via ${via}) reads ${p}, a crate's examples/ or benches/, whose own reads of tests/ this check allows: move what it reads`);
      }
    }
  }
}
// (cargo and the build scripts read a link's target)
for (const l of git(ROOT, "ls-files", "-s", "-z", "--", ...SOURCE_PATHS).split("\0").filter((l) => l.startsWith("120000 "))) {
  const f = l.slice(l.indexOf("\t") + 1), p = posix.join(posix.dirname(f), readlinkSync(join(ROOT, f)));
  if (!excludedBy(f) && excludedBy(p)) bad(`${f} (a symlink)`, p, excludedBy(p));
}
for (const s of SOURCE_PATHS.filter((p) => p.startsWith("scripts/")))
  if (/(?:^|[/"'`])tests(?:[/"'`]|$)/m.test(readFileSync(join(ROOT, s), "utf8"))) bad(s, "a tests/ directory", { path: "engine/<crate>/tests" });
for (const r of [...REVIEWED_NAMES.filter((x) => !usedNames.has(x)), ...REVIEWED_BUILD_SCRIPTS.filter((x) => !usedScripts.has(x))]) ok(false, `${r.file}${r.lit ? `, ${JSON.stringify(r.lit)}` : ""}: listed as reviewed, but not there any more, or changed: remove or renew the entry`);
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
    // (the same commit reads the same source whatever core.quotePath says: a non-ASCII name under engine/)
    put("engine/café.txt", "x\n");
    git(repo, "add", "-A");
    git(repo, "commit", "-qm", "c");
    git(repo, "config", "core.quotePath", "true");
    const quoted = sourceOf(repo);
    git(repo, "config", "core.quotePath", "false");
    ok(sourceOf(repo) === quoted, "core.quotePath doesn't change the source (Codex #13115 r1)");

    // each crate's tests/ (SOURCE_EXCLUDED_TESTS)
    const all = (msg) => { git(repo, "add", "-A"); git(repo, "commit", "-qm", msg); return sourceOf(repo); };
    const s0 = sourceOf(repo), k0 = sourceKey(repo, {});
    put("engine/arith/tests/deep/t.rs", "// t\n");
    ok(sourceKey(repo, {}).key === k0.key && !sourceKey(repo, {}).dirty, "engine-cache: an untracked file in a crate's tests/ leaves the key and the clean state alone");
    ok(git(repo, "status", "--porcelain", "--", ...sourcePathspecs(repo)) === "", "...and git status over the source's pathspecs (wasm-pins.mjs --from-local) shows nothing");
    ok(all("first tests/") === s0, "a crate's first tests/ leaves the source unchanged (none was excluded before)");
    put("engine/arith/tests/deep/t.rs", "// t2\n");
    ok(sourceKey(repo, {}).key === k0.key && !sourceKey(repo, {}).dirty, "engine-cache: an uncommitted edit there leaves them alone too");
    ok(all("edit a test") === s0, "a committed edit there leaves the source unchanged");
    const withTests = git(repo, "rev-parse", "HEAD");
    rmSync(join(repo, "engine/arith/tests"), { recursive: true });
    ok(all("no tests/") === s0, "the last tests/ removed leaves it unchanged");
    put("engine/arith/src/lib.rs", "pub fn b() {}\n");
    ok(sourceKey(repo, {}).dirty, "engine-cache: an uncommitted edit to the crate's src counts");
    let last = s0;
    for (const [p, what] of [["engine/arith/src/lib.rs", "an edit to a crate's src/"], ["engine/arith/src/tests/a.rs", "a tests/ inside src/ (compiled with its crate)"], ["engine/tests", "a file named engine/tests"],
      ["engine/arith/tests", "a FILE named engine/<crate>/tests"], ["engine/arith/examples/e.rs", "a crate's example"], ["cloud-core/tests/a.rs", "cloud-core's tests (not an engine crate)"]]) {
      put(p, "// changed\n");
      const s = all(what);
      ok(s !== last, `${what} changes the source`);
      last = s;
    }

    // Trees git can hold but no index or checkout can: explicitly empty ones, built with mktree.  An id depends on the
    // rules and on what is at the path, never on whether its listing is empty.
    const mktree = (lines) => execFileSync("git", ["-C", repo, "mktree", "-z"], { input: lines.map((l) => l + "\0").join(""), encoding: "utf8" }).trim();
    const EMPTY = mktree([]);
    // (the tree `tree` with `entry`, "<mode> <type> <id>" or null for none, at `path`)
    const graft = (tree, path, entry) => {
      const [name, ...rest] = path.split("/");
      const lines = tree ? git(repo, "ls-tree", "-z", tree).split("\0").filter(Boolean) : [];
      const sub = /^040000 tree ([0-9a-f]+)\t/.exec(lines.find((l) => l.endsWith(`\t${name}`)) ?? "")?.[1];
      const now = rest.length ? `040000 tree ${graft(sub, rest.join("/"), entry)}` : entry;
      return mktree([...lines.filter((l) => !l.endsWith(`\t${name}`)), ...(now ? [`${now}\t${name}`] : [])]);
    };
    const at = (path, entry, from = withTests) => git(repo, "commit-tree", "-m", path, graft(git(repo, "rev-parse", `${from}^{tree}`), path, entry));
    const idOf = (rev, p) => sourceIds(repo, rev)[SOURCE_PATHS.indexOf(p)];
    const empty = `040000 tree ${EMPTY}`, blob = git(repo, "rev-parse", `${withTests}:scripts/build-engine.mjs`);
    const cargo = at(".cargo", empty);
    ok(git(repo, "ls-tree", cargo, "--", ".cargo") !== "" && git(repo, "ls-tree", "-r", cargo, "--", ".cargo") === "", "the fixture: .cargo is in the commit, an explicitly empty tree");
    ok(idOf(cargo, ".cargo") === EMPTY && idOf(withTests, ".cargo") === "-", "an empty tree the rules exclude nothing under has its object id, not a listing's hash, and isn't absent");
    ok(sourceOf(repo, at("engine/arith/tests", empty)) === s0, "a crate's tests/ as an empty tree leaves the source unchanged");
    ok(sourceOf(repo, at("engine/new/tests", `040000 tree ${git(repo, "rev-parse", `${withTests}:engine/arith/tests`)}`)) === s0, "a crate directory holding only tests/ (a tree left empty) leaves it unchanged");
    const noEngine = at("engine", null), emptyEngine = at("engine", empty), onlyTests = at("engine/arith/tests/t.rs", `100644 blob ${blob}`, noEngine);
    ok(/^less-excluded:/.test(idOf(emptyEngine, "engine")) && idOf(emptyEngine, "engine") === idOf(onlyTests, "engine"), "engine/ empty and engine/ left empty by the exclusion have the same id, a listing's hash");
    ok(idOf(noEngine, "engine") === "-" && idOf(at("engine", `100644 blob ${blob}`), "engine") === blob, "...which is neither an absent engine's (-) nor a file's (its object id)");

    // the rules read as data (wasm-pins.mjs --pending-age hashes a pins commit's source by its own rules)
    const text = readFileSync(join(ROOT, "scripts", "wasm-modules.mjs"), "utf8"), line = /^export const SOURCE_EXCLUDED_TESTS = .*$/m;
    ok(JSON.stringify(sourceRulesOf(text)) === JSON.stringify({ modules: SOURCE_RULES.modules, paths: SOURCE_RULES.paths, excluded: SOURCE_RULES.excluded, tests: SOURCE_RULES.tests, version: SOURCE_RULES.version }), "this file's rules, read as data, are the ones it runs");
    const v2 = sourceRulesOf(text.replace(line, "").replace('"wasm-source v3"', '"wasm-source v2"'));
    ok(v2?.version === "wasm-source v2" && v2.tests.length === 0 && sourceOf(repo, withTests, v2) !== sourceOf(repo, `${withTests}~1`, v2), "under v2's rules, a test edit still changes the source, as it did when v2's pins were written");
    ok(sourceRulesOf(text.replace(line, "export const SOURCE_EXCLUDED_TESTS = [somewhere];")) === null, "a tests rule that can't be read exactly is no rule");
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
}

if (failed) {
  console.error(`${failed} check(s) failed`);
  process.exit(1);
}
console.log("wasm source exclusions: all checks passed");
