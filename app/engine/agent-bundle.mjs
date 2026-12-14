// The agent the desktop app hosts on macOS and Linux (design/app-agent-host.md §4 step 2): the exact reviewed
// sagebrush-agent release tarball, pinned below by version and SHA-256, with its shrinkwrapped dependencies, put into
// app/src-tauri/agent/ by app/engine/bundle.mjs, with agent/MANIFEST.json listing every file. The app compiles the
// manifest's SHA-256 in (build.rs) and checks the tree against it before each start (src/agent_host.rs
// verify_bundle).
//
// Without the Claude Code CLI for now: the shrinkwrap's optional packages, which are exactly the SDK's per-platform
// Claude Code binaries, are left out (--omit=optional), and the manifest has no claude_code block. The agent never
// uses a `claude` on PATH, so it can't chat until one is bundled; the browser sidecars (lib/fleet/browser/) don't
// need it.
//
// Every file is a regular file, mode 0644 (Node runs the scripts; nothing is executed directly), every folder 0755;
// a link or anything else fails the build. The manifest's bytes depend only on the files: paths sorted, no times.
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync, cpSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

// a reviewed release: its SHA-256 is the one web/agents/release-sha256.json has for it
export const AGENT = {
  version: "0.8.18",
  sha256: "4a4b055092df1c3cafb1907473872595dc7d1c324923b0494a19c9afeace3237",
};
// (from sagebrush-releases, a bucket with no expiry, where scripts/agent-releases.mjs keeps every reviewed release: the
//  agents host's copies sit in the preview bucket, whose 14-day lifecycle expired the pinned 0.8.16 on Dec 7 2026)
export const agentUrl = (version) => `https://get.sagebrush.space/agent/sagebrush-agent-${version}.tgz`;
// (the release's tarball as committed for the engine's remote-agent tests: used before any download, so the app's build
//  doesn't depend on the agents host still serving it; checked against AGENT.sha256 like a download)
export const agentFixture = (version) => fileURLToPath(new URL(`../../engine/py/fixtures/sagebrush-agent-${version}.tgz`, import.meta.url));

// the shrinkwrap's optional packages: the Claude Code binaries, and nothing else, all left out
export const CLAUDE_PLATFORMS = ["darwin-arm64", "darwin-x64", "linux-arm64", "linux-arm64-musl", "linux-x64", "linux-x64-musl", "win32-arm64", "win32-x64"];
const CLAUDE_PREFIX = "node_modules/@anthropic-ai/claude-agent-sdk-";

const sha256 = (b) => createHash("sha256").update(b).digest("hex");

/** The shrinkwrap's optional packages must be exactly the Claude Code binaries (else the build stops). */
export function checkOptional(shrinkwrap) {
  const optional = Object.entries(shrinkwrap?.packages ?? {}).filter(([, v]) => v?.optional).map(([k]) => k).sort();
  const want = CLAUDE_PLATFORMS.map((p) => CLAUDE_PREFIX + p).sort();
  if (JSON.stringify(optional) !== JSON.stringify(want)) {
    throw new Error(`the agent's optional packages aren't exactly the Claude Code binaries: ${JSON.stringify(optional)}`);
  }
  return optional;
}

