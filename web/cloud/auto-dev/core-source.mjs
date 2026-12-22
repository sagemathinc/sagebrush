// Core's own verdict on a commit's wasm pins, by THIS checkout's core code (scripts/wasm-modules.mjs), for pins.mjs:
// core's pinsState for the commit's wasm/pins.json (its text on stdin: data, never code) against the commit's own
// source (sourceOf at <rev>), so every rule core has (the source, every module of MODULES pinned since #16163, and
// any later one) is the planner's too.  Run as a child process with no secrets in its environment (git.mjs's
// coreSource); it reads git objects and writes the pins text to a fresh temporary folder for core to read.  It prints
// exactly one line:
//   current <64 hex>                   core says current; the commit's source
//   pending <64 hex>[ <name>,<name>]   core says pending; the source, and the modules its pins omit (when core says)
// or nothing (a non-zero exit): pins core's parser refuses, or no source.
//   node web/cloud/auto-dev/core-source.mjs <root> <rev> < pins.json
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { pathToFileURL } from "node:url";

const [root, rev] = process.argv.slice(2);
if (!root || !isAbsolute(root) || !/^[0-9a-f]{40}$/.test(rev ?? "")) process.exit(2);
const text = readFileSync(0, "utf8");
const core = await import(pathToFileURL(join(root, "scripts", "wasm-modules.mjs")).href);
const source = core.sourceOf(root, rev);
if (typeof source !== "string" || !/^[0-9a-f]{64}$/.test(source)) process.exit(1);
// (process.exitCode, never process.exit, inside: the temporary folder holding the pins is removed on every path)
const at = mkdtempSync(join(tmpdir(), "pins-at-"));
try {
  mkdirSync(join(at, "wasm"));
  writeFileSync(join(at, "wasm", "pins.json"), text);
  const state = core.pinsState(at, { source });
  if (state !== "current" && state !== "pending") {
    process.exitCode = 1;
  } else {
    // (the modules the pins omit, where core says so: readPins, since #16163)
    const unpinned = state === "pending" && typeof core.readPins === "function" ? core.readPins(at, { source }).unpinned ?? [] : [];
    process.stdout.write(`${state} ${source}${unpinned.length ? " " + unpinned.join(",") : ""}\n`);
  }
} catch {
  process.exitCode = 1;
} finally {
  rmSync(at, { recursive: true, force: true });
}
