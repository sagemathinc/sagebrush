#!/usr/bin/env node
// ci: inline (ci.yml)
// The launcher's native choice (packages/sagebrush/bin/native-choice.cjs) and the staging of the per-platform packages
// and pins (scripts/native-packages.mjs). Reviewed with it: SEC A on #3437 and #3764.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import { chmodSync, copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { NOTICES, parseArgs, publish, stage, TARGETS } from "./native-packages.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const { nativeChoice, realIo, PLATFORMS } = createRequire(import.meta.url)(join(root, "packages", "sagebrush", "bin", "native-choice.cjs"));
const SHA = "a".repeat(64);
let n = 0;

/** An io with a linux-x64 glibc 2.39 system, a pin and the package installed; `over` replaces parts. */
function io(over = {}) {
  return {
    platform: "linux", arch: "x64", env: {},
    glibc: () => "2.39",
    pins: () => ({ "linux-x64-gnu": { sha256: SHA, glibc: "2.17", version: "0.11.0" } }),
    resolve: (name) => (name === "@sagemathinc/sagebrush-native-linux-x64-gnu" ? "/opt/nm/@sagemathinc/sagebrush-native-linux-x64-gnu" : null),
    tighten: () => null,
    ...over,
  };
}
const why = (r) => r.env.SAGEBRUSH_NATIVE_WHY;

// the default: native, by the pinned sha256, from the platform package's directory
assert.deepEqual(nativeChoice(io()).env, { SAGEBRUSH_ADDON: "/opt/nm/@sagemathinc/sagebrush-native-linux-x64-gnu/sagebrush.node", SAGEBRUSH_ADDON_SHA256: SHA }); n++;
// nothing decided: SAGEBRUSH_ENGINE=wasm, or a host that set its own addon
assert.deepEqual(nativeChoice(io({ env: { SAGEBRUSH_ENGINE: "wasm" } })).env, {}); n++;
assert.deepEqual(nativeChoice(io({ env: { SAGEBRUSH_ADDON: "/app/a.node" } })).env, {}); n++;
// the reasons, said once, for engine_info
assert.match(why(nativeChoice(io({ arch: "ia32" }))), /there is none for linux-ia32 yet/); n++;
assert.match(why(nativeChoice(io({ platform: "freebsd" }))), /there is none for freebsd-x64 yet/); n++;
assert.match(why(nativeChoice(io({ pins: () => null }))), /no native pin for linux-x64-gnu/); n++;
assert.match(why(nativeChoice(io({ pins: () => ({ "linux-x64-gnu": { sha256: "zz" } }) }))), /no native pin/); n++;
assert.match(why(nativeChoice(io({ glibc: () => null }))), /it needs a Linux with glibc/); n++;
assert.match(why(nativeChoice(io({ glibc: () => "2.12" }))), /it needs glibc 2\.17 or newer, and this system has 2\.12/); n++;
assert.match(why(nativeChoice(io({ glibc: () => "garbage" }))), /this system has garbage/); n++;
assert.match(why(nativeChoice(io({ resolve: () => null }))), /^@sagemathinc\/sagebrush-native-linux-x64-gnu is not installed/); n++;
// the floor is the pin's: 2.17 passes at 2.17 exactly; a pin without a floor is taken as 2.17
assert.ok(nativeChoice(io({ glibc: () => "2.17" })).env.SAGEBRUSH_ADDON); n++;
assert.ok(nativeChoice(io({ glibc: () => "2.17", pins: () => ({ "linux-x64-gnu": { sha256: SHA } }) })).env.SAGEBRUSH_ADDON); n++;
assert.match(why(nativeChoice(io({ glibc: () => "2.16", pins: () => ({ "linux-x64-gnu": { sha256: SHA } }) }))), /it needs glibc 2\.17 or newer, and this system has 2\.16/); n++;
// the one package each platform asks for, by its whole name
for (const [on, plat] of Object.entries(PLATFORMS)) {
  const asked = [], [platform, arch] = on.split("-");
  nativeChoice(io({ platform, arch, pins: () => ({ [plat]: { sha256: SHA } }), resolve: (name) => { asked.push(name); return null; } }));
  assert.deepEqual(asked, [`@sagemathinc/sagebrush-native-${plat}`]); n++;
}
// macOS: no glibc check
assert.ok(nativeChoice(io({ platform: "darwin", arch: "arm64", glibc: () => null, pins: () => ({ "darwin-arm64": { sha256: SHA } }),
  resolve: (name) => (name === "@sagemathinc/sagebrush-native-darwin-arm64" ? "/x" : null) })).env.SAGEBRUSH_ADDON); n++;
