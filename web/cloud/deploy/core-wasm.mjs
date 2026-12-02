// The WebAssembly modules of a core checkout, by core's own wasm/pins.json: from the core that stopped committing
// them on, a checkout has only the pins.  Core's scripts/wasm-fetch.mjs gets each module (from its cache or the
// release bucket, checking every byte against its pin); then every pinned module must be exactly its pin, by length
// and sha256, or this fails and nothing is used.  A core from before the pins has its modules committed and no
// wasm/pins.json: nothing to do.  Everything it prints goes to stderr.  Used by web/cloud/deploy/build-release.sh, on
// the checkout it builds (since the hosted service moved into sagebrush, the repository itself).
// With --release (build-release.sh): the core's pins must be its own source's build (core's own pinsState, at the
// checkout), checked before anything is fetched.  Pending pins name another source's modules: the engine built from
// them would be this core's JavaScript with that source's WebAssembly, an engine core never publishes, so a release
// refuses it.  Without --release core's fetch only warns, as before.
//   node web/cloud/deploy/core-wasm.mjs <checkout> [--release]
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const core = process.argv[2];
const release = process.argv.slice(3).includes("--release");
const fail = (why) => {
  console.error(`core-wasm: ${why}`);
  process.exit(1);
};
if (!core || !existsSync(join(core, ".git"))) fail(`not a core checkout: ${core}`);
const pinsPath = join(core, "wasm", "pins.json");
if (!existsSync(pinsPath)) {
  console.error("core-wasm: this core has no wasm/pins.json (its modules are committed); nothing to fetch");
  process.exit(0);
}
let pins;
try {
  pins = Object.entries(JSON.parse(readFileSync(pinsPath, "utf8")).modules);
} catch (e) {
  fail(`wasm/pins.json: ${e.message}`);
}
if (!pins.length) fail("wasm/pins.json pins no module");
if (release) {
  let mod;
  try {
    mod = await import(pathToFileURL(join(core, "scripts", "wasm-modules.mjs")).href);
  } catch (e) {
    fail(`a release can't tell whether this core's pins are its own build (scripts/wasm-modules.mjs: ${e.message})`);
  }
  if (typeof mod.pinsState !== "function") fail("a release can't tell whether this core's pins are its own build (its scripts/wasm-modules.mjs has no pinsState)");
  let state;
  try {
    state = mod.pinsState(core);
  } catch (e) {
    fail(`a release can't tell whether this core's pins are its own build (pinsState: ${e.message})`);
  }
  if (state !== "current") fail(`this core's wasm pins are ${state}: they record another source's build, so its engine would mix this core's JavaScript with that source's WebAssembly, and core publishes no such engine. A release waits for master's pin`);
  console.error("core-wasm: the pins are this core's own build");
}
const r = spawnSync(process.execPath, [join("scripts", "wasm-fetch.mjs")], { cwd: core, stdio: ["ignore", 2, 2] });
if (r.status !== 0) fail(`core's scripts/wasm-fetch.mjs failed (${r.error?.code ?? `exit ${r.status ?? r.signal}`})`);
const bad = [];
for (const [name, pin] of pins) {
  let bytes;
  try {
    bytes = readFileSync(join(core, "wasm", name));
  } catch {
    bad.push(`${name}: missing`);
    continue;
  }
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  if (bytes.length !== pin?.bytes || sha256 !== pin?.sha256) bad.push(`${name}: ${bytes.length} bytes, sha256 ${sha256}, not its pin`);
}
if (bad.length) fail(`modules that aren't their pins:\n  ${bad.join("\n  ")}`);
console.error(`core-wasm: ${pins.length} modules, each exactly its pin`);
