// ci: checks.3 order=41
// The agent bundle the desktop app ships (app/engine/agent-bundle.mjs): the shrinkwrap's optional packages must be
// exactly the Claude Code binaries, the tree may hold only regular files and folders, every file is 0644, the
// manifest's bytes depend only on the files, and the pinned release is a reviewed one. (The real bundle, built by
// app/engine/bundle.mjs, is checked by the app's own verify_bundle in its Rust tests.)
//
//   node web/test-app-agent-bundle.mjs
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { AGENT, CLAUDE_PLATFORMS, agentFixture, agentUrl, checkOptional, fetchAgent, fetchChecked, listFiles, manifestBytes, normalizeModes } from "../app/engine/agent-bundle.mjs";

let fails = 0, n = 0;
const ok = (cond, what) => { n++; if (!cond) { fails++; console.log(`FAIL: ${what}`); } };
const throws = (f, re, what) => { try { f(); ok(false, `${what} (no error)`); } catch (e) { ok(re.test(String(e?.message)), `${what}: ${e?.message}`); } };
const here = fileURLToPath(new URL(".", import.meta.url));
// (an apostrophe in its name: nothing may quote a path into a shell script)
const temp = mkdtempSync(join(tmpdir(), "agent-bundle-'"));
const NODE = { version: "24.21.0", sha256: "a".repeat(64), size: 11 };
const sha = (s) => createHash("sha256").update(s).digest("hex");

