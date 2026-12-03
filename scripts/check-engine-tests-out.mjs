// A crate's integration tests (engine/<crate>/tests/) are never part of a build: the wasm source leaves them out
// (wasm-modules.mjs's sourceOf, design/wasm-artifacts.md), and engine-cache keys builds by that source, so a build
// that read a file under tests/ would be cached under a key that doesn't change when the file does, and a cache hit
// would never show it.  This census reads the engine's own text, nothing built:
//   - no engine build.rs names tests (a build script could read or generate from them);
//   - no path in an engine Cargo.toml points into a tests/ directory, outside a [[test]] or [[bench]] table (a [lib],
//     [[bin]], [[example]], build = or a dependency's path there would build from it);
//   - no include!, include_str!, include_bytes! or #[path] in a crate's src/ resolves into a tests/ directory;
//   - no string in a crate's src/ names a tests/ path (an env!("CARGO_MANIFEST_DIR") join, a concat!).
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
  for (const f of files.filter((f) => f.endsWith(`${sep}build.rs`))) {
    readFileSync(f, "utf8").split("\n").forEach((l, i) => {
      if (/\btests\b/.test(l)) findings.push(`${rel(f)}:${i + 1}: a build script names tests`);
    });
  }
  for (const f of files.filter((f) => f.endsWith(`${sep}Cargo.toml`))) {
    let table = "";
    readFileSync(f, "utf8").split("\n").forEach((l, i) => {
      const h = /^\s*\[\[?\s*([^\]]+?)\s*\]\]?/.exec(l);
      if (h) table = h[1];
      // (path = or build = anywhere, a dependency's inline table included)
      for (const [, key, v] of l.matchAll(/\b(path|build)\s*=\s*"([^"]*)"/g)) {
        if (TESTS.test(v) && !(key === "path" && (table === "test" || table === "bench"))) findings.push(`${rel(f)}:${i + 1}: ${key} = "${v}" points into tests/ (in [${table}])`);
      }
    });
  }
  for (const f of files.filter((f) => f.endsWith(".rs") && rel(f).split("/")[2] === "src")) {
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
