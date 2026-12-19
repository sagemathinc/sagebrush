// Build the reentrant Qhull from SciPy 1.18.1. Zig provides clang, the
// wasm linker and a single pinned WASI libc on every build host.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { installWasm, stripCustomSections } from "./install-engine-wasm.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "engine", "qhull");
const version = "0.14.1";

function compiler(target) {
  // On Linux CI install only the exact, hash-checked compiler wheel in
  // the build directory. Other hosts can point ZIG at the same release.
  if (process.env.ZIG) return process.env.ZIG;
  if (process.platform !== "linux" || process.arch !== "x64") return "zig";
  const dir = join(target, "zig-" + version);
  const exe = join(dir, "ziglang", "zig");
  if (!existsSync(exe)) {
    const sha = "6eb9d4d759b292c83810dbee2e9e8e3fbfbf01d864e6e9811bae711fd74e1c2f";
    const pin = join(target, "compiler.txt");
    writeFileSync(pin, `ziglang==${version} --hash=sha256:${sha}\n`);
    execFileSync("python3", ["-m", "pip", "install", "--only-binary=:all:", "--no-deps", "--require-hashes", "--target", dir, "-r", pin], { stdio: "inherit" });
  }
  return exe;
}

export function buildQhull(target = join(process.env.CARGO_TARGET_DIR ?? join(root, "engine", "target"), "qhull")) {
  target = resolve(target);
  mkdirSync(target, { recursive: true });
  const zig = compiler(target);
  if (execFileSync(zig, ["version"], { encoding: "utf8" }).trim() !== version) throw new Error(`Qhull needs Zig ${version}`);
  const built = join(target, "qhull.wasm");
  const sources = readdirSync(join(src, "libqhull_r")).filter(f => f.endsWith(".c")).sort().map(f => join("libqhull_r", f));
  execFileSync(zig, ["cc", "-target", "wasm32-wasi", "-mexec-model=reactor", "-Wl,-z,stack-size=1048576",
    "-Wl,--import-memory", "-Wl,--initial-memory=2097152", "-Wl,--export=malloc", "-Wl,--export=run",
    "-O3", "-ffp-contract=off", "-D_GNU_SOURCE", "-D_WASI_EMULATED_PROCESS_CLOCKS", "-Iinclude",
    "bridge.c", ...sources, "-o", built], { cwd: src, stdio: "inherit" });
  const bytes = stripCustomSections(readFileSync(built));
  new WebAssembly.Module(bytes);
  writeFileSync(built, bytes);
  return installWasm(built, join(root, "wasm", "sagebrush-qhull.wasm"));
}

if (import.meta.url === `file://${process.argv[1]}`) console.log(`qhull: ${buildQhull()} bytes`);
