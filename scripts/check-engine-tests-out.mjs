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
// Cargo.toml strings are read in both TOML quotings ("basic" and 'literal').  Paths are resolved and compared with the
// excluded roots themselves (engine/<crate>/tests/), so src/tests/, which is kept, is never reported by them.  Its limits,
// as a text census: a path built from pieces that each look innocent (concat!("te", "sts/")) or computed by a build
// script isn't followed; a build script naming tests at all, and any other string naming a tests/ path, are reported
// conservatively, even when what they name is kept.
//   node scripts/check-engine-tests-out.mjs        (exits 1 naming each finding)
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, dirname, join, normalize, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
// (what the wasm source leaves out, repository-relative: a crate's own tests/, as #3626's SOURCE_EXCLUDE; a tests/
// deeper down, src/tests/ say, is compiled with its crate and stays in the source)
const EXCLUDED = /^engine\/[^/]+\/tests(\/|$)/;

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
  const excluded = (p) => EXCLUDED.test(rel(normalize(p)));
  const findings = [];
  const files = walk(engine);
  // (the build scripts: each build.rs, and each target a Cargo.toml's build = names, read below)
  const scripts = new Set(files.filter((f) => f.endsWith(`${sep}build.rs`)));
  // (files a [lib] or [[bin]] path names: compiled, so read below even under examples/ or benches/)
  const compiled = new Set();
  for (const f of files.filter((f) => f.endsWith(`${sep}Cargo.toml`))) {
    let table = "";
    const text = readFileSync(f, "utf8");
    // (comments out, line by line, quoted strings kept: a ] or a path in a comment is no entry)
    const clean = text.split("\n").map((l) => l.replace(/("(?:[^"\\]|\\.)*"|'[^']*')|#.*$/g, (m, q) => q ?? "")).join("\n");
    // (workspace members and default-members: a TOML array of strings, over any number of lines)
    for (const m of clean.matchAll(/\b(members|default-members)\s*=\s*\[([^\]]*)\]/g)) {
      const line = clean.slice(0, m.index).split("\n").length;
      for (const [, dq, sq] of m[2].matchAll(/"([^"]*)"|'([^']*)'/g)) {
        const v = dq ?? sq;
        if (excluded(join(dirname(f), v))) findings.push(`${rel(f)}:${line}: ${m[1]} entry "${v}" lies under a tests/ directory`);
      }
    }
    clean.split("\n").forEach((l, i) => {
      const h = /^\s*\[\[?\s*([^\]]+?)\s*\]\]?/.exec(l);
      if (h) table = h[1];
      // (path = or build = anywhere, a dependency's inline table included)
      for (const [, key, dq, sq] of l.matchAll(/\b(path|build)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
        const v = dq ?? sq;
        if (key === "build") scripts.add(join(dirname(f), v));
        if (key === "path" && (table === "lib" || table === "bin")) compiled.add(normalize(join(dirname(f), v)));
        if (excluded(join(dirname(f), v)) && !(key === "path" && (table === "test" || table === "bench"))) findings.push(`${rel(f)}:${i + 1}: ${key} = "${v}" points into tests/ (in [${table}])`);
      }
    });
  }
  for (const f of [...scripts].filter((f) => existsSync(f) && statSync(f).isFile())) {
    readFileSync(f, "utf8").split("\n").forEach((l, i) => {
      if (/\btests\b/.test(l)) findings.push(`${rel(f)}:${i + 1}: a build script names tests`);
    });
  }
  // (every .rs file but a crate's own integration tests, examples and benches, which may name tests/ freely; and any
  // file there that is compiled all the same, by a [lib] or [[bin]] path or a #[path] from a file read here)
  const queue = [...files.filter((f) => f.endsWith(".rs") && !/^engine\/[^/]+\/(tests|examples|benches)\//.test(rel(f))), ...compiled];
  const read = new Set();
  while (queue.length) {
    const f = queue.shift();
    if (read.has(f) || !existsSync(f) || !statSync(f).isFile()) continue;
    read.add(f);
    readFileSync(f, "utf8").split("\n").forEach((l, i) => {
      // (an include or #[path] resolved, from the file's directory or, for #[path] in a non-root module, from its
      // module directory: either reaching an excluded tests/ is a finding)
      const args = new Set();
      for (const [, what, p] of l.matchAll(/(include(?:_str|_bytes)?!\s*\(|#\[\s*path\s*=)\s*"([^"]*)"/g)) {
        args.add(p);
        const from = [dirname(f), join(dirname(f), basename(f, ".rs"))];
        if (from.some((d) => excluded(join(d, p)))) findings.push(`${rel(f)}:${i + 1}: ${what.replace(/\s+/g, "")} "${p}" reaches a tests/ directory`);
        if (what.startsWith("#")) for (const d of from) queue.push(normalize(join(d, p)));
      }
      // (any other string naming a tests/ path: its base can't be known, an env!("CARGO_MANIFEST_DIR") join say, so
      // this is conservative and may report a src/tests/ path that is kept; an include's own argument is judged above)
      for (const [, s] of l.matchAll(/"((?:[^"\\]|\\.)*)"/g)) {
        if (!args.has(s) && /(^|\/)tests\//.test(s)) findings.push(`${rel(f)}:${i + 1}: the string "${s}" names a tests/ path`);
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
