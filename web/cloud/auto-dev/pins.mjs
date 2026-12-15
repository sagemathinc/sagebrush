// Whether a core commit's wasm pins are its own source's build (core's scripts/wasm-modules.mjs pinsState, read at that
// commit): "current" when wasm/pins.json records the commit's own wasm source, "pending" when it records another's.
// A pending core's engine would be its JavaScript with another source's WebAssembly (the pins name the modules
// cloud's build fetches), an engine core never publishes; so a bump never selects one, and a release build refuses
// one (scripts/core-wasm.mjs --release).  Core's rule is read as DATA at that commit, never run here (the plan holds
// the bump App's token): its SOURCE_PATHS literal, its tag, and for "wasm-source v2" (#13115) its SOURCE_EXCLUDED
// literal (paths one level below a SOURCE_PATHS entry, each with the files directly in it that stay in the source).
// A rule this can't read is pending, with the reason, so a change of core's rule stops the bump rather than passing
// it.  So is a commit with no wasm/pins.json, as core's own pinsState has it (it reads the file): every commit since
// the pins has one.  test-pins-core.mjs holds this reader to core's own sourceOf on real commits (#16029: v2 had made
// every master commit pending here).
//   pinsStateAt(git, rev) -> { state: "current" | "pending", reason? }
//   git: { show(rev, path) (throws when absent), revParse(spec) ("-" when absent),
//          lsTree(rev, path) (v2 only: `git ls-tree -z --full-name <rev> <path>/`, its raw output) }
import { createHash } from "node:crypto";

const V1 = "wasm-source v1", V2 = "wasm-source v2";
// (Codex #16034: the tag and the listing's prefix don't show that core still hashes as this reader does, so for v2 the
//  live code of core's hashing (gitOut, objectId, sourceIds, sourceOf) must be one this reader was written against,
//  by its sha256; any other is unreadable, so pending.  A change there fails test-plan.mjs's cross-check in that same
//  pull request: add its fingerprint here once this reader computes what it computes.)
const V2_HASHING = new Set([
  "bd6263b51dfde9f6b921b2dfa033993c230e932983fb9a58178348aba48b2d87", // (#13115, f11b0abc)
]);
const HASHING_PARTS = [/^const gitOut = [^\n]*$/m, /^const objectId = [\s\S]*?^};$/m, /^export function sourceIds\([\s\S]*?^}$/m, /^export function sourceOf\([\s\S]*?^}$/m];
/** The sha256 of core's hashing code, from its live code, or null when a part isn't there exactly once. */
export function hashingOf(live) {
  const parts = [];
  for (const r of HASHING_PARTS) {
    const all = live.match(new RegExp(r.source, "gm")) ?? [];
    if (all.length !== 1) return null;
    parts.push(all[0]);
  }
  return createHash("sha256").update(parts.join("\n")).digest("hex");
}

// Core's rule text as live code: block comments and whole-line // comments taken out (Codex #16034: a commented-out
// declaration isn't the rule).  A string holding comment marks would only lose code here, so the rule then reads as
// unreadable (pending), never as another rule.
export function liveCode(text) {
  return String(text).replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
}
// (exactly one live `export const NAME = ` at a line's start, else none: two declarations are no rule this can read)
const oneDeclaration = (live, name) => (live.match(new RegExp(`^export const ${name} = `, "gm")) ?? []).length === 1;

// SOURCE_PATHS at rev, from core's wasm-modules.mjs text: its one live `export const SOURCE_PATHS = [ ... ];` of plain
// string literals, or null
export function sourcePathsOf(text) {
  const live = liveCode(text);
  if (!oneDeclaration(live, "SOURCE_PATHS")) return null;
  const m = /^export const SOURCE_PATHS = \[([^\]]*)\];/m.exec(live);
  if (!m) return null;
  const body = m[1].replace(/\/\/[^\n]*/g, "");
  const items = body.split(",").map((s) => s.trim()).filter(Boolean);
  const paths = [];
  for (const s of items) {
    const q = /^"([^"\\]+)"$/.exec(s);
    if (!q) return null;
    paths.push(q[1]);
  }
  return paths.length ? paths : null;
}

