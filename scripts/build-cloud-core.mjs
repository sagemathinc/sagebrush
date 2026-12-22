// Build the browser cloud core (cloud-core/: the restic v2 volume format the drive syncs, read and written in the
// page) for wasm32 and write wasm/sagebrush-cloud-core.wasm, which is pinned (wasm/pins.json) and fetched like the
// engine's modules, so the site ships it and building sagebrush does not need Rust.  cloud-core/rust-toolchain.toml
// is engine/rust-toolchain.toml's toolchain (scripts/test-wasm-new-module.mjs holds the two equal), and the Cargo
// home is written as CI's, /home/runner/.cargo (remappedRustflags, as the other builders do): a build here and CI's
// are the same bytes.  Run: node scripts/build-cloud-core.mjs
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { installWasm, relaunchUnderTargetLock, remappedRustflags } from "./install-engine-wasm.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// (its own crate and lock file, outside engine/'s workspace; `target` defaults to its own target directory)
export function buildCloudCore(target = resolve(process.env.CARGO_TARGET_DIR ?? join(root, "cloud-core", "target"))) {
  execFileSync("cargo", ["build", "--locked", "--release", "--target", "wasm32-unknown-unknown", "--target-dir", target], {
    cwd: join(root, "cloud-core"),
    stdio: "inherit",
    env: { ...process.env, RUSTFLAGS: remappedRustflags() },
  });
  const built = join(target, "wasm32-unknown-unknown", "release", "sagebrush_cloud_core.wasm");
  new WebAssembly.Module(readFileSync(built)); // validate
  return installWasm(built, join(root, "wasm", "sagebrush-cloud-core.wasm"));
}

// (run on its own: holding the target's lock as build-engine.mjs does, install-engine-wasm.mjs relaunchUnderTargetLock)
if (import.meta.url === `file://${process.argv[1]}`) {
  const target = resolve(process.env.CARGO_TARGET_DIR ?? join(root, "cloud-core", "target"));
  const locked = relaunchUnderTargetLock(target, [process.execPath, process.argv[1], ...process.argv.slice(2)]);
  if (locked !== null) process.exit(locked);
  console.log(`cloud-core: ${buildCloudCore(target)} bytes`);
}
