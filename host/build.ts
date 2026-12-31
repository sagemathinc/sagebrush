// The sagebrush-host executables: one self-contained program per platform (bun build --compile: the Bun runtime and
// the host's code in one file, nothing else to install).
//   bun host/build.ts [--version 0.1.N] [--out DIR] [--targets linux-x64,...|native] [--keys ACTIVE,RECOVERY]
// Each is written as DIR/sagebrush-host-<platform>; --version stamps release/version.ts (without it: 0.1.0-dev, older than
// every release). The default targets are the four a release publishes; a test builds only this computer's. No channel is
// built in: a release tried in dev goes to stable as it is, the same files (release/promote.mjs).
// The keys the host trusts (release/key.ts): without --keys, the production keys, and the build refuses while they're
// unset, or if one is the prototype's key (a released host must never trust it). --keys (a test's or a developer's
// own keys) is never used by the release workflow.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { moduleState, pinsState, readPins } from "../scripts/wasm-modules.mjs";
import { PRODUCTION, isKey, releaseKeysProblem } from "./src/release/key.ts";
import { VERSION_RE } from "./src/release/upgrade.ts";

export const RELEASE_TARGETS = ["linux-x64", "linux-arm64", "darwin-arm64", "darwin-x64"];
const here = new URL(".", import.meta.url).pathname;

/** The keys a build embeds: the given ones (a test's, a developer's), else the production keys, checked. */
export function buildKeys(given?: { active: string; recovery: string }, production = PRODUCTION): { active: string; recovery: string } {
  if (given) {
    if (!isKey(given.active) || (given.recovery !== "" && !isKey(given.recovery))) throw new Error("--keys: ACTIVE,RECOVERY, Ed25519 public keys in base64");
    return given;
  }
  const why = releaseKeysProblem(production);
  if (why) throw new Error(`a release build can't be made: ${why}`);
  return { active: production.active, recovery: production.recovery };
}

/** The core that saves a host's folder (src/drive/core-module.ts) goes into the executable: its bytes are the pinned ones,
 *  fetched first where they aren't here yet. `own`: a build with keys of its own, a test's or a developer's, which no
 *  released host trusts, may carry the core built here instead, while the pin is another source's (a change of the core,
 *  until master's pin commit), or where its builder's sidecar names it. A release never does. */
export function checkCore(root = join(here, ".."), own = false): void {
  const name = "sagebrush-cloud-core.wasm", file = join(root, "wasm", name);
  const pin = (JSON.parse(readFileSync(join(root, "wasm", "pins.json"), "utf8")) as { modules: Record<string, { sha256: string }> }).modules[name].sha256;
  const good = () => existsSync(file) && createHash("sha256").update(readFileSync(file)).digest("hex") === pin;
  if (good() || (own && builtHere(name, root))) return;
  const r = Bun.spawnSync(["node", join(root, "scripts", "wasm-fetch.mjs")], { cwd: root, stdout: "pipe", stderr: "pipe" });
  if (!good()) throw new Error(`wasm/${name} isn't the one wasm/pins.json names, and it couldn't be fetched:\n${r.stdout}${r.stderr}`);
}

function builtHere(name: string, root: string): boolean {
  const { state } = moduleState(name, readPins(root, { source: null }).pins[name], root);
  return state === "local" || (state === "unidentified" && pinsState(root) === "pending");
}

/** The commit it's built from, as `sagebrush-host licenses` says it. None where `root` is no checkout, or has changes: a
 *  release isn't made then. */
export function sourceCommit(root = join(here, "..")): string | null {
  const git = (...a: string[]) => { const r = Bun.spawnSync(["git", "-C", root, ...a], { stdout: "pipe", stderr: "ignore" }); return r.exitCode === 0 ? r.stdout.toString().trim() : null; };
  const c = git("rev-parse", "HEAD");
  return c && /^[0-9a-f]{40}$/.test(c) && git("status", "--porcelain", "--untracked-files=no") === "" ? c : null;
}

/** The licences' text is that of the Bun it's built with: another version's says other sources. */
export function checkNotices(bun = process.versions.bun, root = join(here, "..")): void {
  const of = /^Notice: \S+ is made with Bun (\S+) /.exec(readFileSync(join(root, "packages", "sagebrush", "BUN-NOTICES.txt"), "utf8"))?.[1];
  if (of !== bun) throw new Error(`packages/sagebrush/BUN-NOTICES.txt is for Bun ${of}, and this is Bun ${bun}: make it again (bun scripts/bun-notices.mjs ${bun})`);
}

export function buildHost(o: { version?: string; out: string; targets: string[]; keys?: { active: string; recovery: string }; /** the program (a test's own) */ entry?: string }): string[] {
  if (o.version !== undefined && !VERSION_RE.test(o.version)) throw new Error(`not a version: ${o.version}`);
  const keys = buildKeys(o.keys);
  if (!o.entry) checkCore(undefined, !!o.keys);
  // (one of a developer's own, with keys of its own or no version, may be of a changed folder and another Bun)
  const source = sourceCommit(), release = !!o.version && !o.keys;
  if (release) checkNotices();
  if (release && !source) throw new Error("a release is built from a commit: this folder is none, or has changes");
  mkdirSync(o.out, { recursive: true });
  const made: string[] = [];
  for (const t of o.targets) {
    if (!/^(linux|darwin|windows)-(x64|arm64)$/.test(t)) throw new Error(`not a target: ${t}`);
    const exe = join(o.out, `sagebrush-host-${t}${t.startsWith("windows") ? ".exe" : ""}`);
    // (it reads no settings from the folder it starts in)
    const args = ["build", "--compile", "--no-compile-autoload-bunfig", "--no-compile-autoload-dotenv", `--target=bun-${t}`, "--minify-syntax", "--minify-whitespace",
      ...(o.version ? ["--define", `SB_BUILD_VERSION=${JSON.stringify(o.version)}`] : []),
      ...(source ? ["--define", `SB_BUILD_SOURCE=${JSON.stringify(source)}`] : []),
      "--define", `SB_ACTIVE_KEY=${JSON.stringify(keys.active)}`, "--define", `SB_RECOVERY_KEY=${JSON.stringify(keys.recovery)}`,
      o.entry ?? join(here, "src", "cli.ts"), "--outfile", exe];
    const r = Bun.spawnSync([process.execPath, ...args], { stdout: "pipe", stderr: "pipe" });
    if (r.exitCode !== 0) throw new Error(`bun build for ${t} failed (exit ${r.exitCode}):\n${r.stdout}${r.stderr}`);
    made.push(exe);
  }
  return made;
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  const arg = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
  if (argv.some((a) => /^--channel(=|$)/.test(a))) throw new Error("--channel: a build is for every channel; the manifest names one (release/manifest.ts, release/promote.mjs)");
  const native = `${process.platform === "win32" ? "windows" : process.platform}-${process.arch}`;
  const targets = (arg("--targets") ?? RELEASE_TARGETS.join(",")).split(",").map((t) => (t === "native" ? native : t));
  const k = arg("--keys")?.split(",");
  for (const f of buildHost({ version: arg("--version"), out: resolve(arg("--out") ?? "dist/host"), targets, keys: k ? { active: k[0] ?? "", recovery: k[1] ?? "" } : undefined })) console.log(f);
}