/** Every file under `root`, as [relative '/' path, absolute path], sorted by path; a link or a special file throws. */
export function listFiles(root) {
  const out = [];
  const walk = (dir, rel) => {
    for (const name of readdirSync(dir).sort()) {
      const full = join(dir, name), r = rel ? `${rel}/${name}` : name;
      const st = lstatSync(full);
      if (st.isSymbolicLink()) throw new Error(`a link in the agent's files: ${r}`);
      if (st.isDirectory()) walk(full, r);
      else if (st.isFile()) out.push([r, full]);
      else throw new Error(`not a file or a folder in the agent's files: ${r}`);
    }
  };
  walk(root, "");
  return out.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Folders 0755, files 0644 (after listFiles has refused links and special files). */
export function normalizeModes(root) {
  chmodSync(root, 0o755);
  for (const name of readdirSync(root)) {
    const full = join(root, name);
    const st = lstatSync(full);
    if (st.isDirectory()) normalizeModes(full);
    else if (st.isFile()) chmodSync(full, 0o644);
  }
}

/** MANIFEST.json's bytes for the tree at `root` (no MANIFEST.json in it yet): v 1, the agent release, Node, files. */
export function manifestBytes({ agent, node, root }) {
  const files = listFiles(root).map(([path, full]) => {
    if (path === "MANIFEST.json") throw new Error("the agent's tree already has a MANIFEST.json");
    const b = readFileSync(full);
    return { path, sha256: sha256(b), size: b.length, mode: "0644" };
  });
  if (files.some((f) => f.path.startsWith("package/" + CLAUDE_PREFIX) || f.path.includes("/@anthropic-ai/claude-agent-sdk-"))) {
    throw new Error("a Claude Code binary package is in the agent's files");
  }
  const m = { v: 1, agent: { version: agent.version, release_sha256: agent.sha256 }, node: { version: node.version, sha256: node.sha256, size: node.size }, files };
  return Buffer.from(JSON.stringify(m) + "\n");
}

/**
 * Fill `dest` with checked bytes: `fill(part)` writes a `.part` file beside `dest` (a copy or a download), and only
 * bytes with SHA-256 `want` are moved to `dest`. The `.part`'s name is this call's own (process id and random bytes),
 * so two builds sharing a cache never write, check or remove each other's transfer, and the move is one rename, so
 * `dest` is never seen half-written. On any failure (a failed or interrupted download, curl exiting non-zero after
 * writing some bytes, or a mismatch) the `.part` is removed and the original error is rethrown; removing it is best
 * effort and its own error never replaces that one. Returns `dest`. (app/engine/bundle.mjs fetches its pinned
 * downloads with this too.)
 */
export function fetchChecked(dest, want, what, fill) {
  const part = `${dest}.${process.pid}-${randomBytes(6).toString("hex")}.part`;
  try {
    fill(part);
    const got = sha256(readFileSync(part));
    if (got !== want) throw new Error(`${what}: SHA-256 ${got}, not the pinned ${want}`);
    renameSync(part, dest);
  } catch (e) {
    try {
      rmSync(part, { force: true });
    } catch {
      // (left as it is: the error that stopped the build is the one to report)
    }
    throw e;
  }
  return dest;
}

/**
 * The pinned tarball in `cache` (returned: its path): kept if its SHA-256 is AGENT.sha256, else taken from the committed
 * fixture, else downloaded, through fetchChecked (a `.part` of this call's own, checked, then renamed into place). Nothing
 * removes a cached tarball first: the rename replaces one with other bytes, and a checked tarball another build sharing
 * the cache has just put there is never deleted (#5819).
 */
export function fetchAgent(cache) {
  const archive = join(cache, `sagebrush-agent-${AGENT.version}.tgz`);
  if (!existsSync(archive) || sha256(readFileSync(archive)) !== AGENT.sha256) {
    fetchChecked(archive, AGENT.sha256, `sagebrush-agent ${AGENT.version}`, (part) => {
      const fixture = agentFixture(AGENT.version);
      if (existsSync(fixture)) cpSync(fixture, part);
      // (https only, also on a redirect: the SHA-256 check is what makes the bytes safe, this keeps the transfer private)
      else execFileSync("curl", ["-fsSL", "--proto", "=https", "--proto-redir", "=https", "--retry", "3", "-o", part, agentUrl(AGENT.version)], { stdio: "inherit" });
    });
  }
  return archive;
}

/**
 * Put the agent into `<tauri>/agent/`: the tarball (from `cache`, else the committed fixture, else downloaded, each checked against AGENT.sha256 before
 * it is unpacked: fetchAgent), its dependencies installed with the pinned Node's own npm (`nodeBin`, `npmCli`) from the
 * shrinkwrap, no optional packages, no scripts, no bin links; then the modes, then MANIFEST.json. Returns the
 * manifest's SHA-256.
 */
export function bundleAgent({ tauri, cache, nodeBin, npmCli, node }) {
  // (absolute: npm runs in the package's folder)
  [tauri, cache, nodeBin, npmCli] = [tauri, cache, nodeBin, npmCli].map((p) => resolve(p));
  mkdirSync(cache, { recursive: true });
  const archive = fetchAgent(cache);
  const agent = join(tauri, "agent");
  rmSync(agent, { recursive: true, force: true });
  mkdirSync(agent, { recursive: true });
  // (tar refuses absolute names and '..' by default; listFiles below refuses any link it leaves)
  execFileSync("tar", ["-xzf", archive, "-C", agent, "--no-same-owner", "--no-same-permissions", "package"]);
  const pkg = join(agent, "package");
  const pj = JSON.parse(readFileSync(join(pkg, "package.json"), "utf8"));
  if (pj.name !== "sagebrush-agent" || pj.version !== AGENT.version) throw new Error(`the tarball is ${pj.name} ${pj.version}, not sagebrush-agent ${AGENT.version}`);
  checkOptional(JSON.parse(readFileSync(join(pkg, "npm-shrinkwrap.json"), "utf8")));
  execFileSync(nodeBin, [npmCli, "ci", "--omit=optional", "--omit=dev", "--ignore-scripts", "--no-bin-links", "--no-audit", "--no-fund", "--cache", join(cache, "npm")], { cwd: pkg, stdio: "inherit", env: { ...process.env, npm_config_update_notifier: "false" } });
  for (const p of CLAUDE_PLATFORMS) if (existsSync(join(pkg, CLAUDE_PREFIX + p))) throw new Error(`npm installed the Claude Code binary for ${p}`);
  listFiles(agent); // (refuses links and special files before any mode is set)
  normalizeModes(agent);
  const bytes = manifestBytes({ agent: AGENT, node, root: agent });
  const tmp = join(agent, "MANIFEST.json.part");
  writeFileSync(tmp, bytes, { mode: 0o644 });
  renameSync(tmp, join(agent, "MANIFEST.json"));
  return { sha256: sha256(bytes), files: JSON.parse(bytes).files.length };
}