// (a shrinkwrap with exactly the eight Claude Code packages optional)
const claude = Object.fromEntries(CLAUDE_PLATFORMS.map((p) => [`node_modules/@anthropic-ai/claude-agent-sdk-${p}`, { version: "0.3.330", optional: true }]));
const wrap = (extra = {}) => ({ packages: { "": { name: "sagebrush-agent" }, "node_modules/ws": { version: "8.22.0" }, ...claude, ...extra } });
ok(checkOptional(wrap()).length === 8, "the eight Claude Code binaries are the optional packages");
throws(() => checkOptional(wrap({ "node_modules/fsevents": { optional: true } })), /aren't exactly/, "another optional package stops the build");
const seven = wrap();
delete seven.packages["node_modules/@anthropic-ai/claude-agent-sdk-linux-x64"];
throws(() => checkOptional(seven), /aren't exactly/, "a missing one stops it too (the list changed: look again)");
const notOptional = wrap();
notOptional.packages["node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64"] = { version: "0.3.330" };
throws(() => checkOptional(notOptional), /aren't exactly/, "a Claude Code binary that isn't optional would be installed: stop");

// (a tree: two built in different orders give the same manifest bytes; modes come out 0644 and 0755)
function tree(name, order) {
  const root = join(temp, name);
  const files = [["package/package.json", "{}"], ["package/lib/a.mjs", "export {}\n"], ["package/node_modules/ws/index.js", "x"], ["package/bin/sagebrush-agent.mjs", "#!/usr/bin/env node\n"]];
  for (const [p, body] of order ? files.reverse() : files) {
    mkdirSync(join(root, p, ".."), { recursive: true });
    writeFileSync(join(root, p), body);
  }
  chmodSync(join(root, "package/bin/sagebrush-agent.mjs"), 0o755);
  chmodSync(join(root, "package/lib/a.mjs"), 0o666);
  return root;
}
const a = tree("a", false), b = tree("b", true);
normalizeModes(a);
normalizeModes(b);
ok((statSync(join(a, "package/bin/sagebrush-agent.mjs")).mode & 0o777) === 0o644, "an executable file is made 0644 (Node runs it)");
ok((statSync(join(a, "package/lib/a.mjs")).mode & 0o777) === 0o644, "a file writable by others is made 0644");
ok((statSync(join(a, "package/lib")).mode & 0o777) === 0o755, "a folder is 0755");
const ma = manifestBytes({ agent: AGENT, node: NODE, root: a }), mb = manifestBytes({ agent: AGENT, node: NODE, root: b });
ok(ma.equals(mb), "the manifest's bytes depend only on the files");
const m = JSON.parse(ma);
ok(JSON.stringify(Object.keys(m)) === JSON.stringify(["v", "agent", "node", "files"]), `the manifest's keys: no claude_code block (${Object.keys(m)})`);
ok(m.v === 1 && m.agent.version === AGENT.version && m.agent.release_sha256 === AGENT.sha256, "v 1 and the pinned release");
ok(JSON.stringify(m.node) === JSON.stringify(NODE), "the Node as given: version, sha256, size (no path)");
ok(JSON.stringify(m.files.map((f) => f.path)) === JSON.stringify(["package/bin/sagebrush-agent.mjs", "package/lib/a.mjs", "package/node_modules/ws/index.js", "package/package.json"]), "every file, sorted");
ok(m.files.every((f) => f.mode === "0644" && /^[0-9a-f]{64}$/.test(f.sha256) && Number.isInteger(f.size)), "each file: its sha256, size, 0644");
ok(m.files[1].sha256 === createHash("sha256").update("export {}\n").digest("hex") && m.files[1].size === 10, "a.mjs: its exact sha256 and size");

// (what the build refuses)
const withLink = tree("link", false);
symlinkSync("/etc/hostname", join(withLink, "package/lib/evil.mjs"));
throws(() => listFiles(withLink), /a link/, "a link in the tree");
const withDirLink = tree("dirlink", false);
symlinkSync("/tmp", join(withDirLink, "package/node_modules/tmp"));
throws(() => listFiles(withDirLink), /a link/, "a link to a folder");
const withFifo = tree("fifo", false);
execFileSync("mkfifo", [join(withFifo, "package/lib/pipe")]);
throws(() => listFiles(withFifo), /not a file or a folder/, "a special file");
const withClaude = tree("claude", false);
mkdirSync(join(temp, "claude", "package/node_modules/@anthropic-ai/claude-agent-sdk-linux-x64"), { recursive: true }); // (withClaude is temp/claude)
writeFileSync(join(withClaude, "package/node_modules/@anthropic-ai/claude-agent-sdk-linux-x64/claude"), "bin");
throws(() => manifestBytes({ agent: AGENT, node: NODE, root: withClaude }), /Claude Code binary package/, "a Claude Code binary in the tree");
const withManifest = tree("manifest", false);
writeFileSync(join(withManifest, "MANIFEST.json"), "{}");
throws(() => manifestBytes({ agent: AGENT, node: NODE, root: withManifest }), /already has a MANIFEST/, "a tree that already has a manifest");

// (the pinned release is a reviewed one: the sha256 web/agents/release-sha256.json has for that version, the list the
//  agents site's own test checks the pages against)
const reviewed = JSON.parse(readFileSync(join(here, "agents", "release-sha256.json"), "utf8"))[AGENT.version];
ok(reviewed === AGENT.sha256, `the pinned agent ${AGENT.version} is a reviewed release (${reviewed})`);
// (and its tarball is committed, with those bytes: the app's build takes it from there, never needing the agents host,
//  whose copies expired on Dec 7 2026)
const fixture = agentFixture(AGENT.version);
ok(existsSync(fixture) && createHash("sha256").update(readFileSync(fixture)).digest("hex") === AGENT.sha256, `the pinned agent's tarball is committed with its reviewed bytes (${fixture})`);
// (the sources' text is read with LF line endings: a checkout with core.autocrlf=true has them with CRLF, #5670)
const lf = (path) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const bundler = lf(join(here, "..", "app", "engine", "agent-bundle.mjs"));
// (a download, when the committed tarball is missing, comes from sagebrush-releases, kept with no expiry by
//  scripts/agent-releases.mjs, at the key that script publishes)
ok(agentUrl("0.8.18") === "https://get.sagebrush.space/agent/sagebrush-agent-0.8.18.tgz", `the download is from sagebrush-releases: ${agentUrl("0.8.18")}`);
const publisher = lf(join(here, "..", "scripts", "agent-releases.mjs"));
ok(publisher.includes('export const key = (v) => `agent/${file(v)}`;') && publisher.includes('export const file = (v) => `sagebrush-agent-${v}.tgz`;'), "…the key scripts/agent-releases.mjs publishes");
const fixtureFirst = (src) => /const fixture = agentFixture\(AGENT\.version\);\n *if \(existsSync\(fixture\)\) cpSync\(fixture, part\);\n *\/\/ [^\n]*\n *else execFileSync\("curl"/.test(src);
ok(fixtureFirst(bundler), "the bundler takes the committed tarball before any download");
const crlf = join(temp, "agent-bundle-crlf.mjs");
writeFileSync(crlf, bundler.replace(/\n/g, "\r\n"));
ok(fixtureFirst(lf(crlf)), "…and its check holds for a CRLF checkout of the bundler too");
ok(bundler.includes('execFileSync("curl", ["-fsSL", "--proto", "=https", "--proto-redir", "=https", "--retry", "3", "-o", part, agentUrl(AGENT.version)]'), "the download stays on https, redirects too");

// (a failed download leaves nothing in the cache, #5818: the .part is removed whether the fill throws, writes the
//  wrong bytes or the copy succeeds; only checked bytes reach the destination)
const fc = join(temp, "fetch");
mkdirSync(fc);
const dest = join(fc, "x.tgz");
throws(() => fetchChecked(dest, sha("good"), "x", (part) => { writeFileSync(part, "partial"); throw new Error("curl exited 18"); }), /curl exited 18/, "an interrupted fill: its own error");
ok(readdirSync(fc).length === 0, `…and no .part or destination is left (${readdirSync(fc)})`);
throws(() => fetchChecked(dest, sha("good"), "x", (part) => writeFileSync(part, "bad")), /x: SHA-256 [0-9a-f]{64}, not the pinned/, "wrong bytes");
ok(readdirSync(fc).length === 0, `…and nothing is left (${readdirSync(fc)})`);
throws(() => fetchChecked(dest, sha("good"), "x", () => {}), /ENOENT/, "a fill that writes nothing");
ok(fetchChecked(dest, sha("good"), "x", (part) => writeFileSync(part, "good")) === dest && readFileSync(dest, "utf8") === "good", "checked bytes reach the destination");
ok(JSON.stringify(readdirSync(fc)) === '["x.tgz"]', `…and the .part is gone (${readdirSync(fc)})`);
// (two builds sharing a cache, PR #10218 review: each call has its own .part, so one build's failed transfer never
//  removes or overwrites another's; here B completes while A's partial transfer is open, and the reverse)
rmSync(dest);
let partA = null, partB = null;
throws(() => fetchChecked(dest, sha("good"), "x", (part) => {
  partA = part;
  writeFileSync(part, "partial");
  fetchChecked(dest, sha("good"), "x", (p) => { partB = p; writeFileSync(p, "good"); });
  throw new Error("curl exited 18");
}), /curl exited 18/, "A fails after B completed");
ok(partA !== partB && partA.endsWith(".part") && partB.endsWith(".part"), `…each with its own .part (${partA} ${partB})`);
ok(JSON.stringify(readdirSync(fc)) === '["x.tgz"]' && readFileSync(dest, "utf8") === "good", `…and B's checked tarball stays (${readdirSync(fc)})`);
rmSync(dest);
ok(fetchChecked(dest, sha("good"), "x", (part) => {
  writeFileSync(part, "good");
  throws(() => fetchChecked(dest, sha("good"), "x", (p) => { writeFileSync(p, "partial"); throw new Error("curl exited 18"); }), /curl exited 18/, "A fails while B's transfer is complete but unchecked");
}) === dest && readFileSync(dest, "utf8") === "good", "…and B still checks and keeps its own bytes");
ok(JSON.stringify(readdirSync(fc)) === '["x.tgz"]', `…with no .part left (${readdirSync(fc)})`);
// (a cleanup that fails never replaces the error that stopped the build: a folder where the .part would go, and,
//  not as root, a cache folder made read-only after the partial write)
let dirPart = null;
throws(() => fetchChecked(dest, sha("good"), "x", (part) => { dirPart = part; mkdirSync(part); throw new Error("copy failed"); }), /^copy failed$/, "a folder at the .part: the fill's own error, not the cleanup's EISDIR");
rmSync(dirPart, { recursive: true });
if (process.getuid?.() !== 0) {
  throws(() => fetchChecked(dest, sha("good"), "x", (part) => { writeFileSync(part, "partial"); chmodSync(fc, 0o555); throw new Error("curl exited 18"); }), /^curl exited 18$/, "a read-only cache: curl's error, not the cleanup's EACCES");
  chmodSync(fc, 0o755);
}
// (end to end: bundleAgent with no committed tarball (a copy of the bundler where the fixture's path doesn't resolve)
//  and a fake curl on PATH that writes some bytes to its -o file: exiting 18 (a partial transfer), or 0 with bytes
//  that aren't the release's; the build fails and the cache keeps no .part)
const copy = join(temp, "copy", "app", "engine");
mkdirSync(copy, { recursive: true });
copyFileSync(join(here, "..", "app", "engine", "agent-bundle.mjs"), join(copy, "agent-bundle.mjs"));
const { bundleAgent, agentFixture: copyFixture } = await import(join(copy, "agent-bundle.mjs"));
ok(!existsSync(copyFixture(AGENT.version)), "the copy has no committed tarball, so it downloads");
const bin = join(temp, "bin");
mkdirSync(bin);
const savedPath = process.env.PATH;
for (const [code, what] of [[18, "curl exiting 18 after writing part of the file"], [0, "curl writing bytes that aren't the release's"]]) {
  writeFileSync(join(bin, "curl"), `#!/bin/sh\nwhile [ $# -gt 1 ]; do [ "$1" = -o ] && printf partial > "$2"; shift; done\nexit ${code}\n`, { mode: 0o755 });
  const cache = join(temp, `cache-${code}`);
  process.env.PATH = `${bin}:${savedPath}`;
  try {
    throws(() => bundleAgent({ tauri: join(temp, "tauri"), cache, nodeBin: "node", npmCli: "npm", node: NODE }), code ? /Command failed: curl/ : /SHA-256 [0-9a-f]{64}, not the pinned/, `${what}: the build fails`);
  } finally {
    process.env.PATH = savedPath;
  }
  ok(readdirSync(cache).length === 0, `${what}: no .part or tarball is left in the cache (${readdirSync(cache)})`);
}
// (#5819: builds sharing one cache, each downloading or copying into a partial file in a folder of its own. The builds
//  run as child processes that all say they are PID 1, as builds in separate PID namespaces can: a partial file named by
//  the PID was still shared then. A stub curl, given its paths in the environment (no quoting: temp's name has an
//  apostrophe), writes the tarball and, when told to, keeps the file open and waits, then appends STUB_TAIL to it.)
{
  const cache = join(temp, "race-cache"), lone = join(temp, "race-copy", "app", "engine"), bin = join(temp, "race-bin");
  mkdirSync(lone, { recursive: true });
  mkdirSync(bin);
  mkdirSync(cache);
  // (a copy of the bundler with no committed tarball next to it: it downloads)
  copyFileSync(join(here, "..", "app", "engine", "agent-bundle.mjs"), join(lone, "agent-bundle.mjs"));
  const downloader = join(lone, "agent-bundle.mjs"), withFixture = join(here, "..", "app", "engine", "agent-bundle.mjs");
  writeFileSync(join(bin, "curl"), `#!/bin/sh
while [ "$#" -gt 0 ]; do if [ "$1" = -o ]; then out="$2"; fi; shift; done
cp "$STUB_FIXTURE" "$out" || exit 1
if [ -n "$STUB_WROTE" ]; then
  exec 3>>"$out"
  : > "$STUB_WROTE"
  while [ ! -e "$STUB_GO" ]; do sleep 0.05; done
  printf %s "$STUB_TAIL" >&3
fi
`, { mode: 0o755 });
  const children = [];
  const build = (module, env = {}) => {
    const c = spawn(process.execPath, ["--input-type=module", "-e", `Object.defineProperty(process, "pid", { value: 1 }); const { fetchAgent } = await import(${JSON.stringify(module)}); console.log(fetchAgent(${JSON.stringify(cache)}));`],
      { env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, STUB_FIXTURE: agentFixture(AGENT.version), ...env }, stdio: ["ignore", "pipe", "pipe"], detached: true });
    const r = { out: "", pid: c.pid, exited: false };
    c.stdout.on("data", (d) => (r.out += d));
    c.stderr.on("data", (d) => (r.out += d));
    r.done = new Promise((res) => c.on("exit", (code) => { r.exited = true; res(code); }));
    children.push(r);
    return r;
  };
  const waitFor = async (file) => { for (let t = 0; !existsSync(file) && t < 600; t++) await new Promise((r) => setTimeout(r, 50)); return existsSync(file); };
  const digest = (f) => createHash("sha256").update(readFileSync(f)).digest("hex");
  const archive = join(cache, `sagebrush-agent-${AGENT.version}.tgz`);
  const gos = [];
  try {
    // (the issue's race: A downloads and waits; B takes the committed tarball into the cache; then A goes on. Before,
    //  B removed the one shared `.part` and A failed with ENOENT)
    let wrote = join(temp, "race-wrote-1"), go = join(temp, "race-go-1");
    gos.push(go);
    const a = build(downloader, { STUB_WROTE: wrote, STUB_GO: go });
    ok(await waitFor(wrote), "the downloading build reached its download");
    const b = build(withFixture);
    const bCode = await b.done;
    ok(bCode === 0 && b.out.trim() === archive && digest(archive) === AGENT.sha256, `the build with the committed tarball, with the same PID, put the checked tarball in the shared cache (exit ${bCode}: ${b.out.trim()})`);
    writeFileSync(go, "");
    const aCode = await a.done;
    ok(aCode === 0 && a.out.trim() === archive, `the downloading build, resumed, checked its own download and finished (exit ${aCode}: ${a.out.trim()})`);
    ok(digest(archive) === AGENT.sha256, "the cache still has the checked tarball");
    ok(JSON.stringify(readdirSync(cache)) === JSON.stringify([`sagebrush-agent-${AGENT.version}.tgz`]), `no partial file left in the cache: ${readdirSync(cache)}`);
    // (two downloads, both PID 1: A's response ends in extra bytes, written through its still-open file after B has
    //  checked and published its own. A fails its check; the published tarball keeps the pinned bytes. Before, B
    //  published the shared partial file A was still writing)
    rmSync(archive);
    wrote = join(temp, "race-wrote-2");
    go = join(temp, "race-go-2");
    gos.push(go);
    const a2 = build(downloader, { STUB_WROTE: wrote, STUB_GO: go, STUB_TAIL: "extra bytes" });
    ok(await waitFor(wrote), "the first download reached its download");
    const b2 = build(downloader);
    const b2Code = await b2.done;
    ok(b2Code === 0 && digest(archive) === AGENT.sha256, `the second download, with the same PID, published the checked tarball (exit ${b2Code}: ${b2.out.trim()})`);
    writeFileSync(go, "");
    const a2Code = await a2.done;
    ok(a2Code !== 0 && /not the pinned/.test(a2.out), `the first download, with extra bytes, fails its own check (exit ${a2Code})`);
    ok(digest(archive) === AGENT.sha256, "…and the published tarball keeps the pinned bytes");
    ok(JSON.stringify(readdirSync(cache)) === JSON.stringify([`sagebrush-agent-${AGENT.version}.tgz`]), `…and no partial file is left: ${readdirSync(cache)}`);
    // (a tarball in the cache with other bytes is replaced; one that fails the check leaves no partial file behind)
    writeFileSync(archive, "not the release");
    ok(fetchAgent(cache) === archive && digest(archive) === AGENT.sha256, "a cached tarball with other bytes is replaced by the checked one");
    rmSync(archive);
    const corrupt = join(temp, "corrupt.tgz");
    writeFileSync(corrupt, "corrupt\n");
    const bad = build(downloader, { STUB_FIXTURE: corrupt });
    const badCode = await bad.done;
    ok(badCode !== 0 && /not the pinned/.test(bad.out), `a download with other bytes fails the build (exit ${badCode})`);
    ok(readdirSync(cache).length === 0, `…and leaves nothing in the cache: ${readdirSync(cache)}`);
  } catch (e) {
    ok(false, `the shared-cache builds: ${e?.message}`);
  } finally {
    // (whatever failed, no build or stub curl is left running: release the waits, then end each child's process group)
    for (const go of gos) try { writeFileSync(go, ""); } catch {}
    for (const c of children) if (!c.exited) try { process.kill(-c.pid, "SIGKILL"); } catch {}
    await Promise.all(children.map((c) => c.done));
  }
}
// (app/engine/bundle.mjs runs when imported, so its downloads are checked here by their source: each curl is inside
//  fetchChecked, so the same cleanup covers Node's tarball and patchelf)
const engineBundler = lf(join(here, "..", "app", "engine", "bundle.mjs"));
ok((engineBundler.match(/execFileSync\("curl"/g) ?? []).length === 1 && /return fetchChecked\(at, want, file, \(part\) => execFileSync\("curl"/.test(engineBundler), "bundle.mjs downloads only through fetchChecked");
ok(!/\.part"/.test(engineBundler), "bundle.mjs makes no .part of its own");
ok(!/rmSync\(at\b/.test(engineBundler), "bundle.mjs never removes a cached download before replacing it (#5819: a rename replaces it)");

rmSync(temp, { recursive: true, force: true });
console.log(`${n - fails}/${n} passed`);
if (fails) process.exit(1);
