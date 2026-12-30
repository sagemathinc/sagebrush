import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";

// The backend's choice (src/runtime/engine.ts, design N1 r3 "How the runtime picks"), through the CLI, once per
// process from its environment:
// - a verified addon (SAGEBRUSH_ADDON + SAGEBRUSH_ADDON_SHA256) selects native;
// - SAGEBRUSH_ENGINE=native with no addon fails every engine call in words, never a silent switch;
// - on a computer, no addon, or one that doesn't verify, fails every engine call in words too: never wasm in its place;
//   but for a confined run whose runner forbids native code, which says that it is on wasm;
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

test("native select: with no addon and no choice, an engine call is an error that says so, and Python itself runs", () => {
  const r = run(INFO, {});
  assert.equal(r.out.trim(), "none | no native engine is installed (SAGEBRUSH_ADDON is not set)");
  const c = run(CALL, {});
  assert.notEqual(c.status, 0);
  assert.match(c.err, /Sagebrush can't compute here: no native engine is installed \(SAGEBRUSH_ADDON is not set\)\. \(With SAGEBRUSH_ENGINE=wasm set it runs on WebAssembly, which is slower\.\)/);
  const mp = join(dir, "mp.py");
  writeFileSync(mp, "import mpmath\nmpmath.mp.dps = 50\nprint(mpmath.exp(1))\n");
  const m = run(mp, {});
  assert.notEqual(m.status, 0, "the multiprecision core neither");
  assert.match(m.err, /^RuntimeError: Sagebrush can't compute here: /m);
  assert.doesNotMatch(c.err + m.err, /internal error|\.js:/, "in words, nothing of the inside");
  assert.equal(run(mp, { SAGEBRUSH_ENGINE: "wasm" }).out, "2.7182818284590452353602874713526624977572470937\n");
});

test("native select: SAGEBRUSH_ENGINE=wasm never looks at the addon (a path that isn't there: no diagnostic)", () => {
  const r = run(INFO, { SAGEBRUSH_ENGINE: "wasm", SAGEBRUSH_ADDON: join(dir, "no-such.node"), SAGEBRUSH_ADDON_SHA256: "0".repeat(64) });
  assert.equal(r.out.trim(), "wasm | SAGEBRUSH_ENGINE=wasm");
  assert.equal(diagnostics(r.err), 0, r.err);
});

test("native select: an addon that doesn't verify is an error in words, never wasm", () => {
  const fake = join(dir, "fake.node");
  writeFileSync(fake, "not an addon");
  const r = run(CALL, { SAGEBRUSH_ADDON: fake, SAGEBRUSH_ADDON_SHA256: "0".repeat(64) });
  assert.notEqual(r.status, 0);
  assert.match(r.err, /Sagebrush can't compute here: the native engine's sha256 does not match the manifest\. /);
  // (its bytes right, and not a library: the system's own words)
  const sum = createHash("sha256").update("not an addon").digest("hex");
  assert.match(run(INFO, { SAGEBRUSH_ADDON: fake, SAGEBRUSH_ADDON_SHA256: sum }).out, /^none \| the native engine could not be loaded \(.+\)\n$/);
});

test("native select: a confined run where native code is forbidden runs on wasm and says so; not confined, it is the error", () => {
  const nb = join(dir, "c.ipynb");
  const cell = (source: string) => ({ cell_type: "code", metadata: {}, execution_count: null, outputs: [], source });
  writeFileSync(nb, JSON.stringify({ nbformat: 4, nbformat_minor: 4, metadata: {}, cells: [cell("import sagebrush, sagebrush.ap\nprint(sagebrush.engine_info())")] }));
  // (dlopen refused as Node's --permission refuses it)
  const pre = join(dir, "forbid.cjs");
  writeFileSync(pre, `process.dlopen = () => { throw Object.assign(new Error("Cannot load native addon because loading addons is disabled."), { code: "ERR_DLOPEN_DISABLED" }); };\n`);
  const fake = join(dir, "forbidden.node");
  writeFileSync(fake, "never read as a library");
  const env = { ...process.env, SAGEBRUSH_ENGINE: "", SAGEBRUSH_ADDON: fake, SAGEBRUSH_ADDON_SHA256: createHash("sha256").update("never read as a library").digest("hex"), NODE_OPTIONS: `--require ${pre}` };
  const go = (...more: string[]) => { const r = spawnSync(process.execPath, [CLI, "notebook", "run", nb, "--json", ...more], { env, encoding: "utf8", timeout: 120000 }); return r.stdout + r.stderr; };
  assert.match(go("--confine", dir), /'backend': 'wasm', 'why': 'a confined run, and native code may not be loaded here'/);
  assert.match(go(), /'backend': 'none', 'why': 'native code may not be loaded here'/);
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
  writeFileSync(file, "import _capacity, sagebrush\nprint(_capacity.engine_total()[\"bytes\"], sagebrush.engine_info()['backend'])\n" +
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
  assert.equal(r.out.trim(), "none | no native engine is installed (glibc 2.12 is older than the addon's 2.17)");
  assert.equal(diagnostics(r.err), 0);
  const long = run(INFO, { SAGEBRUSH_NATIVE_WHY: "x".repeat(300) });
  assert.equal(long.out.trim(), `none | no native engine is installed (${"x".repeat(120)})`);
  const blank = run(INFO, { SAGEBRUSH_NATIVE_WHY: "  \n" });
  assert.equal(blank.out.trim(), "none | no native engine is installed (SAGEBRUSH_ADDON is not set)", "nothing said");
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
// is refused already_claimed): an error in words, and the capacity module's engine domain is still the wasm engine's:
// the native domain is set only once the addon is in force.
test("native select: a verified addon whose init refuses is an error in words, the memory domain still wasm's", { skip: !process.env.SAGEBRUSH_ADDON || !process.env.SAGEBRUSH_ADDON_SHA256 }, () => {
  const preload = join(dir, "claim.cjs");
  writeFileSync(preload, `const m = { exports: {} }; process.dlopen(m, ${JSON.stringify(process.env.SAGEBRUSH_ADDON)}); const w = new Uint32Array(new SharedArrayBuffer(16), 0, 4); w[0] = 1; w[1] = 0xffffffff; w[2] = 0xffffffff; m.exports.init(w, 1);\n`);
  const probe = join(dir, "domain.py");
  writeFileSync(probe, "import sagebrush, _capacity\ni = sagebrush.engine_info()\nprint(i['backend'], '|', _capacity._engine_domain())\n");
  const r = run(probe, { SAGEBRUSH_ADDON: process.env.SAGEBRUSH_ADDON!, SAGEBRUSH_ADDON_SHA256: process.env.SAGEBRUSH_ADDON_SHA256!, NODE_OPTIONS: `--require ${preload}` });
  assert.equal(r.status, 0, r.err);
  assert.equal(r.out.trim(), "none | wasm-engine");
  assert.match(run(CALL, { SAGEBRUSH_ADDON: process.env.SAGEBRUSH_ADDON!, SAGEBRUSH_ADDON_SHA256: process.env.SAGEBRUSH_ADDON_SHA256!, NODE_OPTIONS: `--require ${preload}` }).err, /can't compute here: the native engine could not start \(already_claimed/);
});

test("native select: a program that carries its engine takes that one, whatever the environment names", { skip: !process.env.SAGEBRUSH_ADDON || !process.env.SAGEBRUSH_ADDON_SHA256 }, () => {
  const other = join(dir, "other.node");
  writeFileSync(other, "another one");
  const sum = createHash("sha256").update("another one").digest("hex");
  const carry = (sha256: string) => {
    const f = join(dir, `carry-${sha256.slice(0, 6)}.cjs`);
    writeFileSync(f, `globalThis.__SAGEBRUSH_ADDON_PIN__ = { ${JSON.stringify(`${process.platform}-${process.arch}${process.platform === "linux" ? "-gnu" : ""}`)}: { sha256: ${JSON.stringify(sha256)} } };
globalThis.__SAGEBRUSH_ADDON_BYTES__ = () => require("node:fs").readFileSync(${JSON.stringify(process.env.SAGEBRUSH_ADDON)});\n`);
    return { NODE_OPTIONS: `--require ${f}` };
  };
  const env = { SAGEBRUSH_ADDON: other, SAGEBRUSH_ADDON_SHA256: sum };
  assert.equal(run(INFO, { ...env, ...carry(process.env.SAGEBRUSH_ADDON_SHA256!) }).out.trim(), "native | a verified native engine");
  assert.match(run(INFO, { SAGEBRUSH_ADDON: process.env.SAGEBRUSH_ADDON!, SAGEBRUSH_ADDON_SHA256: process.env.SAGEBRUSH_ADDON_SHA256!, ...carry(sum) }).out, /^none \| the native engine in this program isn't the one it was built with/);
});

// `sagebrush --engines`: every compiled part, each asked.
test("native select: --engines says what each part runs on", () => {
  const parts = (vars: Record<string, string>) => {
    const env: Record<string, string | undefined> = { ...process.env };
    for (const k of ["SAGEBRUSH_ENGINE", "SAGEBRUSH_ADDON", "SAGEBRUSH_ADDON_SHA256"]) delete env[k];
    const r = spawnSync(process.execPath, [CLI, "--engines", "--json"], { env: { ...env, ...vars }, encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stderr);
    return Object.fromEntries(JSON.parse(r.stdout).parts.map((p: any) => [p.part, p]));
  };
  const wasm = parts({ SAGEBRUSH_ENGINE: "wasm" });
  assert.ok(Object.keys(wasm).some((k) => k.startsWith("algos-")));
  assert.ok(Object.values(wasm).every((p: any) => p.runs === "wasm"), JSON.stringify(wasm));
  assert.deepEqual([wasm.engine.threads, wasm.engine.worked], [1, 1]);
  const off = parts({ SAGEBRUSH_ENGINE: "wasm", SAGEBRUSH_NO_WASM: "1" });
  assert.deepEqual(["kernels", "geev", "nd", "skltree"].map((k) => off[k].runs), ["js", "js", "js", "none"], "a part that doesn't run as WebAssembly says so");
  const none = parts({});
  assert.deepEqual([none.engine.runs, none.mp.runs], ["none", "none"]);
  assert.match(none.engine.why, /no native engine is installed/);
  if (process.env.SAGEBRUSH_ADDON) {
    const native = parts({ SAGEBRUSH_ADDON: process.env.SAGEBRUSH_ADDON!, SAGEBRUSH_ADDON_SHA256: process.env.SAGEBRUSH_ADDON_SHA256! });
    assert.deepEqual([native.engine.runs, native.mp.runs], ["native", "native"]);
    if (availableParallelism() > 1) assert.equal(native.engine.worked, 2, JSON.stringify(native.engine));
  }
});
