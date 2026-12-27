// Build the wasm modules of the packs' kernels, one for each crate engine/algos-<area>, and write them as one file,
// wasm/sagebrush-algos.wasm (scripts/algos-archive.mjs), which is pinned (wasm/pins.json) and fetched so that building
// sagebrush does not need Rust.  Everything is as in scripts/build-skltree.mjs, the decision trees' module:
// single-threaded, no SIMD, no atomics (test/skltree-wasm.test.ts holds the modules to that), optimized for speed,
// deterministic for the pinned toolchain.  Run: node scripts/build-algos.mjs
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { packAlgos } from "./algos-archive.mjs";
import { installWasm, remappedRustflags, stripCustomSections, relaunchUnderTargetLock } from "./install-engine-wasm.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** The areas with a module, each named in engine/algo-host/areas.json. */
export function algoAreas(at = root) {
  const known = JSON.parse(readFileSync(join(at, "engine", "algo-host", "areas.json"), "utf8"));
  const areas = readdirSync(join(at, "engine")).filter((d) => d.startsWith("algos-")).map((d) => d.slice("algos-".length)).sort();
  for (const area of areas) if (!Object.hasOwn(known, area)) throw new Error(`engine/algos-${area} is not in engine/algo-host/areas.json`);
  return areas;
}

// (its own target directory: its RUSTFLAGS differ from the engine's)
export function buildAlgos(target = join(process.env.CARGO_TARGET_DIR ?? join(root, "engine", "target"), "algos")) {
  const features = "-C target-feature=-simd128,-relaxed-simd";
  const own = process.env.RUSTFLAGS ? `${features} ${process.env.RUSTFLAGS}` : features, areas = algoAreas();
  execFileSync("cargo", ["build", "--release", ...areas.flatMap((a) => ["-p", `sagebrush-algos-${a}`]), "--target", "wasm32-unknown-unknown", "--config", "profile.release.package.dlmalloc.opt-level=3"], {
    cwd: join(root, "engine"),
    stdio: "inherit",
    env: { ...process.env, CARGO_TARGET_DIR: target, RUSTFLAGS: remappedRustflags({ ...process.env, RUSTFLAGS: own }) },
  });
  const parts = {};
  for (const area of areas) {
    const module = stripCustomSections(readFileSync(join(target, "wasm32-unknown-unknown", "release", `sagebrush_algos_${area}.wasm`)));
    new WebAssembly.Module(module); // validate
    parts[area] = module;
    console.log(`algos/${area}: ${module.length} bytes, ${gzipSync(module, { level: 9 }).length} gzipped`);
  }
  const all = join(target, "sagebrush-algos.wasm");
  writeFileSync(all, packAlgos(parts));
  return installWasm(all, join(root, "wasm", "sagebrush-algos.wasm"));
}

// (run on its own: holding the target's lock as build-engine.mjs does, install-engine-wasm.mjs relaunchUnderTargetLock)
if (import.meta.url === `file://${process.argv[1]}`) {
  const locked = relaunchUnderTargetLock(process.env.CARGO_TARGET_DIR ?? join(root, "engine", "target"), [process.execPath, process.argv[1], ...process.argv.slice(2)]);
  if (locked !== null) process.exit(locked);
  console.log(`algos: ${buildAlgos()} bytes`);
}
