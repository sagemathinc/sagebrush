// Whether a core commit's wasm pins are its own source's build (core's scripts/wasm-modules.mjs pinsState, read at that
// commit): "current" when wasm/pins.json records the commit's own wasm source, "pending" when it records another's.
// A pending core's engine would be its JavaScript with another source's WebAssembly (the pins name the modules
// cloud's build fetches), an engine core never publishes; so a bump never selects one, and a release build refuses
// one (scripts/core-wasm.mjs --release).  Core's rule is read as DATA at that commit, never run here (the plan holds
// the bump App's token): its SOURCE_PATHS literal and its "wasm-source v1" tag.  A rule this can't read is pending,
// with the reason, so a change of core's rule stops the bump rather than passing it.  So is a commit with no
// wasm/pins.json, as core's own pinsState has it (it reads the file): every descendant of a core.lock has one.
//   pinsStateAt(git, rev) -> { state: "current" | "pending", reason? }
//   git: { show(rev, path) (throws when absent), revParse(spec) ("-" when absent) }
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
  let rule;
  try {
    rule = git.show(rev, "scripts/wasm-modules.mjs");
  } catch {
    return { state: "pending", reason: "no scripts/wasm-modules.mjs: core's pin rule can't be read" };
  }
  const paths = sourcePathsOf(rule);
  if (!paths || !rule.includes(`"${TAG}\\n"`)) return { state: "pending", reason: "core's wasm source rule isn't the one this cloud reads (SOURCE_PATHS and \"wasm-source v1\")" };
  const h = createHash("sha256").update(`${TAG}\n`);
  for (const p of paths) h.update(`${p} ${git.revParse(`${rev}:${p}`)}\n`);
  const source = h.digest("hex");
  return source === recorded
    ? { state: "current" }
    : { state: "pending", reason: `its wasm/pins.json records another source's build (${recorded.slice(0, 12)}, not ${source.slice(0, 12)}): master's pin is pending` };
}
