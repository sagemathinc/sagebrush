// node scripts/build-cloud-core.mjs
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { installWasm, remappedRustflags } from "./install-engine-wasm.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const cwd = join(root, "cloud-core");
const target = resolve(process.env.CARGO_TARGET_DIR ?? join(cwd, "target"));
const arch = "wasm32-unknown-unknown";
execFileSync("cargo", ["build", "--locked", "--release", "--target", arch, "--target-dir", target], {
  cwd, stdio: "inherit", env: { ...process.env, RUSTFLAGS: remappedRustflags() },
});
const built = join(target, arch, "release", "sagebrush_cloud_core.wasm");
new WebAssembly.Module(readFileSync(built));
console.log(`cloud-core: ${installWasm(built, join(root, "wasm", "sagebrush-cloud-core.wasm"))} bytes`);
