#!/usr/bin/env node
// ci: inline (ci.yml)
// scripts/native-addon-check.mjs on made-up objdump and otool texts, and the shape of .github/workflows/native-addons.yml:
// it reads the repository, has no secret, publishes nothing, and hands over only what has started.
//   node scripts/test-native-addon-check.mjs
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { FLOOR, PLATFORMS, elfProblems, machoProblems, newer, sumOf } from "./native-addon-check.mjs";
import { TARGETS } from "./native-packages.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => readFileSync(join(root, f), "utf8");
// (bun reads the YAML, as in scripts/test-ci-runners.mjs)
const yaml = (f) => JSON.parse(execFileSync("bun", ["-e", "console.log(JSON.stringify(Bun.YAML.parse(await Bun.file(process.argv[1]).text())))", join(root, f)], { encoding: "utf8" }));
let n = 0;
const eq = (a, b, why) => (assert.deepEqual(a, b, why), n++);

for (const [a, b, want] of [["2.17", "2.17", false], ["2.9", "2.17", false], ["2.18", "2.17", true], ["2.2.5", "2.17", false], ["3.0", "2.17", true], ["2.17.1", "2.17", true], ["13.0", "13.0", false], ["13.5", "13.0", true], ["11.0", "13.0", false]]) eq(newer(a, b), want, `${a} newer than ${b}`);

const elf = (libs, versions) => `
addon:     file format elf64-x86-64

Dynamic Section:
${libs.map((l) => `  NEEDED               ${l}`).join("\n")}
  SONAME               libsagebrush_node.so

Version References:
  required from libc.so.6:
${versions.map((v, i) => `    0x09691a75 0x00 0${i + 2} ${v}`).join("\n")}
`;
const LIBS = ["libm.so.6", "libpthread.so.0", "libc.so.6", "libdl.so.2", "ld-linux-x86-64.so.2"];
eq(elfProblems(elf(LIBS, ["GLIBC_2.2.5", "GLIBC_2.17", "GLIBC_2.9"])), [], "at the floor");
eq(elfProblems(elf(["ld-linux-aarch64.so.1", "libc.so.6"], ["GLIBC_2.17"])), [], "arm64's own loader");
eq(elfProblems(elf(LIBS, ["GLIBC_2.17", "GLIBC_2.28"])), ["it needs glibc 2.28, newer than 2.17"], "one newer symbol");
eq(elfProblems(elf([...LIBS, "libstdc++.so.6"], ["GLIBC_2.17", "GLIBCXX_3.4"])), ["it needs the library libstdc++.so.6", "it needs the symbol version GLIBCXX_3.4"], "a library not every system has");
eq(elfProblems(elf(LIBS, ["GLIBC_2.17", "GLIBC_PRIVATE"])), ["it needs the symbol version GLIBC_PRIVATE"], "glibc's private symbols");
eq(elfProblems(elf(["libc.musl-x86_64.so.1"], [])).length, 1, "no glibc version named");
eq(elfProblems("").length, 1, "nothing printed");

const mach = (minos, libs) => `addon:
Load command 0
      cmd LC_ID_DYLIB
  cmdsize 72
     name /builds/engine/libsagebrush_node.dylib (offset 24)
Load command 1
      cmd LC_BUILD_VERSION
  cmdsize 32
 platform 1
    minos ${minos}
      sdk 15.5
   ntools 1
${libs.map((l, i) => `Load command ${i + 2}\n          cmd LC_LOAD_DYLIB\n      cmdsize 56\n         name ${l} (offset 24)\n   time stamp 2 Thu Jan  1 00:00:02 1970`).join("\n")}
`;
const SYS = ["/usr/lib/libSystem.B.dylib", "/usr/lib/libiconv.2.dylib"];
eq(machoProblems(mach("13.0", SYS)), [], "at the floor; its own name isn't a need");
eq(machoProblems(mach("11.0", SYS)), [], "an older floor");
eq(machoProblems(mach("15.0", SYS)), ["it needs macOS 15.0, newer than 13.0"], "the builder's own macOS");
eq(machoProblems(mach("13.0", [...SYS, "/opt/homebrew/lib/libgmp.10.dylib"])), ["it needs the library /opt/homebrew/lib/libgmp.10.dylib"], "a library of the builder's");
eq(machoProblems(mach("13.0", SYS).replace("LC_BUILD_VERSION", "LC_OTHER")).length, 1, "no oldest macOS named");
eq(machoProblems("").length, 1, "nothing printed");

