// The sagebrush-host executables: one self-contained program per platform (bun build --compile: the Bun runtime and
// the host's code in one file, nothing else to install).
//   bun host/build.ts [--version 0.1.N] [--out DIR] [--targets linux-x64,...|native] [--keys ACTIVE,RECOVERY]
//   bun host/build.ts --own-bun [--out DIR] [--keys ACTIVE,RECOVERY]
//   bun host/build.ts --packages     write host/js-dependencies.json, the npm packages in it (then: node scripts/third-party-notices.mjs)
// Each is written as DIR/sagebrush-host-<platform>; --version stamps release/version.ts (without it: 0.1.0-dev, older than
// every release). The default targets are the four a release publishes; a test builds only this computer's. No channel is
// built in: a release tried in dev goes to stable as it is, the same files (release/promote.mjs).
// The keys the host trusts (release/key.ts): without --keys, the production keys, and the build refuses while they're
// unset, or if one is the prototype's key (a released host must never trust it). --keys (a test's or a developer's
// own keys) is never used by the release workflow.
// --own-bun: with the Bun that runs this, a changed one too, for this computer only; its `licenses` says so. It's how a
// person makes the program with their own Bun, WebKit or TinyCC (packages/sagebrush/BUN-NOTICES.txt). Never a release.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { moduleState, pinsState, readPins } from "../scripts/wasm-modules.mjs";
import { PRODUCTION, isKey, releaseKeysProblem } from "./src/release/key.ts";
import { VERSION_RE } from "./src/release/upgrade.ts";
import { OWN_BUN } from "./release/own-bun.ts";

export const RELEASE_TARGETS = ["linux-x64", "linux-arm64", "darwin-arm64", "darwin-x64"];
const NATIVE = `${process.platform === "win32" ? "windows" : process.platform}-${process.arch}`;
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

/** An npm package in the program: where it is under node_modules, and what else's code it carries a copy of. */
export interface Carried { name: string; version: string; license: string | null; path: string; vendored?: string[] }

/** The npm packages whose files Bun bundled, by the build's own list (its --metafile, whose paths are from the folder it ran in),
 *  each at its installed version. */
export function carried(meta: { inputs: Record<string, unknown> }, cwd: string): Carried[] {
  const got = new Map<string, Carried>();
  for (const f of Object.keys(meta.inputs).map((p) => p.replaceAll("\\", "/"))) {
    const at = f.lastIndexOf("node_modules/");
    if (at < 0) continue;
    const name = /^(@[^/]+\/)?[^/]+/.exec(f.slice(at + 13))![0], dir = f.slice(0, at + 13) + name;
    let p = got.get(dir);
    if (!p) {
      const j = JSON.parse(readFileSync(resolve(cwd, dir, "package.json"), "utf8"));
      got.set(dir, p = { name: j.name, version: j.version, license: j.license ?? null, path: dir.slice(dir.indexOf("node_modules/")) });
    }
    const copy = /\/_?vendor\/([^/]+)\//.exec(f.slice(dir.length))?.[1];
    if (copy && !p.vendored?.includes(copy)) p.vendored = [...(p.vendored ?? []), copy].sort();
  }
  return [...got.values()].sort((a, b) => (a.name + "@" + a.version < b.name + "@" + b.version ? -1 : 1));
}

const LIST = "host/js-dependencies.json", TEXTS = "host/THIRD-PARTY-NOTICES.txt";
const listText = (p: Carried[]) => JSON.stringify({ note: "written by bun host/build.ts --packages: the npm packages in sagebrush-host", packages: p }, null, 1) + "\n";

/** What `sagebrush-host licenses` says is what's in the program just built: the same packages at the same versions (one
 *  that only one platform's program has is an error too, until somebody looks at it), and the texts made from that list. */
export function checkCarried(meta: { inputs: Record<string, unknown> }, what: string, root = join(here, ".."), cwd = root): void {
  const file = readFileSync(join(root, LIST), "utf8"), key = (p: Carried) => [`${p.name} ${p.version}`, ...(p.vendored ?? [])].join(" with ");
  const said = new Set((JSON.parse(file).packages as Carried[]).map(key)), is = new Set(carried(meta, cwd).map(key));
  const wrong = [...[...is].filter((k) => !said.has(k)).map((k) => `${k} is in it, and not in the list`), ...[...said].filter((k) => !is.has(k)).map((k) => `${k} is in the list, and not in it`)];
  const again = "bun host/build.ts --packages && node scripts/third-party-notices.mjs";
  if (!is.size || wrong.length) throw new Error(`${LIST} isn't what ${what} contains: make it again (${again})\n${wrong.join("\n")}`);
  if (!readFileSync(join(root, TEXTS), "utf8").includes(`(from ${LIST} ${createHash("sha256").update(file).digest("hex").slice(0, 16)})`)) throw new Error(`${TEXTS} isn't made from ${LIST}: make it again (${again})`);
}

