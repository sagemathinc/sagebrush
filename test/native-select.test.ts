import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The backend's choice (src/runtime/engine.ts, design N1 r3 "How the runtime picks"), through the CLI, once per
// process from its environment:
// - a verified addon (SAGEBRUSH_ADDON + SAGEBRUSH_ADDON_SHA256) selects native;
// - SAGEBRUSH_ENGINE=native with no addon fails every engine call in words, never a silent switch;
// - an addon that doesn't verify falls back to wasm with exactly one diagnostic, or fails when native is forced;
// - SAGEBRUSH_ENGINE=wasm never looks at the addon: a path that doesn't exist gives no diagnostic at all.
// The row that loads a real addon needs SAGEBRUSH_ADDON and SAGEBRUSH_ADDON_SHA256 (scripts/native-ci.sh sets them).

const CLI = join(__dirname, "..", "src", "cli.js");
const dir = mkdtempSync(join(tmpdir(), "sb-native-select-"));
const INFO = join(dir, "info.py");
writeFileSync(INFO, "import sagebrush\ni = sagebrush.engine_info()\nprint(i['backend'], '|', i['why'])\n");
// (an engine call: a big integer's factorization goes through the engine whatever the backend)
const CALL = join(dir, "call.sage");
writeFileSync(CALL, "print(factor(2^128 + 1))\n");

/** The CLI on `file` with only these engine variables set (the rest of the environment kept), started by `under`. */
function run(file: string, vars: Record<string, string>, under: string[] = []) {
  const env: Record<string, string | undefined> = { ...process.env };
  for (const k of ["SAGEBRUSH_ENGINE", "SAGEBRUSH_ADDON", "SAGEBRUSH_ADDON_SHA256", "SAGEBRUSH_NATIVE_WHY"]) delete env[k];
  Object.assign(env, vars);
  const args = file.endsWith(".sage") ? ["--sage", file] : [file];
  const [command, ...rest] = [...under, process.execPath, CLI, ...args];
  const r = spawnSync(command, rest, { env, encoding: "utf8", timeout: 120000 });
  return { out: r.stdout, err: r.stderr, status: r.status };
}
const diagnostics = (err: string) => err.split("\n").filter((l) => l.startsWith("sagebrush: the native engine is not used")).length;

test("native select: with no addon and no choice, wasm, and nothing said", () => {
  const r = run(INFO, {});
  assert.equal(r.out.trim(), "wasm | no native engine is installed");
  assert.equal(diagnostics(r.err), 0);
});

test("native select: SAGEBRUSH_ENGINE=wasm never looks at the addon (a path that isn't there: no diagnostic)", () => {
  const r = run(INFO, { SAGEBRUSH_ENGINE: "wasm", SAGEBRUSH_ADDON: join(dir, "no-such.node"), SAGEBRUSH_ADDON_SHA256: "0".repeat(64) });
  assert.equal(r.out.trim(), "wasm | SAGEBRUSH_ENGINE=wasm");
  assert.equal(diagnostics(r.err), 0, r.err);
});

test("native select: an addon that doesn't verify falls back to wasm with exactly one diagnostic", () => {
  const fake = join(dir, "fake.node");
  writeFileSync(fake, "not an addon");
  const r = run(CALL, { SAGEBRUSH_ADDON: fake, SAGEBRUSH_ADDON_SHA256: "0".repeat(64) });
  assert.equal(r.status, 0, r.err);
  assert.equal(diagnostics(r.err), 1, r.err);
  const info = run(INFO, { SAGEBRUSH_ADDON: fake, SAGEBRUSH_ADDON_SHA256: "0".repeat(64) });
  assert.match(info.out, /^wasm \| /);
});

test("native select: SAGEBRUSH_ENGINE=native with no addon, or one that doesn't verify, fails the engine call in words", () => {
  const cases: Record<string, string>[] = [{ SAGEBRUSH_ENGINE: "native" }, { SAGEBRUSH_ENGINE: "native", SAGEBRUSH_ADDON: join(dir, "no-such.node"), SAGEBRUSH_ADDON_SHA256: "0".repeat(64) }];
  for (const vars of cases) {
    const r = run(CALL, vars);
    assert.notEqual(r.status, 0, `refused: ${JSON.stringify(vars)}`);
    assert.match(r.out + r.err, /SAGEBRUSH_ENGINE=native, but /, r.err.slice(-400));
  }
});

test("native select: SAGEBRUSH_ENGINE set to anything else is refused in words", () => {
  const r = run(CALL, { SAGEBRUSH_ENGINE: "fast" });
  assert.notEqual(r.status, 0);
  assert.match(r.out + r.err, /SAGEBRUSH_ENGINE is "fast", not native or wasm/);
});

test("native select: a verified addon selects native, and the engine's answers are the same", { skip: !process.env.SAGEBRUSH_ADDON || !process.env.SAGEBRUSH_ADDON_SHA256 }, () => {
  const vars = { SAGEBRUSH_ADDON: process.env.SAGEBRUSH_ADDON!, SAGEBRUSH_ADDON_SHA256: process.env.SAGEBRUSH_ADDON_SHA256! };
  assert.equal(run(INFO, vars).out.trim(), "native | a verified native engine");
  const native = run(CALL, { ...vars, SAGEBRUSH_ENGINE: "native" });
  const wasm = run(CALL, { SAGEBRUSH_ENGINE: "wasm" });
  assert.equal(native.status, 0, native.err);
  assert.equal(native.out, wasm.out);
});

