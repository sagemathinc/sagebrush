// A crate's integration tests (engine/<crate>/tests/) are never part of a build: the wasm source leaves them out
// (wasm-modules.mjs's sourceOf, design/wasm-artifacts.md), and engine-cache keys builds by that source, so a build
// that read a file under tests/ would be cached under a key that doesn't change when the file does, and a cache hit
// would never show it.  This census reads the engine's own text, nothing built:
//   - no engine build script names tests (it could read or generate from them): every build.rs, and every file a
//     Cargo.toml's build = names;
//   - no path in an engine Cargo.toml points into a tests/ directory, outside a [[test]] or [[bench]] table (a [lib],
//     [[bin]], [[example]], build = or a dependency's path there would build from it), and no workspace members or
//     default-members entry lies under one (a crate there would be built);
//   - no include!, include_str!, include_bytes! or #[path] in any engine .rs file outside a crate's own tests/,
//     examples/ and benches/ (src/, a crate-root lib.rs, a nested crate, build.rs; those three are built only for
//     cargo test, run --example and bench, never into a library) resolves into a tests/ directory;
//   - no string in such a file names a tests/ path (an env!("CARGO_MANIFEST_DIR") join, a concat!).
// Cargo.toml strings are read in both TOML quotings ("basic" and 'literal').  A text census can't follow a path built
// from pieces that each look innocent (concat!("te", "sts/")), or a build script that computes one: those are its limit.
//   node scripts/check-engine-tests-out.mjs        (exits 1 naming each finding)
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, normalize, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
// (a path segment named tests: the directory itself, or anything under it)
const TESTS = /(^|[\\/])tests([\\/]|$)/;

function walk(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "target" || e.name === "node_modules" || e.name.startsWith(".")) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

// Returns the findings, each "file:line: what" (repository-relative); [] when the engine keeps tests/ out of builds.
export function engineTestsOut(root = ROOT) {
  const engine = join(root, "engine");
  const rel = (p) => relative(root, p).split(sep).join("/");
  const findings = [];
  const files = walk(engine);
  // (the build scripts: each build.rs, and each target a Cargo.toml's build = names, read below)
  const scripts = new Set(files.filter((f) => f.endsWith(`${sep}build.rs`)));
  for (const f of files.filter((f) => f.endsWith(`${sep}Cargo.toml`))) {
    let table = "";
    const text = readFileSync(f, "utf8");
    // (workspace members and default-members: a TOML array of strings, over any number of lines)
    for (const m of text.matchAll(/\b(members|default-members)\s*=\s*\[([^\]]*)\]/g)) {
      const line = text.slice(0, m.index).split("\n").length;
      for (const [, dq, sq] of m[2].matchAll(/"([^"]*)"|'([^']*)'/g)) {
        const v = dq ?? sq;
        if (TESTS.test(v)) findings.push(`${rel(f)}:${line}: ${m[1]} entry "${v}" lies under a tests/ directory`);
      }
    }
    text.split("\n").forEach((l, i) => {
      const h = /^\s*\[\[?\s*([^\]]+?)\s*\]\]?/.exec(l);
      if (h) table = h[1];
      // (path = or build = anywhere, a dependency's inline table included)
      for (const [, key, dq, sq] of l.matchAll(/\b(path|build)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
        const v = dq ?? sq;
        if (key === "build") scripts.add(join(dirname(f), v));
        if (TESTS.test(v) && !(key === "path" && (table === "test" || table === "bench"))) findings.push(`${rel(f)}:${i + 1}: ${key} = "${v}" points into tests/ (in [${table}])`);
      }
    });
  }
  for (const f of [...scripts].filter((f) => existsSync(f) && statSync(f).isFile())) {
    readFileSync(f, "utf8").split("\n").forEach((l, i) => {
      if (/\btests\b/.test(l)) findings.push(`${rel(f)}:${i + 1}: a build script names tests`);
    });
  }
  // (every .rs file but a crate's own integration tests, examples and benches, which may name tests/ freely)
  for (const f of files.filter((f) => f.endsWith(".rs") && !/^engine\/[^/]+\/(tests|examples|benches)\//.test(rel(f)))) {
    readFileSync(f, "utf8").split("\n").forEach((l, i) => {
      for (const [, what, p] of l.matchAll(/(include(?:_str|_bytes)?!\s*\(|#\[\s*path\s*=)\s*"([^"]*)"/g)) {
        const to = normalize(join(dirname(f), p));
        if (TESTS.test(relative(engine, to)) || TESTS.test(p)) findings.push(`${rel(f)}:${i + 1}: ${what.replace(/\s+/g, "")} "${p}" reaches a tests/ directory`);
      }
      for (const [, s] of l.matchAll(/"((?:[^"\\]|\\.)*)"/g)) {
        if (/(^|\/)tests\//.test(s)) findings.push(`${rel(f)}:${i + 1}: the string "${s}" names a tests/ path`);
      }
    });
  }
  return [...new Set(findings)];
}

if (process.argv[1] && fileURLToPath(import.meta.url) === normalize(process.argv[1])) {
  if (!existsSync(join(ROOT, "engine")) || !statSync(join(ROOT, "engine")).isDirectory()) throw new Error("check-engine-tests-out: no engine/ here");
  const f = engineTestsOut();
  for (const x of f) console.log("FAIL", x);
  console.log(f.length ? `${f.length} finding(s): a build reaches a crate's tests/` : "the engine keeps every crate's tests/ out of its builds");
  process.exit(f.length ? 1 : 0);
}
