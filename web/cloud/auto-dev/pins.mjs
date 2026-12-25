// Whether a core commit's wasm pins are its own source's build (core's scripts/wasm-modules.mjs pinsState, read at that
// commit): "current" when wasm/pins.json records the commit's own wasm source, "pending" when it records another's.
// A pending core's engine would be its JavaScript with another source's WebAssembly (the pins name the modules
// cloud's build fetches), an engine core never publishes; so a bump never selects one, and a release build refuses
// one (scripts/core-wasm.mjs --release).  Which source a commit has is core's rule at that commit:
// - when the commit's scripts/wasm-modules.mjs is this checkout's own (the same blob), core's own sourceOf computes it,
//   exactly: this checkout's code (the code already deciding), in a child process without the job's secrets
//   (git.coreSource, core-source.mjs).  Since #13115 core's rule is "wasm-source v2" or later, which only core's code can
//   say (#16029: v1 alone had made every master commit since pending here, and DEV stuck).
// - else, a "wasm-source v1" rule is read as DATA at that commit (its SOURCE_PATHS literal and tag), never run: every
//   commit before #13115.
// - else the commit is pending, with the reason: another rule past v1 is one this checkout can't compute, so a change of
//   core's rule stops the bump rather than passing it.
// So is a commit with no wasm/pins.json, as core's own pinsState has it (it reads the file): every commit since the
// pins has one.
//   pinsStateAt(git, rev) -> { state: "current" | "pending", reason? }
//   git: { show(rev, path) (throws when absent), revParse(spec) ("-" when absent),
//          ruleBlob() (this checkout's scripts/wasm-modules.mjs blob id, or null), coreSource(rev, pinsText) ({ state, source, unpinned }, or null) }
import { createHash } from "node:crypto";

const TAG = "wasm-source v1";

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

// The source at rev as core's rule there has it: { source } or { reason }.
export function sourceAt(git, rev, pinsText = "") {
  // (core's own code, when the commit's rule is this checkout's: exact by construction; it also says whether the
  //  commit's pins name every module of its MODULES, core's rule since #16163: pins omitting one are pending)
  const mine = git.ruleBlob?.() ?? null;
  const theirs = git.revParse(`${rev}:scripts/wasm-modules.mjs`);
  if (mine && theirs === mine) {
    const r = git.coreSource?.(rev, pinsText) ?? null;
    if (!r) return { reason: "core's own pinsState gave no answer for it (its pins refused by core's parser, or no source)" };
    // (core's own state is the answer, with the source for the reason: every rule core has holds here too)
    return { source: r.source, state: r.state, unpinned: r.unpinned };
  }
  let rule;
  try {
    rule = git.show(rev, "scripts/wasm-modules.mjs");
  } catch {
    return { reason: "no scripts/wasm-modules.mjs: core's pin rule can't be read" };
  }
  const paths = sourcePathsOf(rule);
  // (a rule naming any other "wasm-source" version is never read as v1, even with v1's line in it: #13115 itself)
  if (!paths || !rule.includes(`"${TAG}\\n"`) || /wasm-source v(?!1\b)\d/.test(rule)) return { reason: "its wasm source rule isn't this checkout's, nor a \"wasm-source v1\" rule this cloud reads as data" };
  const h = createHash("sha256").update(`${TAG}\n`);
  for (const p of paths) h.update(`${p} ${git.revParse(`${rev}:${p}`)}\n`);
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
  const at = sourceAt(git, rev, pinsText);
  if (!at.source) return { state: "pending", reason: at.reason };
  const source = at.source;
  // (core's own verdict, where core computed it: "current" only when core says so (#16163's rule among them))
  if (at.state) {
    if (at.state === "current" && source === recorded) return { state: "current" };
    if (at.unpinned?.length) return { state: "pending", reason: `its wasm/pins.json omits ${at.unpinned.join(", ")} (a module new in core's MODULES): master's pin is pending` };
    if (source === recorded) return { state: "pending", reason: "core's own pinsState says pending for it" };
  }
  return source === recorded
    ? { state: "current" }
    : { state: "pending", reason: `its wasm/pins.json records another source's build (${recorded.slice(0, 12)}, not ${source.slice(0, 12)}): master's pin is pending` };
}
