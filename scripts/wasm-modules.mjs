// The six WebAssembly modules in wasm/ and their pins (design/wasm-artifacts.md).
// wasm/pins.json holds each module's sha256 and exact length; bytes match a pin
// when both are equal.  This module reads the pins, says what state each file
// in wasm/ is in, and checks a run's modules against its mode:
//   pinned  every module matches pins.json (CI, releases, packaging, size, timing)
//   local   a module built on this machine may stand in for its pin, if its
//           sidecar wasm/<module>.local.json matches it (SAGEBRUSH_WASM_LOCAL=1,
//           never under CI=true)
// A module written by scripts/wasm-fetch.mjs is recorded in wasm/.installed.json,
// so a later pin may replace it (a branch switch); bytes that match neither the
// pin, that record nor a sidecar are unidentified, and never used.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync, writeFileSync, renameSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const MODULES = ["sagebrush-engine.wasm", "sagebrush-raster.wasm", "sagebrush-mp.wasm", "sagebrush-nd.wasm", "sagebrush-skltree.wasm", "sagebrush-algos.wasm", "sagebrush-cloud-core.wasm"];
export const BUILDERS = {
  "sagebrush-engine.wasm": "node scripts/build-engine.mjs",
  "sagebrush-raster.wasm": "node scripts/build-engine.mjs (or scripts/build-raster.mjs)",
  "sagebrush-mp.wasm": "node scripts/build-mp.mjs",
  "sagebrush-nd.wasm": "node scripts/build-engine.mjs (or scripts/build-nd.mjs)",
  "sagebrush-skltree.wasm": "node scripts/build-engine.mjs (or scripts/build-skltree.mjs)",
  "sagebrush-algos.wasm": "node scripts/build-engine.mjs (or scripts/build-algos.mjs)",
  "sagebrush-cloud-core.wasm": "node scripts/build-engine.mjs (or scripts/build-cloud-core.mjs)",
};
const MAX_BYTES = 64 << 20; // no module comes near this; a pin above it is a mistake

export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const pinsPath = (root = ROOT) => join(root, "wasm", "pins.json");
export const modulePath = (name, root = ROOT) => join(root, "wasm", name);
const stampPath = (root) => join(root, "wasm", ".installed.json");
const sidecarPath = (name, root) => join(root, "wasm", `${name}.local.json`);

// The source of the modules: everything scripts/build-engine.mjs reads, engine/ (its toolchain file too) and the
// build scripts, and what cargo reads above engine/: the repository root's .cargo/ (config.toml, or the legacy
// config; cargo merges every parent directory's) and a root Cargo.toml and Cargo.lock (cargo looks upward for a
// workspace).  Paths absent today count as absent ("-"), so adding one changes the source.  scripts/engine-cache.mjs
// keys its builds by the same paths.  SOURCE_EXCLUDED and SOURCE_EXCLUDED_TESTS take out what's under engine/ but no
// module is built from.
export const SOURCE_PATHS = [
  "engine", // (with its rust-toolchain.toml)
  ".cargo",
  "Cargo.toml",
  "Cargo.lock",
  "scripts/build-engine.mjs",
  "scripts/build-nd.mjs",
  "scripts/build-raster.mjs",
  "scripts/build-mp.mjs",
  "scripts/build-skltree.mjs",
  "scripts/build-algos.mjs",
  "scripts/packs-areas.mjs", // (which areas have a module)
  "scripts/algos-archive.mjs", // (how sagebrush-algos.wasm holds the modules)
  "scripts/install-engine-wasm.mjs",
  "cloud-core", // the browser cloud core (sagebrush-cloud-core.wasm), with its rust-toolchain.toml
  "scripts/build-cloud-core.mjs",
];
// What's under SOURCE_PATHS but goes into no module: engine/py is sagebrush-py (a PyO3 cdylib, the native Python
// module), the pure-Python package beside it and its tests, and no module's crate depends on it, so a change there
// (a _sagelib edit) doesn't make the pins pending.  Its Cargo.toml stays in the source: a workspace member's manifest
// can change how Cargo.lock resolves.  scripts/test-wasm-source-excluded.mjs holds this to the truth on every pull
// request: it fails, naming the crate and file, when any module's crate depends on, includes or reads an excluded path.
// (each path one level below a SOURCE_PATHS entry; `keep`: the files directly in it that stay in the source)
export const SOURCE_EXCLUDED = [{ path: "engine/py", keep: ["Cargo.toml"] }];
// The SOURCE_PATHS whose crates' integration tests go into no module either: for "engine", everything in
// engine/<crate>/tests/.  Cargo compiles those files only for `cargo test` (design/wasm-artifacts.md section 14), so a
// change there leaves the pins current.  Only a crate's own tests/ directory: src/tests/ is compiled with its crate,
// and a file or link named engine/<crate>/tests isn't a directory of tests.  The same test holds it to the truth.
export const SOURCE_EXCLUDED_TESTS = ["engine"];
// Is `path` in a crate's own tests/ directory, <p>/<crate>/tests/, for a `p` in `tests`?
export const inCrateTests = (path, tests = SOURCE_EXCLUDED_TESTS) =>
  tests.some((p) => {
    if (!path.startsWith(`${p}/`)) return false;
    const segs = path.slice(p.length + 1).split("/");
    return segs.length > 2 && segs[1] === "tests";
  });