// #25443: the session's own memory (a fresh one's few hundred MB) counted against the engine's share, and under a
// limit of 3 GB every native call was refused, (x + 1)*3 too.  The limit here is a real one on the process's data
// (prlimit --data), which the engine reads as it reads a container's.
const PRLIMIT = process.platform === "linux" && spawnSync("prlimit", ["--version"]).status === 0;
test("native select: small calls work in a session limited to 3 GB, and to 4 GB, on both engines", { skip: !PRLIMIT || !process.env.SAGEBRUSH_ADDON || !process.env.SAGEBRUSH_ADDON_SHA256 }, () => {
  const file = join(dir, "small.sage");
  writeFileSync(file, "import resource, sagebrush\nprint(resource.getrlimit(resource.RLIMIT_DATA)[0], sagebrush.engine_info()['backend'])\n" +
    "R.<x> = ZZ[]\nprint((x + 1)*3)\nprint(factor(2^64 + 1))\nprint((x^4 - 1).factor())\n");
  const native = { SAGEBRUSH_ENGINE: "native", SAGEBRUSH_ADDON: process.env.SAGEBRUSH_ADDON!, SAGEBRUSH_ADDON_SHA256: process.env.SAGEBRUSH_ADDON_SHA256! };
  for (const vars of [native, { SAGEBRUSH_ENGINE: "wasm" }]) {
    for (const limit of [3e9, 4e9]) {
      const r = run(file, vars, ["prlimit", `--data=${limit}`]);
      assert.equal(r.out, `${limit} ${vars.SAGEBRUSH_ENGINE}\n3*x + 3\n274177 * 67280421310721\n(x - 1) * (x + 1) * (x^2 + 1)\n`, r.err.slice(-600));
    }
  }
});

// The launcher's reason for not setting an addon (SAGEBRUSH_NATIVE_WHY: packages/sagebrush's per-platform choice):
// shown in engine_info's why and in the forced-native refusal, its first line only, at most 120 characters, never
// parsed; ignored when an addon is set.
test("native select: SAGEBRUSH_NATIVE_WHY says why no addon was set, its first line, at most 120 characters", () => {
  const r = run(INFO, { SAGEBRUSH_NATIVE_WHY: "glibc 2.12 is older than the addon's 2.17\nsecond line" });
  assert.equal(r.out.trim(), "wasm | no native engine is installed (glibc 2.12 is older than the addon's 2.17)");
  assert.equal(diagnostics(r.err), 0);
  const long = run(INFO, { SAGEBRUSH_NATIVE_WHY: "x".repeat(300) });
  assert.equal(long.out.trim(), `wasm | no native engine is installed (${"x".repeat(120)})`);
  const blank = run(INFO, { SAGEBRUSH_NATIVE_WHY: "  \n" });
  assert.equal(blank.out.trim(), "wasm | no native engine is installed", "nothing said: unchanged");
  const forced = run(CALL, { SAGEBRUSH_ENGINE: "native", SAGEBRUSH_NATIVE_WHY: "musl libc: no native package" });
  assert.notEqual(forced.status, 0);
  assert.match(forced.out + forced.err, /SAGEBRUSH_ENGINE=native, but no native engine is installed \(musl libc: no native package\)/);
  // (an addon set: the reason isn't consulted; its own outcome is what is said)
  const fake = join(dir, "fake2.node");
  writeFileSync(fake, "not an addon");
  const withAddon = run(INFO, { SAGEBRUSH_ADDON: fake, SAGEBRUSH_ADDON_SHA256: "0".repeat(64), SAGEBRUSH_NATIVE_WHY: "should not show" });
  assert.doesNotMatch(withAddon.out, /should not show/);
});

// A verified addon whose init refuses (here, claimed earlier in the same process by a preload, so the CLI's own init
// is refused already_claimed): the session falls back to wasm with its one diagnostic, and the capacity module's
// engine domain is still the wasm engine's: the native domain is set only once the addon is in force.
test("native select: a verified addon whose init refuses falls back to wasm, the memory domain still wasm's", { skip: !process.env.SAGEBRUSH_ADDON || !process.env.SAGEBRUSH_ADDON_SHA256 }, () => {
  const preload = join(dir, "claim.cjs");
  writeFileSync(preload, `const m = { exports: {} }; process.dlopen(m, ${JSON.stringify(process.env.SAGEBRUSH_ADDON)}); const w = new Uint32Array(new SharedArrayBuffer(16), 0, 4); w[0] = 1; w[1] = 0xffffffff; w[2] = 0xffffffff; m.exports.init(w, 1);\n`);
  const probe = join(dir, "domain.py");
  writeFileSync(probe, "import sagebrush, _capacity\ni = sagebrush.engine_info()\nprint(i['backend'], '|', _capacity._engine_domain())\n");
  const r = run(probe, { SAGEBRUSH_ADDON: process.env.SAGEBRUSH_ADDON!, SAGEBRUSH_ADDON_SHA256: process.env.SAGEBRUSH_ADDON_SHA256!, NODE_OPTIONS: `--require ${preload}` });
  assert.equal(r.status, 0, r.err);
  assert.equal(r.out.trim(), "wasm | wasm-engine");
  assert.equal(diagnostics(r.err), 1, r.err);
  assert.match(r.err, /already_claimed/);
});
