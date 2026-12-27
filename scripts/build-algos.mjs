// Build the module of the clustering and minimization kernels (engine/algos) for wasm32 and write
// wasm/sagebrush-algos.wasm, which is pinned (wasm/pins.json) and fetched so that building sagebrush does not
// need Rust.  Everything is as in scripts/build-skltree.mjs, the decision trees' module: single-threaded, no SIMD, no atomics (test/skltree-wasm.test.ts holds both modules to that), optimized for speed,
// and the Cargo home written as CI's.  Run: node scripts/build-algos.mjs
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { installWasm, remappedRustflags, stripCustomSections, relaunchUnderTargetLock } from "./install-engine-wasm.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// (its own target directory: its RUSTFLAGS differ from the engine's)
export function buildAlgos(target = join(process.env.CARGO_TARGET_DIR ?? join(root, "engine", "target"), "algos")) {
  const features = "-C target-feature=-simd128,-relaxed-simd";
  const own = process.env.RUSTFLAGS ? `${features} ${process.env.RUSTFLAGS}` : features;
  execFileSync("cargo", ["build", "--release", "-p", "sagebrush-algos", "--target", "wasm32-unknown-unknown", "--config", "profile.release.package.dlmalloc.opt-level=3"], {
    cwd: join(root, "engine"),
    stdio: "inherit",
    env: { ...process.env, CARGO_TARGET_DIR: target, RUSTFLAGS: remappedRustflags({ ...process.env, RUSTFLAGS: own }) },
  });
  const built = join(target, "wasm32-unknown-unknown", "release", "sagebrush_algos.wasm");
  const stripped = built.replace(/\.wasm$/, ".stripped.wasm");
  writeFileSync(stripped, stripCustomSections(readFileSync(built)));
  new WebAssembly.Module(readFileSync(stripped)); // validate
  return installWasm(stripped, join(root, "wasm", "sagebrush-algos.wasm"));
}

// (run on its own: holding the target's lock as build-engine.mjs does, install-engine-wasm.mjs relaunchUnderTargetLock)
if (import.meta.url === `file://${process.argv[1]}`) {
  const locked = relaunchUnderTargetLock(process.env.CARGO_TARGET_DIR ?? join(root, "engine", "target"), [process.execPath, process.argv[1], ...process.argv.slice(2)]);
  if (locked !== null) process.exit(locked);
  console.log(`algos: ${buildAlgos()} bytes`);
}