const gitOut = (root, args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: 1 << 30, stdio: ["ignore", "pipe", "pipe"] });
// The id of each source path at `rev`, in SOURCE_PATHS order.  Which form it takes depends on the rules and on what git
// has at the path, never on what a listing of it happens to hold:
//   - nothing there: "-";
//   - a file, or a directory the rules exclude nothing under: its git object id (an empty tree has one too);
//   - a directory the rules exclude something under: "less-excluded:" and the sha256 of its recursive listing (mode,
//     type, object id and path of every file) without the excluded files, also when none is excluded or none is left.
//     So a crate's first test added, or its last one removed, leaves the id as it was; and so does a tree left empty,
//     which no checkout has.
// (Rules without SOURCE_EXCLUDED_TESTS, "wasm-source v2" and before, hash the directory's own entries instead, the
// excluded one left out and its kept files' ids added: a pins commit's source is hashed as its own rules did.)
const objectId = (root, rev, p) => {
  try {
    return gitOut(root, ["rev-parse", "--verify", "--quiet", `${rev}:${p}`]).trim();
  } catch {
    return "-";
  }
};
// (`rules`: another revision's, sourceRulesOf; this file's by default)
export function sourceIds(root, rev, { paths = SOURCE_PATHS, excluded: allExcluded = SOURCE_EXCLUDED, tests = SOURCE_EXCLUDED_TESTS } = {}) {
  return paths.map((p) => {
    if (tests.includes(p)) {
      // (the entry itself, for its type: a listing can't tell an empty directory from a file or from nothing)
      const entry = gitOut(root, ["ls-tree", "-z", "--full-name", rev, "--", p]).split("\0")[0];
      if (!entry) return "-";
      const [, type, id] = /^\d+ (\w+) ([0-9a-f]+)\t/.exec(entry);
      if (type !== "tree") return id;
      const drop = (f) => inCrateTests(f, [p]) || allExcluded.some((x) => f.startsWith(`${x.path}/`) && !x.keep.includes(f.slice(x.path.length + 1)));
      const kept = gitOut(root, ["ls-tree", "-r", "-z", "--full-name", rev, "--", `${p}/`]).split("\0").filter((l) => l && !drop(l.slice(l.indexOf("\t") + 1)));
      return "less-excluded:" + createHash("sha256").update(kept.join("\0")).digest("hex");
    }
    const excluded = allExcluded.filter((x) => dirname(x.path) === p);
    if (!excluded.length) return objectId(root, rev, p);
    const tree = objectId(root, rev, p);
    if (tree === "-") return "-";
    const drop = new Set(excluded.map((x) => x.path));
    // (NUL-delimited: the listing's bytes, and so the source, don't depend on core.quotePath, Codex #13115 r1)
    const lines = gitOut(root, ["ls-tree", "-z", "--full-name", rev, `${p}/`]).split("\0").filter((l) => l && !drop.has(l.slice(l.indexOf("\t") + 1)));
    for (const x of excluded) for (const k of x.keep) lines.push(`kept ${x.path}/${k} ${objectId(root, rev, `${x.path}/${k}`)}`);
    return "less-excluded:" + createHash("sha256").update(lines.join("\n")).digest("hex");
  });
}
// The pathspecs of the source in the working tree (engine-cache.mjs's uncommitted changes): SOURCE_PATHS, less each
// excluded path's entries at HEAD other than its kept files (an entry new there since HEAD stays in: a spare rebuild),
// and less every crate's tests/ (new files there too).
export function sourcePathspecs(root = ROOT) {
  const out = [...SOURCE_PATHS, ...SOURCE_EXCLUDED_TESTS.map((p) => `:(exclude,glob)${p}/*/tests/**`)];
  for (const x of SOURCE_EXCLUDED) {
    let names = [];
    try {
      names = gitOut(root, ["ls-tree", "-z", "--name-only", "--full-name", "HEAD", `${x.path}/`]).split("\0").filter(Boolean);
    } catch {}
    for (const n of names) if (!x.keep.includes(n.slice(x.path.length + 1))) out.push(`:(exclude,literal)${n}`);
  }
  return out;
}
// The committed source at `rev`, as pins.json records it: the sha256 of its paths' object ids.  null when `root` is
// no git checkout or `rev` no commit there (the source is then unknown, and no pin is its build).
// `rules`: the source rules of another revision of this file (sourceRulesOf), to hash a commit as its own rules did.
export const SOURCE_VERSION = "wasm-source v3";
export const SOURCE_RULES = { modules: MODULES, paths: SOURCE_PATHS, excluded: SOURCE_EXCLUDED, tests: SOURCE_EXCLUDED_TESTS, version: SOURCE_VERSION };
export function sourceOf(root = ROOT, rev = "HEAD", rules = SOURCE_RULES) {
  try {
    gitOut(root, ["rev-parse", "--verify", "--quiet", `${rev}^{commit}`]);
  } catch {
    return null;
  }
  const h = createHash("sha256").update(`${rules.version}\n`);
  sourceIds(root, rev, rules).forEach((id, i) => h.update(`${rules.paths[i]} ${id}\n`));
  return h.digest("hex");
}
// The source rules of another revision of this file, its text read as DATA, never run: its MODULES, SOURCE_PATHS,
// SOURCE_EXCLUDED and SOURCE_EXCLUDED_TESTS (none when it has none) and the version line sourceOf hashes first (pendingAge: a pins commit's source
// as its own rules computed it, the Codex review of #18053).  null when any of them can't be read exactly.
export function sourceRulesOf(text) {
  const lit = (name) => {
    const m = new RegExp(`^export const ${name} = \\[([\\s\\S]*?)\\];$`, "m").exec(text);
    return m ? m[1].replace(/\/\/[^\n]*/g, "") : null;
  };
  const strings = (body) => {
    const out = [...body.matchAll(/"([^"\\]+)"/g)].map((x) => x[1]);
    return body.replace(/"([^"\\]+)"/g, "").replace(/[\s,]/g, "") === "" ? out : null;
  };
  const modules = lit("MODULES"), paths = lit("SOURCE_PATHS");
  // (the version: this file's SOURCE_VERSION, or the literal sourceOf hashed before there was one)
  const v = /^export const SOURCE_VERSION = "(wasm-source v\d+)";$/m.exec(text) ?? /createHash\("sha256"\)\.update\("(wasm-source v\d+)\\n"\)/.exec(text);
  if (modules === null || paths === null || !v) return null;
  const rules = { modules: strings(modules), paths: strings(paths), excluded: [], tests: [], version: v[1] };
  if (!rules.modules || !rules.paths) return null;
  const ex = lit("SOURCE_EXCLUDED");
  if (ex !== null) {
    const one = /\{\s*path:\s*"([^"\\]+)",\s*keep:\s*\[([^\]]*)\]\s*\}/g;
    for (const m of ex.matchAll(one)) {
      const keep = strings(m[2]);
      if (!keep) return null;
      rules.excluded.push({ path: m[1], keep });
    }
    if (ex.replace(one, "").replace(/[\s,]/g, "") !== "") return null;
  }
  const tests = lit("SOURCE_EXCLUDED_TESTS");
  if (tests !== null && !(rules.tests = strings(tests))) return null;
  return rules;
}

