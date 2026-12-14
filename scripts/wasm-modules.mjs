// The five WebAssembly modules in wasm/ and their pins (design/wasm-artifacts.md).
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
export const MODULES = ["sagebrush-engine.wasm", "sagebrush-raster.wasm", "sagebrush-mp.wasm", "sagebrush-nd.wasm", "sagebrush-skltree.wasm"];
export const BUILDERS = {
  "sagebrush-engine.wasm": "node scripts/build-engine.mjs",
  "sagebrush-raster.wasm": "node scripts/build-engine.mjs (or scripts/build-raster.mjs)",
  "sagebrush-mp.wasm": "node scripts/build-mp.mjs",
  "sagebrush-nd.wasm": "node scripts/build-engine.mjs (or scripts/build-nd.mjs)",
  "sagebrush-skltree.wasm": "node scripts/build-engine.mjs (or scripts/build-skltree.mjs)",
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
// keys its builds by the same paths.  SOURCE_EXCLUDED takes out what's under engine/ but no module is built from.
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
  "scripts/install-engine-wasm.mjs",
];
// What's under SOURCE_PATHS but goes into no module: engine/py is sagebrush-py (a PyO3 cdylib, the native Python
// module), the pure-Python package beside it and its tests, and no module's crate depends on it, so a change there
// (a _sagelib edit) doesn't make the pins pending.  Its Cargo.toml stays in the source: a workspace member's manifest
// can change how Cargo.lock resolves.  scripts/test-wasm-source-excluded.mjs holds this to the truth on every pull
// request: it fails, naming the crate and file, when any module's crate depends on, includes or reads an excluded path.
// (each path one level below a SOURCE_PATHS entry; `keep`: the files directly in it that stay in the source)
export const SOURCE_EXCLUDED = [{ path: "engine/py", keep: ["Cargo.toml"] }];
const gitOut = (root, args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: 1 << 30, stdio: ["ignore", "pipe", "pipe"] });
// The object id of each source path at `rev` ("-" when absent), in SOURCE_PATHS order.
// A path with an exclusion under it reads as its entries' listing without the excluded one, plus the kept files' ids.
const objectId = (root, rev, p) => {
  try {
    return gitOut(root, ["rev-parse", "--verify", "--quiet", `${rev}:${p}`]).trim();
  } catch {
    return "-";
  }
};
export function sourceIds(root, rev) {
  return SOURCE_PATHS.map((p) => {
    const excluded = SOURCE_EXCLUDED.filter((x) => dirname(x.path) === p);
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
// excluded path's entries at HEAD other than its kept files.  (An entry new there since HEAD stays in: a spare rebuild.)
export function sourcePathspecs(root = ROOT) {
  const out = [...SOURCE_PATHS];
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
export function sourceOf(root = ROOT, rev = "HEAD") {
  try {
    gitOut(root, ["rev-parse", "--verify", "--quiet", `${rev}^{commit}`]);
  } catch {
    return null;
  }
  const h = createHash("sha256").update("wasm-source v2\n");
  sourceIds(root, rev).forEach((id, i) => h.update(`${SOURCE_PATHS[i]} ${id}\n`));
  return h.digest("hex");
}

// pins.json: {"v": 1, "source": <64 hex>, "modules": {<name>: {"sha256": <64 hex>, "bytes": <n>}}}, exactly the five
// names (or exactly `modules`: another checkout's set, read by baseModules).  "source" (sourceOf) names the source
// the modules are the build of; without it, or when it isn't this tree's, the pins are pending (pinsState).
// (a module named twice in pins.json's text: JSON.parse would keep the last silently)
function duplicated(text) {
  const seen = new Set(), twice = new Set();
  for (const m of String(text).matchAll(/"(sagebrush-[A-Za-z0-9_.-]+\.wasm)"\s*:/g)) (seen.has(m[1]) ? twice : seen).add(m[1]);
  return [...twice];
}
export function parsePins(text, modules = MODULES) {
  const twice = duplicated(text);
  if (twice.length) throw new Error(`wasm/pins.json names ${twice.join(", ")} more than once`);
  let doc;
  try {
    doc = JSON.parse(text);
  } catch (e) {
    throw new Error(`wasm/pins.json is not valid JSON: ${e.message}`);
  }
  if (doc?.v !== 1 || typeof doc.modules !== "object" || doc.modules === null) throw new Error('wasm/pins.json: expected {"v": 1, "modules": {...}}');
  const extra = Object.keys(doc).filter((k) => !["v", "source", "modules"].includes(k));
  if (extra.length) throw new Error(`wasm/pins.json: unknown keys ${extra.join(", ")}`);
  if ("source" in doc && (typeof doc.source !== "string" || !/^[0-9a-f]{64}$/.test(doc.source))) throw new Error("wasm/pins.json: source needs 64 lowercase hex digits");
  const names = Object.keys(doc.modules).sort();
  if (JSON.stringify(names) !== JSON.stringify([...modules].sort())) throw new Error(`wasm/pins.json must pin exactly ${modules.join(", ")}; it has ${names.join(", ") || "none"}`);
  for (const name of modules) {
    const p = doc.modules[name];
    if (typeof p?.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(p.sha256)) throw new Error(`wasm/pins.json: ${name} needs a sha256 of 64 lowercase hex digits`);
    if (!Number.isSafeInteger(p.bytes) || p.bytes <= 0 || p.bytes > MAX_BYTES) throw new Error(`wasm/pins.json: ${name} needs a byte count between 1 and ${MAX_BYTES}`);
    if (Object.keys(p).sort().join() !== "bytes,sha256") throw new Error(`wasm/pins.json: ${name} has keys other than sha256 and bytes`);
  }
  return doc.modules;
}
export const loadPins = (root = ROOT, modules = MODULES) => parsePins(readFileSync(pinsPath(root), "utf8"), modules);
// The source pins.json records (after parsePins accepted the file), or null
export function loadPinsSource(root = ROOT, modules = MODULES) {
  const text = readFileSync(pinsPath(root), "utf8");
  parsePins(text, modules);
  return JSON.parse(text).source ?? null;
}
// Whether this tree's pins are its own source's build: "current" when pins.json records this tree's committed source
// (sourceOf), else "pending" (they are another source's build: master's CI commits this source's pin after the merge,
// scripts/wasm-pin-commit.mjs).  `source` stands in for sourceOf(root) (a self-test's fixture without git).
export function pinsState(root = ROOT, { source = sourceOf(root), modules = MODULES } = {}) {
  const recorded = loadPinsSource(root, modules);
  return recorded !== null && source !== null && recorded === source ? "current" : "pending";
}
// The commit a build's source links may name (scripts/build-cli.mjs): HEAD when no tracked file differs from it; or
// when the one that does is wasm/pins.json, modified, and it records HEAD's own source (a release build from master's
// source manifest, section 14: every other line is HEAD's, and the pins are HEAD's own build); null otherwise.
export function cleanCommit(root = ROOT) {
  const status = gitOut(root, ["status", "--porcelain", "--untracked-files=no"]);
  const head = gitOut(root, ["rev-parse", "--verify", "HEAD"]).trim();
  if (status === "") return head;
  if (status !== " M wasm/pins.json\n") return null;
  try {
    return pinsState(root) === "current" ? head : null;
  } catch {
    return null;
  }
}
// Another checkout's module set, from its own pins.json (the rule for size-base, which runs this checkout's
// helper with --root at the base) (size-base runs this checkout's scripts on the base commit's
// checkout, which may pin fewer modules: one added since has no pin there): its names in MODULES' order.  Fail
// closed: each name must be one of MODULES, named once, the engine's among them, and nothing else; parsePins then checks the
// pins themselves against exactly that set.
export function baseModules(root) {
  let doc, text;
  try {
    text = readFileSync(pinsPath(root), "utf8");
    doc = JSON.parse(text);
  } catch (e) {
    throw new Error(`${pinsPath(root)}: ${e.message}`);
  }
  const twice = duplicated(text);
  if (twice.length) throw new Error(`${pinsPath(root)} names ${twice.join(", ")} more than once`);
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

// The source manifest (design/wasm-artifacts.md section 14): the pins of one wasm source, exactly the pins.json a pin
// commit for that source would hold (formatPins, with the source), published once by master's push run next to its
// modules, under the source's own name.  A commit whose pins are pending, but whose source master has built and
// published, takes its modules from it: a release fetches it, checks it is exactly that source's, writes it as the
// checkout's wasm/pins.json and then fetches and checks every module against it as for any pin.
export const SOURCE_BASE = "https://get.sagebrush.space/wasm/source/";
export const sourceKeyOf = (source) => `wasm/source/${source}.json`;
export const SOURCE_MANIFEST_MAX = 16 << 10; // five pins are about 600 bytes
// The modules of `text` when it is exactly the source manifest of `source` (canonical, as formatPins writes it, and
// recording that source); throws otherwise.
export function parseSourceManifest(text, source, modules = MODULES) {
  if (typeof source !== "string" || !/^[0-9a-f]{64}$/.test(source)) throw new Error("source manifest: no source to check it against");
  const s = String(text);
  if (s.length > SOURCE_MANIFEST_MAX) throw new Error(`source manifest: more than ${SOURCE_MANIFEST_MAX} bytes`);
  const pins = parsePins(s, modules);
  const recorded = JSON.parse(s).source ?? null;
  if (recorded !== source) throw new Error(`source manifest: it records ${recorded === null ? "no source" : recorded.slice(0, 12)}, not ${source.slice(0, 12)}`);
  if (s !== formatPins(pins, source)) throw new Error("source manifest: not in its canonical form (formatPins)");
  return pins;
}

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

// Check all five modules for a run in `mode`, immediately before reading them.  Returns
// one line per module for the run's log; throws, naming every module that fails.
export function checkModules({ root = ROOT, mode = runMode(), modules = MODULES, pins = loadPins(root, modules) } = {}) {
  const lines = [], errors = [];
  for (const name of modules) {
    const s = moduleState(name, pins[name], root);
    if (s.state === "pinned") lines.push(`${name}: pinned`);
    else if (s.state === "missing") errors.push(missingMessage(name));
    else if (s.state === "local" && mode === "local") lines.push(`${name}: using a local build (sha256 ${s.sha256}, ${s.bytes} bytes), not the pinned one (${pins[name].sha256})`);
    else if (s.state === "local") errors.push(`wasm/${name} is a local build (sha256 ${s.sha256}), not its pin: set SAGEBRUSH_WASM_LOCAL=1 to use it, or run node scripts/wasm-fetch.mjs --force`);
    else if (s.state === "installed") errors.push(`wasm/${name} is the module of an earlier pin (sha256 ${s.sha256}): run node scripts/wasm-fetch.mjs`);
    else errors.push(`wasm/${name} matches neither its pin (sha256 ${pins[name].sha256}, ${pins[name].bytes} bytes) nor a local build's sidecar: run node scripts/wasm-fetch.mjs --force, or rebuild it (${BUILDERS[name]})`);
  }
  if (errors.length) throw new Error(errors.join("\n"));
  return lines;
}

// pins.json against the modules committed at a git revision (the blobs, not the working tree).
// The set rule: all five committed -> each is compared with its pin; none committed -> nothing to
// compare (after the modules stop being committed); one to three committed -> a failure naming the
// missing ones.  Any git failure (not a repository, an unknown revision, a read error) throws.
export function committedMismatches({ root = ROOT, rev = "HEAD", pins = loadPins(root) } = {}) {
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
    if (!matches(bytes, pins[name])) out.push(`${name}: committed ${bytes.length} bytes, sha256 ${sha256(bytes)}; pinned ${pins[name].bytes} bytes, sha256 ${pins[name].sha256}`);
  }
  return out;
}
