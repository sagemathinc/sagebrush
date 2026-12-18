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
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { fetchModules } from "./wasm-fetch.mjs";
import { unpublishedOnly } from "./wasm-fetch-or-build.mjs";
import { onTrack, runRefs } from "./pin-policy.mjs";
import { MODULES } from "./wasm-modules.mjs";

export const SKIPPED = "skipped (track pin unpublished)";
export const SKIPPED_PENDING = "skipped (new module's pin pending)";
// Whether a fetch failed only because pending pins omit a module just added: wasm-fetch's one-line refusal, naming only
// modules of MODULES, and nothing else
// (the whole message, exactly as wasm-fetch.mjs words it: one line, no carriage return, nothing before or after)
const PENDING = /^wasm-fetch: ([^\s,]+(?:, [^\s,]+)*) has no pin yet \(a module new in MODULES, pinned by master's pin commit after the merge\): build this commit's modules instead \(node scripts\/build-engine\.mjs\)$/;
export function pinPending(error) {
  const message = String(error?.message ?? "");
  if (/[\r\n]/.test(message)) return false;
  const m = PENDING.exec(message);
  return m !== null && m[1].split(", ").every((n) => MODULES.includes(n));
}

export async function optionalModules({ fetch = fetchModules, env = process.env, log = (line) => console.log(line) } = {}) {
  try {
    await fetch({ log });
    return "fetched";
  } catch (error) {
    if (pinPending(error)) {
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