// pins.json: {"v": 1, "source": <64 hex>, "modules": {<name>: {"sha256": <64 hex>, "bytes": <n>}}}, exactly the five
// names (or exactly `modules`: another checkout's set, read by baseModules).  "source" (sourceOf) names the source
// the modules are the build of; without it, or when it isn't this tree's, the pins are pending (pinsState).

// Strict JSON for pins.json: duplicate keys refused after decoding, integers only, nesting bounded.  The same rules as
// size-measure.mjs strictParse (scripts/test-optional-wasm.mjs checks the two agree), kept HERE because this file must
// import nothing local: web/cloud/auto-dev trusts core's sourceOf only when this one file's blob is the checkout's own,
// and a top-level await anywhere in its import graph (size-measure.mjs has one) breaks every require() of it.
const MAX_DEPTH = 16;

export function strictParse(text) {
  let i = 0, depth = 0;
  const fail = (what) => {
    throw new Error(`${what} at offset ${i}`);
  };
  const ws = () => {
    while (i < text.length && " \t\n\r".includes(text[i])) i++;
  };
  const value = () => {
    ws();
    const c = text[i];
    if (c === "{" || c === "[") if (++depth > MAX_DEPTH) fail(`nesting deeper than ${MAX_DEPTH}`);
    if (c === "{") {
      i++;
      const out = Object.create(null);
      ws();
      if (text[i] === "}") return depth--, i++, out;
      for (;;) {
        ws();
        if (text[i] !== '"') fail("expected a string key");
        const k = string();
        if (Object.hasOwn(out, k)) fail(`duplicate key ${JSON.stringify(k)}`);
        ws();
        if (text[i++] !== ":") fail("expected ':'");
        // (an own data property, whatever the name: "__proto__" is kept, never the prototype)
        Object.defineProperty(out, k, { value: value(), enumerable: true, writable: true, configurable: true });
        ws();
        if (text[i] === ",") i++;
        else if (text[i] === "}") return depth--, i++, out;
        else fail("expected ',' or '}'");
      }
    }
    if (c === "[") {
      i++;
      const out = [];
      ws();
      if (text[i] === "]") return depth--, i++, out;
      for (;;) {
        out.push(value());
        ws();
        if (text[i] === ",") i++;
        else if (text[i] === "]") return depth--, i++, out;
        else fail("expected ',' or ']'");
      }
    }
    if (c === '"') return string();
    for (const [lit, v] of [["true", true], ["false", false], ["null", null]]) if (text.startsWith(lit, i)) return (i += lit.length), v;
    const m = /^-?[0-9][0-9eE.+-]*/.exec(text.slice(i));
    if (!m) fail("unexpected character");
    if (!/^-?(0|[1-9][0-9]*)$/.test(m[0])) fail(`${m[0]} is not an integer literal`);
    i += m[0].length;
    return Number(m[0]);
  };
  const string = () => {
    const m = /^"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/.exec(text.slice(i));
    if (!m) fail("bad string");
    i += m[0].length;
    return JSON.parse(m[0]);
  };
  const v = value();
  ws();
  if (i !== text.length) fail("trailing text");
  return v;
}

