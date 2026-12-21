// The sagebrush-host executables: one self-contained program per platform (bun build --compile: the Bun runtime and
// the host's code in one file, nothing else to install).
//   bun host/build.ts [--version 0.1.N] [--out DIR] [--targets linux-x64,linux-arm64,darwin-arm64,darwin-x64]
// Each is written as DIR/sagebrush-host-<platform>; --version stamps release/version.ts (without it: 0.1.0-dev, older than
// every release). The default targets are the four a release publishes; a test builds only this computer's.
//   --test-key <base64 Ed25519 public key>: a test build that trusts the test's own release key (release/key.ts);
//   never used for a release.
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { VERSION_RE } from "./src/release/upgrade.ts";

export const RELEASE_TARGETS = ["linux-x64", "linux-arm64", "darwin-arm64", "darwin-x64"];
const here = new URL(".", import.meta.url).pathname;

export function buildHost(o: { version?: string; out: string; targets: string[]; testKey?: string }): string[] {
  if (o.version !== undefined && !VERSION_RE.test(o.version)) throw new Error(`not a version: ${o.version}`);
  if (o.testKey !== undefined && !/^[A-Za-z0-9+/]{43}=$/.test(o.testKey)) throw new Error("--test-key: an Ed25519 public key, base64");
  mkdirSync(o.out, { recursive: true });
  const made: string[] = [];
  for (const t of o.targets) {
    if (!/^(linux|darwin|windows)-(x64|arm64)$/.test(t)) throw new Error(`not a target: ${t}`);
    const exe = join(o.out, `sagebrush-host-${t}${t.startsWith("windows") ? ".exe" : ""}`);
    const args = ["build", "--compile", `--target=bun-${t}`, "--minify-syntax", "--minify-whitespace",
      ...(o.version ? ["--define", `SB_BUILD_VERSION=${JSON.stringify(o.version)}`] : []),
      ...(o.testKey ? ["--define", `SB_TEST_RELEASE_KEY=${JSON.stringify(o.testKey)}`] : []),
      join(here, "src", "cli.ts"), "--outfile", exe];
    const r = Bun.spawnSync([process.execPath, ...args], { stdout: "pipe", stderr: "pipe" });
    if (r.exitCode !== 0) throw new Error(`bun build for ${t} failed (exit ${r.exitCode}):\n${r.stdout}${r.stderr}`);
    made.push(exe);
  }
  return made;
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  const arg = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
  const native = `${process.platform === "win32" ? "windows" : process.platform}-${process.arch}`;
  const targets = (arg("--targets") ?? RELEASE_TARGETS.join(",")).split(",").map((t) => (t === "native" ? native : t));
  for (const f of buildHost({ version: arg("--version"), out: resolve(arg("--out") ?? "dist/host"), targets, testKey: arg("--test-key") })) console.log(f);
}