// SOURCE_EXCLUDED at rev (v2), from core's wasm-modules.mjs text: the one `export const SOURCE_EXCLUDED = [ ... ];` of
// `{ path: "...", keep: ["...", ...] }` objects with string literals only, each path one level below one of `paths` and
// each kept name a plain file name; or null (an empty list is [])
export function sourceExcludedOf(text, paths) {
  const live = liveCode(text);
  if (!oneDeclaration(live, "SOURCE_EXCLUDED")) return null;
  const m = /^export const SOURCE_EXCLUDED = (\[[^\n]*\]);/m.exec(live);
  if (!m) return null;
  let list;
  try {
    // (the literal as JSON: its two keys quoted, nothing else changed; anything but strings, arrays and those objects
    //  fails to parse or the checks below)
    list = JSON.parse(m[1].replace(/([{,]\s*)(path|keep)\s*:/g, '$1"$2":'));
  } catch {
    return null;
  }
  if (!Array.isArray(list)) return null;
  const plain = (v) => typeof v === "string" && /^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/.test(v);
  for (const x of list) {
    if (!x || typeof x !== "object" || Array.isArray(x) || Object.keys(x).sort().join() !== "keep,path") return null;
    if (!plain(x.path) || !Array.isArray(x.keep) || !x.keep.every((k) => plain(k) && !k.includes("/"))) return null;
    const parent = x.path.slice(0, x.path.lastIndexOf("/"));
    if (!x.path.includes("/") || !paths.includes(parent)) return null;
  }
  return list;
}

// One source path's id at rev, as core's sourceIds has it: its object id ("-" absent); for a path with exclusions
// directly under it (v2), "less-excluded:" and the sha256 of its listing without them, plus a line per kept file.
function sourceId(git, rev, p, excluded) {
  const mine = excluded.filter((x) => x.path.slice(0, x.path.lastIndexOf("/")) === p);
  const id = git.revParse(`${rev}:${p}`);
  if (!mine.length || id === "-") return id;
  const drop = new Set(mine.map((x) => x.path));
  const lines = String(git.lsTree(rev, p)).split("\0").filter((l) => l && !drop.has(l.slice(l.indexOf("\t") + 1)));
  for (const x of mine) for (const k of x.keep) lines.push(`kept ${x.path}/${k} ${git.revParse(`${rev}:${x.path}/${k}`)}`);
  return "less-excluded:" + createHash("sha256").update(lines.join("\n")).digest("hex");
}

// The source at rev as core's sourceOf computes it there (its rule at rev, read as data): { source } or { reason }.
export function sourceAt(git, rev) {
  let rule;
  try {
    rule = git.show(rev, "scripts/wasm-modules.mjs");
  } catch {
    return { reason: "no scripts/wasm-modules.mjs: core's pin rule can't be read" };
  }
  const paths = sourcePathsOf(rule);
  // (exactly one tag, in live code; v2 also needs its exclusions and core's listing form, else this can't say what core
  //  computes)
  const live = liveCode(rule);
  const v1 = live.includes(`"${V1}\\n"`), v2 = live.includes(`"${V2}\\n"`);
  const excluded = v2 && !v1 ? sourceExcludedOf(rule, paths ?? []) : v1 && !v2 ? [] : null;
  if (!paths || !excluded || (v2 && !V2_HASHING.has(hashingOf(live) ?? ""))) return { reason: `core's wasm source rule isn't one this cloud reads (SOURCE_PATHS with "${V1}", or with "${V2}", SOURCE_EXCLUDED and core's known hashing code)` };
  const h = createHash("sha256").update(`${v2 ? V2 : V1}\n`);
  for (const p of paths) h.update(`${p} ${sourceId(git, rev, p, excluded)}\n`);
  return { source: h.digest("hex") };
}

export function pinsStateAt(git, rev) {
  // (the commit itself readable, or nothing is decided from it)
  if (!/^[0-9a-f]{40}$/.test(git.revParse(`${rev}^{commit}`))) return { state: "pending", reason: `${String(rev).slice(0, 8)} isn't a commit here` };
  let pinsText;
  try {
    pinsText = git.show(rev, "wasm/pins.json");
  } catch (e) {
    // (absent or unreadable alike: core's own rule has no answer without the file, so neither has this)
    return { state: "pending", reason: `no readable wasm/pins.json (${String(e?.message ?? e).split("\n")[0]})` };
  }
  let recorded;
  try {
    recorded = JSON.parse(pinsText).source ?? null;
  } catch (e) {
    return { state: "pending", reason: `wasm/pins.json isn't JSON: ${e.message}` };
  }
  if (typeof recorded !== "string" || !/^[0-9a-f]{64}$/.test(recorded)) return { state: "pending", reason: "wasm/pins.json records no source" };
  const at = sourceAt(git, rev);
  if (!at.source) return { state: "pending", reason: at.reason };
  const source = at.source;
  return source === recorded
    ? { state: "current" }
    : { state: "pending", reason: `its wasm/pins.json records another source's build (${recorded.slice(0, 12)}, not ${source.slice(0, 12)}): master's pin is pending` };
}
