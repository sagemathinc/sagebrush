// Build the Sagebrush engines (engine/web: modular symbols, a_p, ...) for
// wasm32 and write wasm/sagebrush-engine.wasm (and engine/nd's wasm/sagebrush-nd.wasm, scripts/build-nd.mjs, the PNG module's
// wasm/sagebrush-raster.wasm, scripts/build-raster.mjs, the multiprecision core's wasm/sagebrush-mp.wasm,
// scripts/build-mp.mjs, the decision-tree kernel's wasm/sagebrush-skltree.wasm, scripts/build-skltree.mjs,
// the clustering and minimization kernels' wasm/sagebrush-algos.wasm, scripts/build-algos.mjs, and the browser cloud core's wasm/sagebrush-cloud-core.wasm, scripts/build-cloud-core.mjs).  Their sha256 and length are pinned in wasm/pins.json, and the published
// modules are fetched by those pins (scripts/wasm-fetch.mjs), so building sagebrush does not need Rust.  Run: node scripts/build-engine.mjs
import { execFileSync } from "node:child_process";
import { installWasm, namesLocalCargoHome, relaunchUnderTargetLock, remappedRustflags } from "./install-engine-wasm.mjs";
import { buildNd } from "./build-nd.mjs";
import { buildRaster } from "./build-raster.mjs";
import { buildMp } from "./build-mp.mjs";
import { buildSkltree } from "./build-skltree.mjs";
import { buildAlgos } from "./build-algos.mjs";
import { buildCloudCore } from "./build-cloud-core.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const target = process.env.CARGO_TARGET_DIR ?? join(root, "engine", "target");
// (the build holds the target's lock: this script runs again under it, install-engine-wasm.mjs relaunchUnderTargetLock)
const locked = relaunchUnderTargetLock(target, [process.execPath, fileURLToPath(import.meta.url), ...process.argv.slice(2)]);
if (locked !== null) process.exit(locked);
// (the Cargo home written as CI's: the module's panic messages name the crates' source files, so a build here gives
// CI's bytes and its pin; the PNG and multiprecision builders do the same)
execFileSync("cargo", ["build", "--release", "-p", "sagebrush-web", "--target", "wasm32-unknown-unknown"], {
  cwd: join(root, "engine"),
  stdio: "inherit",
  env: { ...process.env, CARGO_TARGET_DIR: target, RUSTFLAGS: remappedRustflags() },
});
const src = join(target, "wasm32-unknown-unknown", "release", "sagebrush_web.wasm");
new WebAssembly.Module(readFileSync(src)); // validate
installWasm(src, join(root, "wasm", "sagebrush-engine.wasm"));
console.log(`engine: ${readFileSync(src).length} bytes`);
// (and the numerics core's module, numerics-core r4.2: check-fresh-wasm.mjs then holds both to their sources)
console.log(`nd: ${buildNd(join(target, "nd"))} bytes`);
// (and the PNG module, engine/raster, likewise held to its source)
console.log(`raster: ${buildRaster(join(target, "raster"))} bytes`);
// (and the multiprecision core, engine/mp, likewise held to its source)
console.log(`mp: ${buildMp(join(target, "mp"))} bytes`);
// (and the decision-tree kernel, engine/skltree, likewise held to its source)
console.log(`skltree: ${buildSkltree(join(target, "skltree"))} bytes`);
// (and the clustering and minimization kernels, engine/algos, likewise held to their source)
console.log(`algos: ${buildAlgos(join(target, "algos"))} bytes`);
// (and the browser cloud core, cloud-core/, its own crate with the same pinned toolchain, likewise held to its source)
console.log(`cloud-core: ${buildCloudCore(join(target, "cloud-core"))} bytes`);
// (a module that still names this machine's Cargo home wasn't remapped, and can't equal its pin: refused)
for (const name of ["sagebrush-engine.wasm", "sagebrush-nd.wasm", "sagebrush-raster.wasm", "sagebrush-mp.wasm", "sagebrush-skltree.wasm", "sagebrush-algos.wasm", "sagebrush-cloud-core.wasm"]) {
  if (namesLocalCargoHome(readFileSync(join(root, "wasm", name)))) {
    console.error(`wasm/${name} names this machine's Cargo home: its build didn't remap it to CI's (--remap-path-prefix)`);
    process.exit(1);
  }
}