const H = "ab".repeat(32), F = "linux-x64-gnu/sagebrush.node";
eq(sumOf(`${H}  ${F}\n`, F), H, "its line");
for (const [why, text] of [["another file", `${H}  darwin-x64/sagebrush.node\n`], ["twice", `${H}  ${F}\n${H}  ${F}\n`], ["a line that isn't a sum", `${H}  ${F}\nx\n`], ["empty", ""]]) {
  assert.throws(() => sumOf(text, F), /exactly once/, why);
  n++;
}

// (in Node, which the check runs in: the runtime's loader, as it is, comes up and refuses a file without its sha256)
const asked = spawnSync("node", ["--input-type=module", "-e", `const m = await import(process.argv[1]); console.log(JSON.stringify((await m.loader()).loadNativeAddon("/nowhere", "00")))`, join(root, "scripts/native-addon-check.mjs")], { encoding: "utf8" });
eq(asked.stdout, `{"ok":false,"why":"the native engine's expected sha256 is missing or malformed"}\n`, `the runtime's loader: ${asked.stderr}`);

// the platforms and the floors, the same in every place
eq(Object.keys(PLATFORMS).sort(), Object.keys(TARGETS).sort(), "the platforms native-packages.mjs stages");
const sh = read("engine/node/build.sh");
assert.ok(sh.includes(`--target "$triple.${FLOOR.linux}"`) && sh.includes(`MACOSX_DEPLOYMENT_TARGET=${FLOOR.darwin} `), "build.sh builds for the floors");
n++;
for (const args of [["linux-x64-gnu"], ["linux-x86", "/nowhere/x"], ["a", "b", "c"]]) eq(spawnSync("sh", [join(root, "engine/node/build.sh"), ...args]).status, 2, `build.sh ${args.join(" ")}: refused`);