// a reason is one short line
assert.ok(why(nativeChoice(io({ platform: "x".repeat(300) }))).length <= 120); n++;
// an addon whose mode the loader would refuse, and that can't be tightened, is a reason, never a load attempt
assert.match(why(nativeChoice(io({ tighten: () => "the native engine is writable by others (not this user's file)" }))), /writable by others/); n++;
// the real tighten: npm under umask 0002 installs 0664; this user's file becomes 0644 (only bits removed), a
// 0644 one and a symlink are left as they are
{
  const d = mkdtempSync(join(tmpdir(), "sb-native-mode-"));
  const f = join(d, "sagebrush.node");
  writeFileSync(f, "x");
  chmodSync(f, 0o664);
  assert.equal(realIo().tighten(f), null); n++;
  assert.equal(statSync(f).mode & 0o777, 0o644); n++;
  chmodSync(f, 0o640);
  assert.equal(realIo().tighten(f), null); n++;
  assert.equal(statSync(f).mode & 0o777, 0o640); n++;
  chmodSync(f, 0o666);
  symlinkSync(f, join(d, "link.node"));
  // (a symlink in sagebrush.node's place is never chmodded: O_NOFOLLOW refuses it, so the reason, and its target,
  //  say a 0600 key or a 0666 file, keeps its mode)
  assert.match(realIo().tighten(join(d, "link.node")), /could not be checked \(ELOOP\)/); n++;
  assert.equal(statSync(f).mode & 0o777, 0o666, "a symlink's target is not touched"); n++;
  const key = join(d, "key");
  writeFileSync(key, "k", { mode: 0o600 });
  chmodSync(key, 0o600);
  symlinkSync(key, join(d, "key.node"));
  assert.ok(realIo().tighten(join(d, "key.node"))); n++;
  assert.equal(statSync(key).mode & 0o777, 0o600); n++;
  // a symlink swapped in between the check and the change (the seam: right after fstat) can't redirect it: the
  // fd's own inode loses its write bits, and the link's target, a 0600 key, keeps its mode (SEC C1 on 3128bf97)
  const victim = join(d, "victim.node");
  writeFileSync(victim, "x");
  chmodSync(victim, 0o664);
  chmodSync(key, 0o600);
  const swapFs = { ...fs, fstatSync(fd) {
    const st = fs.fstatSync(fd);
    rmSync(victim);
    symlinkSync(key, victim);
    return st;
  } };
  assert.equal(realIo(swapFs).tighten(victim), null); n++;
  assert.equal(statSync(key).mode & 0o777, 0o600); n++;
  // another user's file (the seam: fstat says another uid) is left as it is, and said
  chmodSync(f, 0o664);
  const otherFs = { ...fs, fstatSync: (fd) => Object.assign(fs.fstatSync(fd), { uid: process.getuid() + 1 }) };
  assert.match(realIo(otherFs).tighten(f), /not this user's file/); n++;
  assert.equal(statSync(f).mode & 0o777, 0o664); n++;
  // only the write bits go: setgid and the read/execute bits stay
  chmodSync(f, 0o2775);
  assert.equal(realIo().tighten(f), null); n++;
  assert.equal(statSync(f).mode & 0o7777, 0o2755); n++;
  assert.match(realIo().tighten(join(d, "missing.node")), /could not be checked \(ENOENT\)/); n++;
  rmSync(d, { recursive: true });
}
// the sagebrush package ships native-pins.json (empty in the repo: no pin, so the reason, until a release writes it)
assert.deepEqual(JSON.parse(readFileSync(join(root, "packages", "sagebrush", "native-pins.json"), "utf8")), {}); n++;
assert.ok(JSON.parse(readFileSync(join(root, "packages", "sagebrush", "package.json"), "utf8")).files.includes("native-pins.json")); n++;
// every launcher platform has a staging target
for (const plat of Object.values(PLATFORMS)) assert.ok(TARGETS[plat], plat), n++;

// staging: packages with os/cpu/libc, the addon at 0644, pins with the bytes' sha256; --wire adds exact versions
const t = mkdtempSync(join(tmpdir(), "sb-native-pkg-"));
const addon = join(t, "x.node");
writeFileSync(addon, Buffer.from("not really an addon"));
const sbDir = join(t, "sagebrush");
mkdirSync(sbDir);
writeFileSync(join(sbDir, "package.json"), JSON.stringify({ name: "sagebrush", version: "0.11.0" }));
for (const f of NOTICES) writeFileSync(join(sbDir, f), `the ${f}`);
const o = parseArgs(["--version", "0.11.0", "--addon", `linux-x64-gnu=${addon}`, "--out", join(t, "out"), "--wire"]);
const pins = stage(o, sbDir);
const sha = createHash("sha256").update(readFileSync(addon)).digest("hex");
assert.deepEqual(pins, { "linux-x64-gnu": { sha256: sha, version: "0.11.0", glibc: "2.17" } }); n++;
assert.deepEqual(JSON.parse(readFileSync(join(sbDir, "native-pins.json"), "utf8")), pins); n++;
const pkg = JSON.parse(readFileSync(join(t, "out", "native-linux-x64-gnu", "package.json"), "utf8"));
assert.deepEqual([pkg.name, pkg.version, pkg.os, pkg.cpu, pkg.libc, pkg.files], ["@sagemathinc/sagebrush-native-linux-x64-gnu", "0.11.0", ["linux"], ["x64"], ["glibc"], ["sagebrush.node", ...NOTICES]]); n++;
// the platform package carries the addon's licenses and notices, the sagebrush package's own
for (const f of NOTICES) assert.equal(readFileSync(join(t, "out", "native-linux-x64-gnu", f), "utf8"), `the ${f}`), n++;
// and the real sagebrush package's notices cover the addon's crates
assert.match(readFileSync(join(root, "packages", "sagebrush", "THIRD-PARTY-NOTICES.txt"), "utf8"), /^napi \d/m); n++;
assert.equal(statSync(join(t, "out", "native-linux-x64-gnu", "sagebrush.node")).mode & 0o777, 0o644); n++;
assert.deepEqual(JSON.parse(readFileSync(join(sbDir, "package.json"), "utf8")).optionalDependencies, { "@sagemathinc/sagebrush-native-linux-x64-gnu": "0.11.0" }); n++;
// the version defaults to the sagebrush package's own
assert.equal(parseArgs(["--addon", `linux-x64-gnu=${addon}`], sbDir).version, "0.11.0"); n++;
// --publish: a stub npm that knows one name@version; only the missing package is published, from its own directory
const npmLog = join(t, "npm.log"), npmStub = join(t, "npm");
// (its pack writes a tarball holding PUBLISHED's bytes as package/sagebrush.node into the destination)
const published = join(t, "published.node");
const stubText = (log) => `#!/bin/sh
echo "$PWD $*" >> ${JSON.stringify(log)}
[ "$1" = view ] && [ "$2" = "@sagemathinc/sagebrush-native-linux-arm64-gnu@0.11.0" ] && { echo 0.11.0; exit 0; }
[ "$1" = view ] && exit 1
if [ "$1" = pack ]; then d=$4; mkdir -p "$d/package" && cp ${JSON.stringify(published)} "$d/package/sagebrush.node" && (cd "$d" && tar -czf p.tgz package) && rm -r "$d/package" && echo '[{"filename":"p.tgz"}]'; exit 0; fi
exit 0
`;
copyFileSync(addon, published);
writeFileSync(npmStub, stubText(npmLog), { mode: 0o755 });
const two = parseArgs(["--version", "0.11.0", "--addon", `linux-x64-gnu=${addon}`, "--addon", `linux-arm64-gnu=${addon}`, "--out", join(t, "out2"), "--publish"], sbDir);
assert.equal(two.publish, true); n++;
stage(two, sbDir);
assert.deepEqual(publish(two, npmStub), [["@sagemathinc/sagebrush-native-linux-x64-gnu", "published"], ["@sagemathinc/sagebrush-native-linux-arm64-gnu", "present"]]); n++;
const calls = readFileSync(npmLog, "utf8").trim().split("\n");
assert.ok(calls.some((l) => l === `${join(t, "out2", "native-linux-x64-gnu")} publish --provenance --access public`), calls.join("\n")); n++;
assert.ok(!calls.some((l) => l.includes("native-linux-arm64-gnu publish")), "the present one isn't published again"); n++;
// SEC C1: a package npm already has must hold this run's addon; other bytes there are an error, never a silent "present"
writeFileSync(published, "someone else's addon");
assert.throws(() => publish(two, npmStub), /native-linux-arm64-gnu@0\.11\.0 is on npm with an addon of sha256 [0-9a-f]{64}, not this run's/); n++;
copyFileSync(addon, published);
assert.deepEqual(publish(two, npmStub)[1], ["@sagemathinc/sagebrush-native-linux-arm64-gnu", "present"]); n++;
// the REAL npm's pack, whatever its version and its --json shape (npm 12 keys it by package name; Codex on
// 3128bf97): a stub whose pack runs this machine's npm on a directory holding this run's bytes, so the tarball npm
// itself writes is the one read: "present"
const realPkg = join(t, "real-pkg");
mkdirSync(realPkg);
writeFileSync(join(realPkg, "package.json"), JSON.stringify({ name: "@sagemathinc/sagebrush-native-linux-arm64-gnu", version: "0.11.0", files: ["sagebrush.node"] }));
copyFileSync(addon, join(realPkg, "sagebrush.node"));
const realNpm = join(t, "npm-real");
writeFileSync(realNpm, `#!/bin/sh
[ "$1" = view ] && [ "$2" = "@sagemathinc/sagebrush-native-linux-arm64-gnu@0.11.0" ] && { echo 0.11.0; exit 0; }
[ "$1" = view ] && exit 1
[ "$1" = pack ] && exec npm pack ${JSON.stringify(realPkg)} --pack-destination "$4" --json
exit 0
`, { mode: 0o755 });
assert.deepEqual(publish(two, realNpm)[1], ["@sagemathinc/sagebrush-native-linux-arm64-gnu", "present"]); n++;
// and npm 12.2.3's own --json, an object keyed by the package name (what the release's pinned npm prints): the same
const npm12 = join(t, "npm12");
writeFileSync(npm12, stubText(join(t, "npm12.log")).replace(`echo '[{"filename":"p.tgz"}]'`, `echo '{"@sagemathinc/sagebrush-native-linux-arm64-gnu":{"filename":"p.tgz"}}'`), { mode: 0o755 });
assert.deepEqual(publish(two, npm12)[1], ["@sagemathinc/sagebrush-native-linux-arm64-gnu", "present"]); n++;
// a published package whose tarball can't be read is never "present": a failing npm pack, a pack that writes its
// tarball (of this run's own bytes) outside the destination and names it there, and one that leaves two files in
// it, all leave no hash, and the release throws. (The pack's destination is
// inside a directory of publish's own, so what the stub writes beside it stays there: TMPDIR is a fresh directory
// here, and nothing is left in it.)
const packTmp = join(t, "tmp");
mkdirSync(packTmp);
const savedTmp = process.env.TMPDIR;
process.env.TMPDIR = packTmp;
const outside = `d=$4; mkdir -p "$d/../x/package" && cp ${JSON.stringify(published)} "$d/../x/package/sagebrush.node" && (cd "$d/../x" && tar -czf ../p.tgz package); echo '[{"filename":"../p.tgz"}]'; exit 0`;
const twoFiles = `d=$4; mkdir -p "$d/package" && cp ${JSON.stringify(published)} "$d/package/sagebrush.node" && (cd "$d" && tar -czf p.tgz package && cp p.tgz q.tgz) && rm -r "$d/package"; exit 0`;
for (const [label, packLine] of [["npm pack fails", "exit 1"], ["a tarball outside the destination", outside], ["two files", twoFiles]]) {
  const stub = join(t, `npm-${label.replace(/\W+/g, "-")}`);
  writeFileSync(stub, `#!/bin/sh\n[ "$1" = view ] && { echo 0.11.0; exit 0; }\n[ "$1" = pack ] && { ${packLine}; }\nexit 0\n`, { mode: 0o755 });
  assert.throws(() => publish(two, stub), /is on npm with an addon of sha256 null, not this run's/, label); n++;
}
assert.deepEqual(readdirSync(packTmp), []); n++;
if (savedTmp === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = savedTmp;
// npm's E409 for a version it holds staged stops the release: the staged bytes can't be checked against this run's
// pin yet (Codex on #3764: a rerun with other bytes must not go on to publish their pin)
const heldStub = join(t, "npm-held");
writeFileSync(heldStub, "#!/bin/sh\n[ \"$1\" = view ] && exit 1\necho 'npm error code E409' >&2\necho 'npm error Cannot publish over previously staged version 0.11.0' >&2\nexit 1\n", { mode: 0o755 });
assert.throws(() => publish(two, heldStub), /native-linux-x64-gnu@0\.11\.0 is staged on npm, its bytes not yet readable/); n++;
// a failing publish is an error, never a silent skip
const failStub = join(t, "npm-fail");
writeFileSync(failStub, "#!/bin/sh\n[ \"$1\" = view ] && exit 1\nexit 3\n", { mode: 0o755 });
assert.throws(() => publish(two, failStub), /npm publish @sagemathinc\/sagebrush-native-linux-x64-gnu@0.11.0 failed \(3\)/); n++;
// refusals
for (const bad of [["--addon", "x=y", "--version", "1.0.0"], ["--version", "1"], ["--version", "1.0.0"], ["--version", "1.0.0", "--glibc", "x", "--addon", `linux-x64-gnu=${addon}`]])
  assert.throws(() => parseArgs(bad, sbDir)), n++;

// a tagged release without them stops before anything of it is published, in each workflow that a version's tag starts
{
  const read = (f) => readFileSync(new URL(`../.github/workflows/${f}`, import.meta.url), "utf8");
  const STOP = (s) => /if: startsWith\(github\.ref, 'refs\/tags\/v'\) && vars\.SB_PUBLISH_NATIVE != 'true'\n/.test(s) && /\n {10}exit 1\n/.test(s);
  const steps = read("release.yml").split("\n  release:\n")[1].split(/^      - /m), stop = steps.findIndex(STOP);
  const out = steps.findIndex((s) => /npm publish|gh release|s3 cp|action-gh-release/.test(s));
  assert.ok(stop > 0 && out > 0 && stop < out, `release.yml: the stop is step ${stop}, the first publishing step ${out}`); n++;
  // (there it is the first step of a job that the publishing one waits for)
  for (const [f, first] of [["pypi.yml", "docs-index"], ["pypi-mcp.yml", "build"]]) {
    const jobs = Object.fromEntries(read(f).split("\njobs:\n")[1].split(/^  (?=[a-z][a-z-]*:\n)/m).slice(1).map((t) => [t.slice(0, t.indexOf(":")), t]));
    assert.ok(STOP(jobs[first].split(/^    steps:\n/m)[1].split(/^      - /m)[1]), `${f}: ${first} begins with the stop`); n++;
    const needs = (j) => (/^    needs: \[(.*)\]$/m.exec(jobs[j])?.[1].split(", ") ?? []).flatMap((k) => [k, ...needs(k)]);
    assert.ok(needs("publish").includes(first), `${f}: publish waits for ${first}`); n++;
  }
  const tagged = readdirSync(new URL("../.github/workflows/", import.meta.url)).filter((f) => /^    tags: .*"v\*/m.test(read(f))).sort();
  assert.deepEqual(tagged, ["pypi-mcp.yml", "pypi.yml", "release.yml"], "the workflows that a version's tag starts"); n++;
}

console.log(`native packages: ${n} checks pass`);
