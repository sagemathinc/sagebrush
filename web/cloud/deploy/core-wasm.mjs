// The WebAssembly modules of a core checkout, by core's own wasm/pins.json: from the core that stopped committing
// them on, a checkout has only the pins.  Core's scripts/wasm-fetch.mjs gets each module (from its cache or the
// release bucket, checking every byte against its pin); then every pinned module must be exactly its pin, by length
// and sha256, or this fails and nothing is used.  A core from before the pins has its modules committed and no
// wasm/pins.json: nothing to do.  Everything it prints goes to stderr.  Used by web/cloud/deploy/build-release.sh, on
// the checkout it builds (since the hosted service moved into sagebrush, the repository itself).
// With --release (build-release.sh): the core's pins must be its own source's build (core's own pinsState, at the
// checkout), checked before anything is fetched.  Pending pins name another source's modules: the engine built from
// them would be this core's JavaScript with that source's WebAssembly, an engine core never publishes, so a release
// refuses it, unless master has built and published this very source: its source manifest (design/wasm-artifacts.md
// section 14), fetched from core's SOURCE_BASE under the name core's sourceOf gives this checkout, must be exactly
// that source's pins (core's parseSourceManifest); it is then written as the checkout's wasm/pins.json (the one tracked
// file this changes: build-release.sh allows exactly it), the pins are checked again to be this source's, and the
// fetch and the byte checks below hold every module to it as to any pin.  A manifest alone never makes a build: a
// module it names that isn't published as named fails it.  Without --release core's fetch only warns, as before.
//   node web/cloud/deploy/core-wasm.mjs <checkout> [--release]
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { readCapped } from "./read-capped.mjs";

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
const readPins = () => {
  let pins;
  try {
    pins = Object.entries(JSON.parse(readFileSync(pinsPath, "utf8")).modules);
  } catch (e) {
    fail(`wasm/pins.json: ${e.message}`);
  }
  if (!pins.length) fail("wasm/pins.json pins no module");
  return pins;
};
readPins();
// The source manifest of this checkout's own source, or the reason there is none (core's helpers, read from it)
async function sourceManifest(mod) {
  if (typeof mod.sourceOf !== "function" || typeof mod.parseSourceManifest !== "function" || typeof mod.SOURCE_BASE !== "string") return { why: "this core has no source manifests (scripts/wasm-modules.mjs: sourceOf, parseSourceManifest, SOURCE_BASE)" };
  const source = mod.sourceOf(core);
  if (typeof source !== "string" || !/^[0-9a-f]{64}$/.test(source)) return { why: "this checkout's wasm source is unknown" };
  const url = `${mod.SOURCE_BASE}${source}.json`, max = Number.isSafeInteger(mod.SOURCE_MANIFEST_MAX) ? mod.SOURCE_MANIFEST_MAX : 16 << 10;
  let res, text;
  try {
    res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(30_000) });
    if (res.status === 404) return { why: `master hasn't published this source's manifest (${url}: 404)` };
    if (res.status !== 200) return { why: `${url}: HTTP ${res.status}` };
    const body = await readCapped(res, max);
    if (!body.ok) return { why: `${url}: ${body.reason}` };
    text = body.bytes.toString("utf8");
  } catch (e) {
    return { why: `${url}: ${e.message}` };
  }
  try {
    mod.parseSourceManifest(text, source);
  } catch (e) {
    return { why: `${url}: ${e.message}` };
  }
  return { source, url, text };
}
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
  if (state !== "current") {
    const man = await sourceManifest(mod);
    if (!man.text) fail(`this core's wasm pins are ${state}: they record another source's build, so its engine would mix this core's JavaScript with that source's WebAssembly, and core publishes no such engine; and ${man.why}. A release waits for master's pin or this source's manifest`);
    const tmp = `${pinsPath}.manifest-${process.pid}`;
    writeFileSync(tmp, man.text);
    renameSync(tmp, pinsPath);
    let again;
    try {
      again = mod.pinsState(core);
    } catch (e) {
      fail(`the source manifest, written as wasm/pins.json, can't be read back (pinsState: ${e.message})`);
    }
    if (again !== "current") fail(`the source manifest, written as wasm/pins.json, isn't this core's own build (${again})`);
    console.error(`core-wasm: the pins are this core's own build, from master's source manifest ${man.url}`);
  } else console.error("core-wasm: the pins are this core's own build");
}
const pins = readPins();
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
