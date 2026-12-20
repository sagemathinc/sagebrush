// Build the reentrant Qhull from SciPy 1.18.1. Zig provides clang, the
// wasm linker and a single pinned WASI libc on every build host.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { installWasm, stripCustomSections } from "./install-engine-wasm.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "engine", "qhull");
const requirements = join(root, "scripts", "native-build-requirements.txt");
const pins = readFileSync(requirements, "utf8");
const [, version] = /^ziglang==([0-9.]+)\s/m.exec(pins) ?? [];
if (!version) throw new Error("Missing Zig pin in native-build-requirements.txt");

function compiler(target) {
  if (process.platform !== "linux" || process.arch !== "x64") return process.env.ZIG ?? "zig";
  // Key the installation by the release requirements, including the wheel hashes.
  const dir = join(target, createHash("sha256").update(pins).digest("hex"));
  const exe = join(dir, "ziglang", "zig");
  if (!existsSync(exe)) {
    execFileSync("python3", ["-m", "pip", "install", "--only-binary=:all:", "--no-deps",
      "--require-hashes", "--target", dir, "-r", requirements], { stdio: "inherit" });
  }
  return exe;
}

function verifySources() {
  const files = readdirSync(join(src, "libqhull_r")).sort();
  const sums = files.map(f => {
    const path = "libqhull_r/" + f;
    return createHash("sha256").update(readFileSync(join(src, path))).digest("hex") + "  " + path + "\n";
  }).join("");
  if (sums !== readFileSync(join(src, "SHA256SUMS"), "utf8")) throw new Error("Qhull source differs from SHA256SUMS");
}

function verifyNotices() {
  const license = readFileSync(join(src, "libqhull_r", "COPYING.txt"));
  for (const file of ["NOTICE.md", "packages/sagebrush/THIRD-PARTY-NOTICES.txt"]) {
    if (!readFileSync(join(root, file)).includes(license)) throw new Error(file + " is missing the Qhull notice");
  }
}

export function buildQhull(target = join(process.env.CARGO_TARGET_DIR ?? join(root, "engine", "target"), "qhull")) {
  verifySources();
  target = resolve(target);
  mkdirSync(target, { recursive: true });
  const zig = compiler(target);
  if (execFileSync(zig, ["version"], { encoding: "utf8" }).trim() !== version) throw new Error(`Qhull needs Zig ${version}`);
  const built = join(target, "qhull.wasm");
  const sources = readdirSync(join(src, "libqhull_r")).filter(f => f.endsWith(".c")).sort().map(f => join("libqhull_r", f));
  execFileSync(zig, ["cc", "-target", "wasm32-wasi", "-mexec-model=reactor", "-Wl,-z,stack-size=1048576",
    "-Wl,--import-memory", "-Wl,--initial-memory=2097152", "-Wl,--export=malloc", "-Wl,--export=run",
    "-O3", "-ffp-contract=off", "-Dqsort=spatial_qsort", "-D_GNU_SOURCE", "-D_WASI_EMULATED_PROCESS_CLOCKS", "-Iinclude",
    "bridge.c", ...sources, "-o", built], { cwd: src, stdio: "inherit" });
  const bytes = stripCustomSections(readFileSync(built));
  new WebAssembly.Module(bytes);
  writeFileSync(built, bytes);
  return installWasm(built, join(root, "wasm", "sagebrush-qhull.wasm"));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--check")) {
    verifySources();
    verifyNotices();
    console.log("Qhull source hashes and both notices match");
  } else console.log(`qhull: ${buildQhull()} bytes`);
}