export function buildHost(o: { version?: string; out: string; targets: string[]; keys?: { active: string; recovery: string }; /** the program (a test's own) */ entry?: string; /** with the Bun that runs this, whatever it is */ ownBun?: boolean; /** check its licences as a release's are */ licences?: boolean }): string[] {
  if (o.ownBun && (o.version !== undefined || o.targets.length !== 1 || o.targets[0] !== NATIVE)) throw new Error("--own-bun is for this computer only, and never a release: without --version and --targets");
  if (o.version !== undefined && !VERSION_RE.test(o.version)) throw new Error(`not a version: ${o.version}`);
  const keys = buildKeys(o.keys);
  if (!o.entry) checkCore(undefined, !!o.keys);
  // (one of a developer's own, with keys of its own or no version, may be of a changed folder and another Bun)
  const source = sourceCommit(), release = !!o.version && !o.keys;
  if (release) checkNotices();
  if (release && !source) throw new Error("a release is built from a commit: this folder is none, or has changes");
  // (the core's crates are listed from cloud-core/Cargo.lock: so the pinned core must be the one built from this source)
  if (release && pinsState(join(here, "..")) === "pending") throw new Error("wasm/pins.json is of another source than this commit's: build the release from the commit that has the pins (its core's licences are listed from cloud-core/Cargo.lock)");
  mkdirSync(o.out, { recursive: true });
  const made: string[] = [];
  for (const t of o.targets) {
    if (!/^(linux|darwin|windows)-(x64|arm64)$/.test(t)) throw new Error(`not a target: ${t}`);
    const exe = join(o.out, `sagebrush-host-${t}${t.startsWith("windows") ? ".exe" : ""}`);
    // (it reads no settings from the folder it starts in)
    const args = ["build", "--compile", "--no-compile-autoload-bunfig", "--no-compile-autoload-dotenv",
      // (a target named makes Bun fetch another runtime where its own isn't just that one)
      ...(o.ownBun ? ["--define", `SB_OWN_BUN=${JSON.stringify(OWN_BUN)}`] : [`--target=bun-${t}`]), "--minify-syntax", "--minify-whitespace",
      ...(o.version ? ["--define", `SB_BUILD_VERSION=${JSON.stringify(o.version)}`] : []),
      ...(source ? ["--define", `SB_BUILD_SOURCE=${JSON.stringify(source)}`] : []),
      "--define", `SB_ACTIVE_KEY=${JSON.stringify(keys.active)}`, "--define", `SB_RECOVERY_KEY=${JSON.stringify(keys.recovery)}`,
      o.entry ?? join(here, "src", "cli.ts"), "--outfile", exe];
    const dir = mkdtempSync(join(tmpdir(), "sbhost-meta-")), list = join(dir, "meta.json");
    try {
      const r = Bun.spawnSync([process.execPath, ...args, `--metafile=${list}`], { stdout: "pipe", stderr: "pipe" });
      if (r.exitCode !== 0) throw new Error(`bun build for ${t} failed (exit ${r.exitCode}):\n${r.stdout}${r.stderr}`);
      if (release || o.licences) checkCarried(JSON.parse(readFileSync(list, "utf8")), `sagebrush-host for ${t}`, undefined, process.cwd());
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    made.push(exe);
  }
  return made;
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  if (argv.includes("--packages")) {
    checkCore(undefined, true);
    if (!existsSync(join(here, "THIRD-PARTY-NOTICES.txt"))) writeFileSync(join(here, "THIRD-PARTY-NOTICES.txt"), ""); // the program imports it
    const r = await Bun.build(<any>{ entrypoints: [join(here, "src", "cli.ts")], target: "bun", metafile: true });
    if (!r.success) throw new Error(r.logs.join("\n"));
    writeFileSync(join(here, "js-dependencies.json"), listText(carried((r as any).metafile, process.cwd())));
    console.log(`wrote ${LIST}: now run node scripts/third-party-notices.mjs`);
    process.exit(0);
  }
  const arg = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
  if (argv.some((a) => /^--channel(=|$)/.test(a))) throw new Error("--channel: a build is for every channel; the manifest names one (release/manifest.ts, release/promote.mjs)");
  const ownBun = argv.includes("--own-bun");
  const targets = (arg("--targets") ?? (ownBun ? "native" : RELEASE_TARGETS.join(","))).split(",").map((t) => (t === "native" ? NATIVE : t));
  const k = arg("--keys")?.split(",");
  for (const f of buildHost({ version: arg("--version"), out: resolve(arg("--out") ?? "dist/host"), targets, keys: k ? { active: k[0] ?? "", recovery: k[1] ?? "" } : undefined, ownBun })) console.log(f);
}
