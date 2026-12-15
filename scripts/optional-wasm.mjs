#!/usr/bin/env node
// The optional tier's WebAssembly modules (.github/workflows/optional.yml): the published modules wasm/pins.json
// names, fetched as scripts/wasm-fetch.mjs does.  On a track (scripts/pin-policy.mjs: a pull request into track/*, a
// push or dispatch on it) the engine runs ahead of its pin, which is published only with the track's pull into
// master: when every failure is a 404 there, the job's package tests are skipped, saying "skipped (track pin
// unpublished)", and they run on that pull, whose pins are published.  Any other failure, or a 404 off a track, fails.
// And anywhere, a module new in MODULES whose pin is pending (wasm/pins.json omits it until master's pin commit after
// its merge, design/wasm-artifacts.md section 13 "Adding a module": wasm-fetch refuses it, naming it, before any
// request) skips them too, saying "skipped (new module's pin pending)": they run once the pin lands.  Only that
// refusal, naming only modules of MODULES: any other failure, or one mixed with it, fails.
//   node scripts/optional-wasm.mjs     (writes skip=true or skip=false to $GITHUB_OUTPUT when it is set)
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { fetchModules } from "./wasm-fetch.mjs";
import { unpublishedOnly } from "./wasm-fetch-or-build.mjs";
import { onTrack, runRefs } from "./pin-policy.mjs";
import { MODULES, ROOT, parsePins } from "./wasm-modules.mjs";

export const SKIPPED = "skipped (track pin unpublished)";
export const SKIPPED_PENDING = "skipped (new module's pin pending)";
// Whether a fetch failed only because pending pins omit a module just added: wasm-fetch's one-line refusal, naming only
// modules of MODULES, and nothing else
// (the whole message, exactly as wasm-fetch.mjs words it: one line, no carriage return, nothing before or after)
const PENDING = /^wasm-fetch: ([^\s,]+(?:, [^\s,]+)*) has no pin yet \(a module new in MODULES, pinned by master's pin commit after the merge\): build this commit's modules instead \(node scripts\/build-engine\.mjs\)$/;
// The modules the refusal names, or null when the error isn't exactly that refusal
export function pendingNames(error) {
  const message = String(error?.message ?? "");
  if (/[\r\n]/.test(message)) return null;
  const m = PENDING.exec(message);
  const names = m === null ? null : m[1].split(", ");
  return names !== null && names.every((n) => MODULES.includes(n)) ? names : null;
}
export const pinPending = (error) => pendingNames(error) !== null;

// The modules the BASE branch pins: its wasm/pins.json, fetched at depth 1 (no history needed).  The base is a pull
// request's base branch, else the run's own branch (a push or the schedule).  A module the base already pins is no new
// module: a head that lacks its pin dropped it, and that fails (#16691).  Anything unreadable throws: never a skip.
export function basePinnedNames({ root = ROOT, env = process.env,
  git = (args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }) } = {}) {
  const ref = env.GITHUB_BASE_REF || env.GITHUB_REF_NAME;
  // (any branch name git takes, "release+fix" too, the Codex review of #16728; none starting "-", and git checks the rest)
  let valid = typeof ref === "string" && ref !== "" && !ref.startsWith("-");
  if (valid) try { git(["check-ref-format", `refs/heads/${ref}`]); } catch { valid = false; }
  if (!valid) throw new Error(`no base branch to read the pins from (${JSON.stringify(ref ?? null)})`);
  git(["fetch", "--quiet", "--depth=1", "origin", `refs/heads/${ref}`]);
  return Object.keys(parsePins(git(["show", "FETCH_HEAD:wasm/pins.json"]), MODULES, { partial: true }));
}

export async function optionalModules({ fetch = fetchModules, env = process.env, log = (line) => console.log(line),
  baseNames = () => basePinnedNames({ env }) } = {}) {
  try {
    await fetch({ log });
    return "fetched";
  } catch (error) {
    const pending = pendingNames(error);
    if (pending !== null) {
      // (only a module the base doesn't pin either: one it pins was dropped, and fails; an unreadable base fails too)
      let base;
      try {
        base = baseNames();
      } catch (e) {
        log(`::error title=optional packages::the base branch's wasm/pins.json can't be read (${e.message}): no skip`);
        throw error;
      }
      const dropped = pending.filter((n) => base.includes(n));
      if (dropped.length) {
        log(`::error title=optional packages::${dropped.join(", ")} is pinned on the base branch: its pin was dropped here, not a new module's pending pin`);
        throw error;
      }
      log(error.message);
      log(`::notice title=optional packages::${SKIPPED_PENDING}: the package tests run once master's pin commit pins it`);
      return "skipped-pending";
    }
    if (!onTrack(runRefs(env)) || !unpublishedOnly(error)) throw error;
    log(error.message);
    log(`::notice title=optional packages::${SKIPPED}: the package tests run on the track's pull into master`);
    return "skipped";
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.length > 2) {
    console.error("usage: node scripts/optional-wasm.mjs");
    process.exit(2);
  }
  try {
    const result = await optionalModules();
    const skipped = result === "skipped" || result === "skipped-pending";
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `skip=${skipped}\n`);
    if (skipped && process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `packages: ${result === "skipped" ? SKIPPED : SKIPPED_PENDING}\n`);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
