// Whether a core commit's wasm pins are its own source's build (core's scripts/wasm-modules.mjs pinsState, read at that
// commit): "current" when wasm/pins.json records the commit's own wasm source, "pending" when it records another's.
// A pending core's engine would be its JavaScript with another source's WebAssembly (the pins name the modules
// cloud's build fetches), an engine core never publishes; so a bump never selects one, and a release build refuses
// one (scripts/core-wasm.mjs --release).  Core's rule is read as DATA at that commit, never run here (the plan holds
// the bump App's token): its SOURCE_PATHS literal and its tag, "wasm-source v1" (each path's object id) or
// "wasm-source v2" (the same, less each crate's integration tests, engine/<crate>/tests/: core's SOURCE_EXCLUDE,
// which test-plan holds equal to EXCLUDE_V2 here).  A rule this can't read is pending,
// with the reason, so a change of core's rule stops the bump rather than passing it.  So is a commit with no
// wasm/pins.json, as core's own pinsState has it (it reads the file): every commit since the pins has one.
//   pinsStateAt(git, rev) -> { state: "current" | "pending", reason? }
//   git: { show(rev, path) (throws when absent), revParse(spec) ("-" when absent), lsTree(rev, path) (git ls-tree -r -z
//        entries, for a v2 rule) }
// And, for a commit whose pins are pending, master's source manifest of its source (core's
// design/wasm-artifacts.md section 14: the pins of that source, published once by master's push run with the modules):
//   sourceManifestAt(git, rev, { fetchImpl, base }) -> { ok: true, url } | { ok: false, reason }
// The plan only reads it (no credential) and checks its shape and source; the release build fetches it again, takes
// it as the checkout's pins and holds every module to it (web/cloud/deploy/core-wasm.mjs --release), so a manifest
// alone never deploys anything.
import { createHash } from "node:crypto";
import { readCapped } from "../deploy/read-capped.mjs";

const TAGS = ["wasm-source v1", "wasm-source v2"];
export const EXCLUDE_V2 = /^engine\/[^/]+\/tests\//;

// SOURCE_PATHS at rev, from core's wasm-modules.mjs text: the one `export const SOURCE_PATHS = [ ... ];` of plain
// string literals, or null
export function sourcePathsOf(text) {
  const m = /export const SOURCE_PATHS = \[([^\]]*)\];/.exec(String(text));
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

// The source at rev by core's rule (read as data), or the reason it can't be told
export function sourceAt(git, rev) {
  let rule;
  try {
    rule = git.show(rev, "scripts/wasm-modules.mjs");
  } catch {
    return { reason: "no scripts/wasm-modules.mjs: core's pin rule can't be read" };
  }
  const paths = sourcePathsOf(rule);
  // (the rule's tag, written in its text as core writes it: the v1 literal, or v2's SOURCE_TAG constant; exactly one)
  const tags = TAGS.filter((t) => (t.endsWith("v1") ? rule.includes(`"${t}\\n"`) : rule.includes(`export const SOURCE_TAG = "${t}";`)));
  if (!paths || tags.length !== 1) return { reason: "core's wasm source rule isn't one this cloud reads (SOURCE_PATHS and \"wasm-source v1\" or v2)" };
  const tag = tags[0], h = createHash("sha256").update(`${tag}\n`);
  for (const p of paths) {
    let id = git.revParse(`${rev}:${p}`);
    // (v2: a directory's id is always its listing less the excluded entries, as core's sourceIds; a file keeps its
    // object id.  A directory is a path whose listing names anything but the path itself.)
    if (tag.endsWith("v2") && id !== "-") {
      const entries = git.lsTree(rev, p), pathOf = (e) => e.slice(e.indexOf("\t") + 1);
      if (entries.some((e) => pathOf(e) !== p)) id = "x" + createHash("sha256").update(entries.filter((e) => !EXCLUDE_V2.test(pathOf(e))).join("\0")).digest("hex");
    }
    h.update(`${p} ${id}\n`);
  }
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

// Where master publishes source manifests: core's SOURCE_BASE (scripts/wasm-modules.mjs; test-plan holds the two equal)
export const SOURCE_BASE = "https://get.sagebrush.space/wasm/source/";
const MANIFEST_MAX = 16 << 10;

export async function sourceManifestAt(git, rev, { fetchImpl = fetch, base = SOURCE_BASE } = {}) {
  const at = sourceAt(git, rev);
  if (!at.source) return { ok: false, reason: at.reason };
  // (the module names it must pin: exactly those of the commit's own wasm/pins.json, whatever source that records)
  let names;
  try {
    const m = JSON.parse(git.show(rev, "wasm/pins.json")).modules;
    names = m && typeof m === "object" && !Array.isArray(m) ? Object.keys(m).sort() : [];
  } catch (e) {
    return { ok: false, reason: `no readable wasm/pins.json to name the modules (${String(e?.message ?? e).split("\n")[0]})` };
  }
  if (!names.length) return { ok: false, reason: "wasm/pins.json names no module" };
  const url = `${base}${at.source}.json`;
  let text;
  try {
    const res = await fetchImpl(url, { redirect: "error", signal: AbortSignal.timeout(30_000) });
    if (res.status === 404) return { ok: false, reason: `master hasn't published the source manifest of ${at.source.slice(0, 12)} (404)` };
    if (res.status !== 200) return { ok: false, reason: `the source manifest of ${at.source.slice(0, 12)}: HTTP ${res.status}` };
    const body = await readCapped(res, MANIFEST_MAX);
    if (!body.ok) return { ok: false, reason: `the source manifest of ${at.source.slice(0, 12)}: ${body.reason}` };
    text = body.bytes.toString("utf8");
  } catch (e) {
    return { ok: false, reason: `the source manifest of ${at.source.slice(0, 12)}: ${e?.message ?? e}` };
  }
  let doc;
  try {
    doc = JSON.parse(text);
  } catch (e) {
    return { ok: false, reason: `the source manifest of ${at.source.slice(0, 12)} isn't JSON: ${e.message}` };
  }
  const bad = (why) => ({ ok: false, reason: `the source manifest of ${at.source.slice(0, 12)}: ${why}` });
  if (!doc || typeof doc !== "object" || Array.isArray(doc) || Object.keys(doc).sort().join() !== "modules,source,v" || doc.v !== 1) return bad('not {"v": 1, "source", "modules"}');
  if (doc.source !== at.source) return bad(`it records ${String(doc.source).slice(0, 12)}`);
  const mods = doc.modules;
  if (!mods || typeof mods !== "object" || Array.isArray(mods) || Object.keys(mods).sort().join() !== names.join()) return bad(`it doesn't pin exactly ${names.join(", ")}`);
  for (const n of names) {
    const p = mods[n];
    if (!p || typeof p !== "object" || Object.keys(p).sort().join() !== "bytes,sha256" || typeof p.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(p.sha256) || !Number.isSafeInteger(p.bytes) || p.bytes <= 0) return bad(`${n} isn't {"sha256", "bytes"}`);
  }
  return { ok: true, url };
}