// pins.json's text, parsed with every key DECODED before it is compared (strictParse above): a key named
// twice anywhere, at the top ("v", "source", "modules"), a module's name, or a field inside a pin, escaped
// ("\\u006dodules") or not, is refused.  JSON.parse would keep the last silently: a second "modules" hides a tampered
// first, read as a pending pin (the Codex reviews of #16689 and #16719).  Integers only; nesting bounded.
export function pinsDoc(text) {
  try {
    return strictParse(String(text));
  } catch (e) {
    const d = /^duplicate key ("(?:[^"\\]|\\.)*")/.exec(e.message);
    if (d) throw new Error(`wasm/pins.json names ${JSON.parse(d[1])} more than once`);
    throw new Error(`wasm/pins.json is not valid JSON: ${e.message}`);
  }
}
// `partial`: the set may omit modules of `modules` (never the engine's, never a name outside it).  Only readPins passes
// it, and only for pins that turn out pending (below)
export function parsePins(text, modules = MODULES, { partial = false } = {}) {
  const doc = pinsDoc(text);
  if (doc?.v !== 1 || typeof doc.modules !== "object" || doc.modules === null) throw new Error('wasm/pins.json: expected {"v": 1, "modules": {...}}');
  const extra = Object.keys(doc).filter((k) => !["v", "source", "modules"].includes(k));
  if (extra.length) throw new Error(`wasm/pins.json: unknown keys ${extra.join(", ")}`);
  if ("source" in doc && (typeof doc.source !== "string" || !/^[0-9a-f]{64}$/.test(doc.source))) throw new Error("wasm/pins.json: source needs 64 lowercase hex digits");
  const names = Object.keys(doc.modules).sort();
  if (partial) {
    const unknown = names.filter((n) => !modules.includes(n));
    if (unknown.length || !names.includes(modules[0])) throw new Error(`wasm/pins.json must pin ${modules[0]} and only modules of ${modules.join(", ")}; it has ${names.join(", ") || "none"}`);
  } else if (JSON.stringify(names) !== JSON.stringify([...modules].sort())) throw new Error(`wasm/pins.json must pin exactly ${modules.join(", ")}; it has ${names.join(", ") || "none"}`);
  for (const name of modules.filter((n) => n in doc.modules)) {
    const p = doc.modules[name];
    if (typeof p?.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(p.sha256)) throw new Error(`wasm/pins.json: ${name} needs a sha256 of 64 lowercase hex digits`);
    if (!Number.isSafeInteger(p.bytes) || p.bytes <= 0 || p.bytes > MAX_BYTES) throw new Error(`wasm/pins.json: ${name} needs a byte count between 1 and ${MAX_BYTES}`);
    if (Object.keys(p).sort().join() !== "bytes,sha256") throw new Error(`wasm/pins.json: ${name} has keys other than sha256 and bytes`);
  }
  return doc.modules;
}
export const loadPins = (root = ROOT, modules = MODULES) => parsePins(readFileSync(pinsPath(root), "utf8"), modules);
// The source pins.json records (after parsePins accepted the file, a pending one's omissions allowed: readPins decides
// whether they are), or null
export function loadPinsSource(root = ROOT, modules = MODULES) {
  const text = readFileSync(pinsPath(root), "utf8");
  parsePins(text, modules, { partial: true });
  return pinsDoc(text).source ?? null;
}
// The pins with their state (design/wasm-artifacts.md section 13, "Adding a module").  A module newly added to MODULES
// has no pin until master's pin commit after its merge: a pull request never writes wasm/pins.json, so until then the
// pins record another source (pending), and every reader uses its run's own build.  So pending pins may OMIT modules
// (`unpinned`: each reader builds those, or fails naming them; none falls back to nothing).  Current pins never omit
// one: pins are current only when they record this very source AND pin every module, so pins omitting one read
// pending even when their source is this one (master's pin commit then writes them all).  `source` stands in for
// sourceOf(root).
// The state of pins.json's text for `source` (ci-paths reads it at a revision): pending when it omits a module of
// `modules`, or records another source or none; else current.  (Only the state: readPins also checks the pins.)
export function pinsTextState(text, source, modules = MODULES) {
  const doc = pinsDoc(text);
  if (modules.some((n) => !(n in (doc?.modules ?? {})))) return "pending";
  const recorded = doc.source ?? null;
  return recorded !== null && source !== null && recorded === source ? "current" : "pending";
}
export function readPins(root = ROOT, { source = sourceOf(root), modules = MODULES } = {}) {
  const text = readFileSync(pinsPath(root), "utf8");
  const pins = parsePins(text, modules, { partial: true });
  const recorded = pinsDoc(text).source ?? null;
  const unpinned = modules.filter((n) => !(n in pins));
  const state = recorded !== null && source !== null && recorded === source && unpinned.length === 0 ? "current" : "pending";
  return { pins, state, recorded, unpinned };
}
// Whether this tree's pins are its own source's build: "current" when pins.json records this tree's committed source
// (sourceOf), else "pending" (they are another source's build: master's CI commits this source's pin after the merge,
// scripts/wasm-pin-commit.mjs).  `source` stands in for sourceOf(root) (a self-test's fixture without git).
export function pinsState(root = ROOT, { source = sourceOf(root), modules = MODULES } = {}) {
  return readPins(root, { source, modules }).state;
}
// Another checkout's module set, from its own pins.json (the rule for size-base, which runs this checkout's
// helper with --root at the base) (size-base runs this checkout's scripts on the base commit's
// checkout, which may pin fewer modules: one added since has no pin there): its names in MODULES' order.  Fail
// closed: each name must be one of MODULES, named once, the engine's among them, and nothing else; parsePins then checks the
// pins themselves against exactly that set.
// Another checkout's OWN module set: the MODULES literal of its scripts/wasm-modules.mjs, read as data (never run),
// in this checkout's order; null when it has none to read (then its pins.json's names stand, baseModules).  Fail
// closed on a name this checkout's scripts don't know.  A base checkout whose pins omit one of these is pending
// (readPins): size-base builds it, never fetches the five it has pins for (design/wasm-artifacts.md section 13).
export function ownModules(root) {
  let text;
  try {
    text = readFileSync(join(root, "scripts", "wasm-modules.mjs"), "utf8");
  } catch {
    return null;
  }
  const m = /^export const MODULES = \[([^\]]*)\];$/m.exec(text);
  if (!m) return null;
  const names = [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
  const unknown = names.filter((n) => !MODULES.includes(n));
  if (unknown.length) throw new Error(`${join(root, "scripts", "wasm-modules.mjs")} names ${unknown.join(", ")}, which this checkout's scripts don't know`);
  return MODULES.filter((n) => names.includes(n));
}
export function baseModules(root) {
  let doc;
  try {
    doc = pinsDoc(readFileSync(pinsPath(root), "utf8"));
  } catch (e) {
    throw new Error(`${pinsPath(root)}: ${e.message}`);
  }
  const names = doc?.modules !== null && typeof doc?.modules === "object" ? Object.keys(doc.modules) : [];
  const unknown = names.filter((n) => !MODULES.includes(n));
  if (unknown.length) throw new Error(`${pinsPath(root)} pins ${unknown.join(", ")}, which this checkout's scripts don't know`);
  if (!names.includes(MODULES[0])) throw new Error(`${pinsPath(root)} doesn't pin ${MODULES[0]}`);
  return MODULES.filter((n) => names.includes(n));
}
export function formatPins(modules, source = null) {
  const lines = MODULES.map((n, i) => `    ${JSON.stringify(n)}: { "sha256": ${JSON.stringify(modules[n].sha256)}, "bytes": ${modules[n].bytes} }${i < MODULES.length - 1 ? "," : ""}`);
  return `{\n  "v": 1,\n${source ? `  "source": ${JSON.stringify(source)},\n` : ""}  "modules": {\n${lines.join("\n")}\n  }\n}\n`;
}
export const matches = (bytes, pin) => bytes.length === pin.bytes && sha256(bytes) === pin.sha256;

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}
// write JSON beside its target and rename it into place: readers never see half a file
export function writeJsonAtomic(path, value) {
  const tmp = `${path}.${process.pid}.${Date.now()}.tmp`;
  try {
    writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n", { flag: "wx", mode: 0o644 });
    renameSync(tmp, path);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}
export const readStamp = (root = ROOT) => readJson(stampPath(root)) ?? {};
export function recordInstalled(name, pin, root = ROOT) {
  const stamp = readStamp(root);
  stamp[name] = { sha256: pin.sha256, bytes: pin.bytes };
  writeJsonAtomic(stampPath(root), stamp);
}

// The sidecar a builder writes beside a module it built here: wasm/<name>.local.json
export function writeSidecar(name, root = ROOT) {
  const bytes = readFileSync(modulePath(name, root));
  const git = (args) => {
    try {
      return execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    } catch {
      return null;
    }
  };
  writeJsonAtomic(sidecarPath(name, root), { sha256: sha256(bytes), bytes: bytes.length, commit: git(["rev-parse", "HEAD"]), engineStatus: git(["status", "--porcelain", "--", "engine"]) });
}

// One module's state: pinned, installed (bytes this machine fetched for another pin),
// local (built here, sidecar matches), unidentified, or missing.
export function moduleState(name, pin, root = ROOT) {
  const path = modulePath(name, root);
  if (!existsSync(path)) return { name, state: "missing" };
  if (pin === undefined) {
    // (no pin yet: pending pins of a module new in MODULES.  Only a local build, its sidecar matching, is identified)
    const bytes = readFileSync(path), got = { sha256: sha256(bytes), bytes: bytes.length };
    const sidecar = readJson(sidecarPath(name, root));
    return sidecar && sidecar.sha256 === got.sha256 && sidecar.bytes === got.bytes ? { name, state: "local", ...got, sidecar } : { name, state: "unpinned", ...got };
  }
  if (statSync(path).size > MAX_BYTES) return { name, state: "unidentified", bytes: statSync(path).size };
  const bytes = readFileSync(path);
  const got = { sha256: sha256(bytes), bytes: bytes.length };
  if (got.bytes === pin.bytes && got.sha256 === pin.sha256) return { name, state: "pinned", ...got };
  const sidecar = readJson(sidecarPath(name, root));
  if (sidecar && sidecar.sha256 === got.sha256 && sidecar.bytes === got.bytes) return { name, state: "local", ...got, sidecar };
  const stamp = readStamp(root)[name];
  if (stamp && stamp.sha256 === got.sha256 && stamp.bytes === got.bytes) return { name, state: "installed", ...got };
  return { name, state: "unidentified", ...got };
}

export const missingMessage = (name) => `wasm/${name} is missing: run node scripts/wasm-fetch.mjs (or build it: ${BUILDERS[name]})`;

// The mode a run may use: local only on request, and never in CI
export function runMode(env = process.env) {
  if (env.SAGEBRUSH_WASM_LOCAL === "1") {
    if (env.CI === "true") throw new Error("SAGEBRUSH_WASM_LOCAL=1 is refused under CI=true: CI runs pinned modules only");
    return "local";
  }
  return "pinned";
}

// Check all six modules for a run in `mode`, immediately before reading them.  Returns
// one line per module for the run's log; throws, naming every module that fails.
// (pending pins may omit a module new in MODULES, readPins: it never passes as pinned; only a local build in local
// mode uses it, labelled, and otherwise the error names it and says how to build it)
export function checkModules({ root = ROOT, mode = runMode(), modules = MODULES, pins = readPins(root, { modules }).pins } = {}) {
  const lines = [], errors = [];
  for (const name of modules) {
    const s = moduleState(name, pins[name], root);
    if (s.state === "pinned") lines.push(`${name}: pinned`);
    else if (s.state === "missing") errors.push(missingMessage(name));
    else if (s.state === "local" && mode === "local") lines.push(`${name}: using a local build (sha256 ${s.sha256}, ${s.bytes} bytes), not the pinned one (${pins[name]?.sha256 ?? "no pin yet"})`);
    else if (pins[name] === undefined) errors.push(`wasm/${name} has no pin yet (a module new in MODULES; master's pin commit pins it after the merge): use this run's own build (scripts/wasm-artifact.mjs install), or build it (${BUILDERS[name]}) and set SAGEBRUSH_WASM_LOCAL=1`);
    else if (s.state === "local") errors.push(`wasm/${name} is a local build (sha256 ${s.sha256}), not its pin: set SAGEBRUSH_WASM_LOCAL=1 to use it, or run node scripts/wasm-fetch.mjs --force`);
    else if (s.state === "installed") errors.push(`wasm/${name} is the module of an earlier pin (sha256 ${s.sha256}): run node scripts/wasm-fetch.mjs`);
    else errors.push(`wasm/${name} matches neither its pin (sha256 ${pins[name].sha256}, ${pins[name].bytes} bytes) nor a local build's sidecar: run node scripts/wasm-fetch.mjs --force, or rebuild it (${BUILDERS[name]})`);
  }
  if (errors.length) throw new Error(errors.join("\n"));
  return lines;
}

// pins.json against the modules committed at a git revision (the blobs, not the working tree).
// The set rule: all six committed -> each is compared with its pin; none committed -> nothing to
// compare (after the modules stop being committed); one to three committed -> a failure naming the
// missing ones.  Any git failure (not a repository, an unknown revision, a read error) throws.
export function committedMismatches({ root = ROOT, rev = "HEAD", pins = readPins(root).pins } = {}) {
  const git = (args, opts = {}) => execFileSync("git", ["-C", root, ...args], { stdio: ["ignore", "pipe", "pipe"], ...opts });
  let commit;
  try {
    commit = git(["rev-parse", "--verify", "--quiet", `${rev}^{commit}`], { encoding: "utf8" }).trim();
  } catch (e) {
    throw new Error(`git: ${rev} is not a commit in ${root}${e.stderr && String(e.stderr).trim() ? `: ${String(e.stderr).trim()}` : ""}`);
  }
  const listed = new Map();
  for (const name of MODULES) {
    const line = git(["ls-tree", commit, "--", `wasm/${name}`], { encoding: "utf8" }).trim();
    if (line) listed.set(name, line);
  }
  if (listed.size === 0) return [];
  const missing = MODULES.filter((n) => !listed.has(n));
  if (missing.length) return [`only ${listed.size} of the ${MODULES.length} modules are committed at ${rev} (${commit.slice(0, 12)}): missing ${missing.map((n) => `wasm/${n}`).join(", ")}`];
  const out = [];
  for (const name of MODULES) {
    if (!/^100644 blob [0-9a-f]+\t/.test(listed.get(name))) {
      out.push(`${name}: at ${rev} it is not a regular file (${listed.get(name).split("\t")[0]})`);
      continue;
    }
    const bytes = git(["cat-file", "blob", `${commit}:wasm/${name}`], { maxBuffer: MAX_BYTES * 2 });
    if (pins[name] === undefined) out.push(`${name}: committed at ${rev}, but it has no pin yet`);
    else if (!matches(bytes, pins[name])) out.push(`${name}: committed ${bytes.length} bytes, sha256 ${sha256(bytes)}; pinned ${pins[name].bytes} bytes, sha256 ${pins[name].sha256}`);
  }
  return out;
}