// the workflow
const wfText = read(".github/workflows/native-addons.yml"), wf = yaml(".github/workflows/native-addons.yml");
eq(wf.permissions, { contents: "read" }, "it only reads the repository");
eq(Object.keys(wf.on).sort(), ["pull_request", "workflow_call", "workflow_dispatch"], "what starts it");
eq(wf.on.workflow_call ?? null, null, "it asks its caller for no secret and no input");
assert.ok(!/\bsecrets\b|github\.token|GITHUB_TOKEN|id-token|\bwrite\b/.test(wfText.replace(/^\s*#.*$/gm, "").replace(/write down the sha256/g, "")), "no secret and no right to write");
n++;
const ACTIONS = ["actions/checkout", "actions/download-artifact", "actions/setup-node", "actions/setup-python", "actions/upload-artifact", "dtolnay/rust-toolchain"];
for (const [name, job] of Object.entries(wf.jobs)) {
  assert.ok(!("permissions" in job) && !("environment" in job) && !("secrets" in job), `${name}: no right of its own`);
  for (const s of job.steps) {
    if (s.uses) assert.ok(ACTIONS.includes(s.uses.split("@")[0]) && /@[0-9a-f]{40}$/.test(s.uses), `${name}: ${s.uses}`);
    if (s.uses?.startsWith("actions/checkout@")) assert.equal(s.with["persist-credentials"], false, `${name}: its checkout leaves no token`);
    assert.ok(!s["continue-on-error"] && !s.if, `${name}: every step counts`);
  }
  n++;
}
const platforms = (job) => wf.jobs[job].strategy.matrix.include.map((m) => m.platform);
eq([...platforms("linux"), ...platforms("mac")].sort(), Object.keys(PLATFORMS).sort(), "each platform built");
eq(platforms("start").sort(), Object.keys(PLATFORMS).sort(), "each platform started");
eq([wf.jobs.start.needs, wf.jobs.collect.needs], [["linux", "mac"], "start"], "handed over only once all have started");

// what `collect` takes, run as it is on made-up artifacts: each with its two files, and nothing else
{
  const script = wf.jobs.collect.steps.find((s) => s.run).run, names = Object.keys(PLATFORMS), sum = (t) => createHash("sha256").update(t).digest("hex");
  eq(wf.jobs.collect.steps[0].with, { pattern: "native-addon-*", path: "parts" }, "each artifact in a folder of its own");
  const collect = (change = () => {}) => {
    const t = mkdtempSync(join(tmpdir(), "native-addons-"));
    try {
      for (const p of names) {
        mkdirSync(join(t, "parts", `native-addon-${p}`, p), { recursive: true });
        writeFileSync(join(t, "parts", `native-addon-${p}`, p, "sagebrush.node"), p);
        writeFileSync(join(t, "parts", `native-addon-${p}`, `SHA256SUMS.${p}`), `${sum(p)}  ${p}/sagebrush.node\n`);
      }
      change(join(t, "parts"));
      const r = spawnSync("bash", ["-e", "-c", script], { cwd: t, encoding: "utf8", env: { PATH: process.env.PATH, GITHUB_STEP_SUMMARY: join(t, "summary") } });
      return r.status === 0 ? readFileSync(join(t, "native", "SHA256SUMS"), "utf8") : null;
    } finally { rmSync(t, { recursive: true, force: true }); }
  };
  const mac = "native-addon-darwin-x64", linux = "native-addon-linux-x64-gnu";
  eq(collect()?.split("\n").filter(Boolean).sort(), names.map((p) => `${sum(p)}  ${p}/sagebrush.node`).sort(), "the four, and their sums");
  for (const [why, change] of [
    ["a file more", (d) => writeFileSync(join(d, linux, "x"), "x")],
    ["another platform's file", (d) => { mkdirSync(join(d, linux, "darwin-x64")); writeFileSync(join(d, linux, "darwin-x64", "sagebrush.node"), "other"); }],
    ["a link in place of the file, to the same bytes", (d) => { rmSync(join(d, mac, "darwin-x64", "sagebrush.node")); writeFileSync(join(d, "..", "real"), "darwin-x64"); symlinkSync(join(d, "..", "real"), join(d, mac, "darwin-x64", "sagebrush.node")); }],
    ["another file than its sum's", (d) => writeFileSync(join(d, mac, "darwin-x64", "sagebrush.node"), "other")],
    ["a sum for another platform too", (d) => writeFileSync(join(d, mac, "SHA256SUMS.darwin-x64"), `${sum("darwin-x64")}  darwin-x64/sagebrush.node\n${sum("linux-x64-gnu")}  linux-x64-gnu/sagebrush.node\n`)],
    ["one missing", (d) => rmSync(join(d, mac), { recursive: true })],
  ]) eq(collect(change), null, `collect: ${why}, refused`);
}

// release.yml: calls it with read only and no secret, and checks the sums before anything is built from the addons
const release = yaml(".github/workflows/release.yml");
const { if: _, ...call } = release.jobs["native-addons"];
eq(call, { permissions: { contents: "read" }, uses: "./.github/workflows/native-addons.yml" }, "release.yml's call");
assert.ok(release.jobs.release.needs.includes("native-addons"), "the release waits for it");
const steps = release.jobs.release.steps;
const at = (f) => steps.findIndex(f);
const got = at((s) => s.uses?.startsWith("actions/download-artifact@") && s.with.name === "native-addons");
eq(steps[got + 1].run, "cd native && sha256sum --strict -c SHA256SUMS", "the sums, right after the download");
assert.ok(!steps[got].if && !steps[got + 1].if && got + 1 < at((s) => s.name === "build the bundle and executables"), "always, before the executables are built");
n++;
const packs = steps.find((s) => String(s.run).startsWith("node scripts/native-packages.mjs"));
eq([...packs.run.matchAll(/--addon (\S+)=native\/(\S+)\/sagebrush\.node/g)].map((m) => (assert.equal(m[1], m[2]), m[1])).sort(), Object.keys(PLATFORMS).sort(), "a package for each platform, from its own folder");
console.log(`native addon check: ${n} checks pass`);
