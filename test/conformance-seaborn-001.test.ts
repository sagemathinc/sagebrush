import test from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

const root = join(__dirname, "..", "..");
const dir = join(root, "test", "conformance", "seaborn-001");
const read = (name: string) => JSON.parse(readFileSync(join(dir, name), "utf8"));
const sha = (name: string) => createHash("sha256").update(readFileSync(join(dir, name))).digest("hex");
function equal(got: any, want: any): boolean {
  if (got && want && Object.keys(got).length === 1 && Object.keys(want).length === 1 && typeof got.float64 === "string" && typeof want.float64 === "string") {
    if (got.float64 === want.float64) return true;
    if (!/^[a-f0-9]{16}$/.test(got.float64) || !/^[a-f0-9]{16}$/.test(want.float64)) return false;
    const a = Buffer.from(got.float64, "hex").readDoubleBE(), b = Buffer.from(want.float64, "hex").readDoubleBE();
    // A zero on either side (identical bits returned above) is exact, signed: 1e-15 is not a recorded -0.0.
    if (!Number.isFinite(a) || !Number.isFinite(b) || a === 0 || b === 0) return false;
    return Math.abs(a - b) <= 1e-12 * Math.max(1, Math.abs(b));
  }
  if (Array.isArray(got) || Array.isArray(want)) return Array.isArray(got) && Array.isArray(want) && got.length === want.length && got.every((x, i) => equal(x, want[i]));
  if (got && want && typeof got === "object" && typeof want === "object") {
    const keys = Object.keys(want);
    return isDeepStrictEqual(Object.keys(got).sort(), [...keys].sort()) && keys.every(k => equal(got[k], want[k]));
  }
  return Object.is(got, want);
}
function check(got: any, want: any, known?: { reason: string; observed: any }): "match" | "KNOWN" {
  // #3921: the Legend is observed before (and apart from) the artist data, so a case whose artist observation is
  // KNOWN still compares its legend with seaborn's; no KNOWN entry covers a legend that differs.
  if ("legend" in got && "legend" in want) assert.ok(equal(got.legend, want.legend), "legend differs from seaborn's");
  if (equal(got, want)) return "match";
  assert.ok(known, "unmarked mismatch");
  // A pinned observation replays under the same float tolerance as the reference check (#3936).
  assert.ok(equal(got, known.observed), "KNOWN drift; replay the real reference before updating");
  return "KNOWN";
}
const number = (x: number) => { const b = Buffer.alloc(8); b.writeDoubleBE(x); return { float64: b.toString("hex") }; };
test("seaborn 001 matcher: values, counts, structure, warnings and KNOWN controls", () => {
  assert.ok(equal(number(1), number(1 + 1e-14)));
  assert.ok(equal(number(-0), number(-0)));
  for (const [a, b] of [[number(1.01), number(1)], [number(0), number(-0)], [number(-0), number(0)], [number(1e-15), number(-0)], [number(-1e-15), number(0)], [number(-0), number(1e-300)], [number(0), number(-5e-324)], [number(Infinity), number(3)], [[1], [1, 2]], [{ counts: [3] }, { counts: [4] }], [{ warnings: [] }, { warnings: ["warning"] }]]) assert.ok(!equal(a, b));
  // #3921: legend_labels reads the Axes' labelled handles even when no Legend exists, so the Legend itself is observed.
  const shown = { visible: true, title: "", labels: ["a", "b"] };
  const drawn = { id: "c", legend: shown, value: { legend_labels: ["a", "b"] } };
  assert.ok(!equal({ ...drawn, legend: null }, drawn), "a missing legend is a mismatch");
  assert.ok(!equal({ ...drawn, legend: shown }, { ...drawn, legend: null }), "an extra legend is a mismatch");
  assert.ok(!equal({ ...drawn, legend: { ...shown, labels: ["a"] } }, drawn));
  assert.ok(!equal({ ...drawn, legend: { ...shown, labels: ["b", "a"] } }, drawn));
  assert.ok(!equal({ ...drawn, legend: { ...shown, title: "hue" } }, drawn));
  assert.ok(!equal({ ...drawn, legend: { ...shown, visible: false } }, drawn), "a hidden legend is a mismatch");
  // The artist observation fails (as Axes.lines does today) and the legend is missing: KNOWN pins the artist gap only.
  const gap = { id: "c", error: { class: "AttributeError", message: "lines", phase: "observation" }, legend: shown };
  assert.equal(check(gap, drawn, { reason: "gap", observed: gap }), "KNOWN");
  const lost = { ...gap, legend: null };
  assert.throws(() => check(lost, drawn, { reason: "gap", observed: gap }), /legend differs/);
  assert.throws(() => check(lost, drawn, { reason: "gap", observed: lost }), /legend differs/, "a KNOWN entry cannot pin a missing legend");
  const golden = read("golden.json"), scatter = golden.cases.find((c: any) => c.id === "SNS-scatter-016");
  assert.deepEqual(scatter.legend, shown, "the reference records seaborn's hue legend");
  assert.ok(golden.cases.every((c: any) => ("error" in c) !== ("legend" in c)), "every reference observation records its Legend or null");
  const want = { id: "control", value: [number(1)] }, wrong = { id: "control", value: [number(2)] };
  assert.throws(() => check(wrong, want), /unmarked mismatch/);
  const known = { reason: "control", observed: wrong };
  assert.equal(check(wrong, want, known), "KNOWN");
  assert.throws(() => check({ ...wrong, value: [number(3)] }, want, known), /KNOWN drift/);
  assert.equal(check({ ...wrong, value: [number(2 * (1 + 2 ** -52))] }, want, known), "KNOWN", "one-ULP drift of a pin is within tolerance");
  assert.throws(() => check({ ...wrong, warnings: ["warning"] }, want, known), /KNOWN drift/);
  assert.equal(check(want, want, known), "match", "a corrected observation goes green");
});

test("seaborn 001 driver: its path-patch observation runs on Sagebrush's matplotlib (an arrow)", () => {
  // The corpus run stops at Axes.lines before any patch, so call the driver's patch() directly: Sagebrush's Path has
  // no transformed() (#8217's review). An arrow is drawn in transData, so its data-coordinate path is its raw vertices.
  const program = "import sys, json\nns = {'__name__': 'seaborn_driver'}\nexec(open(sys.argv[1]).read(), ns)\n" +
    "import matplotlib.pyplot as plt\nfig, ax = plt.subplots()\na = ax.arrow(0, 0, 1, 0, width=0.1)\n" +
    "print(json.dumps({'observed': ns['patch'](a, ax), 'raw': ns['nested'](a.get_path().vertices)}))\n";
  const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "-c", program, join(dir, "driver.py")], { cwd: root, encoding: "utf8", timeout: 120000 });
  assert.ifError(r.error); assert.equal(r.status, 0, r.stderr);
  const { observed, raw } = JSON.parse(r.stdout.trim().split("\n").pop()!);
  assert.deepEqual(Object.keys(observed).sort(), ["codes", "path"]);
  assert.deepEqual(observed.codes, [1, 2, 2, 2, 2, 2, 2, 79], "MOVETO, six LINETOs, CLOSEPOLY");
  assert.equal(observed.path.length, 8); assert.deepEqual(observed.path, raw);
});

test("seaborn 0.13.2: 100 real-reference artist-data observations", { timeout: 180000 }, async t => {
  const input = read("cases.json"), golden = read("golden.json"), known = read("KNOWN.json"), provenance = read("provenance.json"), pins = read("pins.json");
  for (const file of ["cases.json", "driver.py", "pins.json", "record.py", "golden.json"]) assert.equal(sha(file), provenance[file], `${file} changed without a reviewed recording`);
  assert.equal(input.format, 1); assert.equal(golden.format, 1); assert.equal(known.format, 1);
  assert.equal(pins.reference_release.version, "0.13.2");
  assert.equal(golden.oracle.system, "seaborn"); assert.equal(golden.oracle.version, "0.13.2");
  assert.equal(golden.oracle.python, "3.14.10"); assert.equal(golden.oracle.numpy, "2.5.1");
  assert.equal(golden.oracle.matplotlib, "3.11.1"); assert.equal(golden.oracle.pandas, "3.1.0"); assert.equal(golden.oracle.scipy, "1.18.0");
  assert.equal(golden.oracle.cases_sha256, sha("cases.json")); assert.equal(golden.oracle.driver_sha256, sha("driver.py")); assert.equal(golden.oracle.pins_sha256, sha("pins.json"));
  assert.equal(input.cases.length, 100);
  // A path patch is observed in data coordinates with its codes (#3922): raw vertices alone let a moved box or a changed close command pass.
  const paths = golden.cases.flatMap((c: any) => (c.value?.patches ?? []).filter((p: any) => !("rectangle" in p)));
  assert.ok(paths.length > 0, "no path patches recorded");
  for (const p of paths) {
    assert.deepEqual(Object.keys(p).sort(), ["codes", "path"]);
    assert.ok(p.codes === null || (Array.isArray(p.codes) && p.codes.length === p.path.length && p.codes.every((k: any) => Number.isInteger(k))), "path codes recorded per vertex (null: a path without codes)");
  }
  const box = golden.cases.find((c: any) => c.id === "SNS-box-000").value.patches[0];
  assert.deepEqual(box.codes, [1, 2, 2, 2, 2, 79], "first box: MOVETO, LINETOs, CLOSEPOLY");
  assert.deepEqual(box.path[0].map((x: any) => Buffer.from(x.float64, "hex").readDoubleBE()), [-0.4, 1], "first box corner in data coordinates");
  const moved = { ...box, path: box.path.map(([x, y]: any) => [number(Buffer.from(x.float64, "hex").readDoubleBE() + 1), y]) };
  assert.ok(!equal(moved, box), "a box moved by one x unit is a mismatch");
  assert.ok(!equal({ ...box, codes: [1, 2, 2, 2, 2, 2] }, box), "a close command replaced by a line segment is a mismatch");
  const ids = input.cases.map((c: any) => c.id);
  assert.equal(new Set(ids).size, 100); assert.equal(new Set(input.cases.map((c: any) => c.setup)).size, 100, "duplicate input programs"); assert.deepEqual(golden.cases.map((c: any) => c.id), ids);
  for (const [id, entry] of Object.entries(known.cases) as [string, any][]) {
    assert.ok(ids.includes(id)); assert.equal(entry.observed.id, id); assert.ok(entry.reason.length > 0 && entry.reason.length < 500);
    assert.ok(!equal(entry.observed, golden.cases[ids.indexOf(id)]), "KNOWN duplicates reference");
  }
  const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), join(dir, "driver.py"), join(dir, "cases.json")], { cwd: root, encoding: "utf8", timeout: 120000, maxBuffer: 16 * 1024 * 1024 });
  assert.ifError(r.error); assert.equal(r.status, 0, r.stderr);
  const actual = JSON.parse(r.stdout); assert.equal(actual.format, 1); assert.deepEqual(actual.cases.map((c: any) => c.id), ids);
  let matches = 0, pinned = 0, fixed = 0, bitwise = 0;
  for (let i = 0; i < ids.length; i++) await t.test(ids[i], () => {
    const entry = known.cases[ids[i]], got = actual.cases[i], want = golden.cases[i];
    if (check(got, want, entry) === "KNOWN") { pinned++; t.diagnostic(`KNOWN ${ids[i]}: ${entry.reason}`); }
    else { matches++; if (isDeepStrictEqual(got, want)) bitwise++; if (entry) { fixed++; t.diagnostic(`FIXED ${ids[i]}: remove its annotation`); } }
  });
  t.diagnostic(`seaborn: ${matches} matches (${bitwise} bitwise), ${pinned} KNOWN, ${fixed} newly conforming`);
});

test("seaborn 001 recorder: pin validation survives -O and PYTHONOPTIMIZE (#3910)", () => {
  const tmp = mkdtempSync(join(tmpdir(), "seaborn-record-"));
  try {
    const golden = read("golden.json");
    // A stand-in reference that prints a recording; it refuses to run if PYTHONOPTIMIZE reaches it.
    // It finds its recording through "$0", so the temporary path is never spliced into the shell text.
    const fake = (name: string, output: any) => {
      writeFileSync(join(tmp, name + ".json"), JSON.stringify(output));
      writeFileSync(join(tmp, name), `#!/bin/sh\n[ -n "$PYTHONOPTIMIZE" ] && { echo PYTHONOPTIMIZE reached the reference >&2; exit 3; }\nexec cat "$0.json"\n`);
      chmodSync(join(tmp, name), 0o755);
      return join(tmp, name);
    };
    // -I would ignore PYTHONOPTIMIZE, so the environment rows isolate with -s -P instead and drop PYTHONPATH/PYTHONHOME.
    const python3 = (flags: string[], extraEnv: Record<string, string>, args: string[]) => {
      const env: Record<string, string | undefined> = { ...process.env, ...extraEnv };
      for (const k of ["PYTHONOPTIMIZE", "PYTHONPATH", "PYTHONHOME"]) if (!(k in extraEnv)) delete env[k];
      const isolate = "PYTHONOPTIMIZE" in extraEnv ? ["-s", "-P"] : ["-I"];
      const r = spawnSync("python3", [...isolate, ...flags, ...args], { encoding: "utf8", timeout: 60000, env });
      assert.ifError(r.error);
      return r;
    };
    const record = (python: string, flags: string[], extraEnv: Record<string, string>) => {
      const out = mkdtempSync(join(tmp, "out-"));
      return { r: python3(flags, extraEnv, [join(dir, "record.py"), "--python", python, "--output-dir", out]), out };
    };
    const modes: [string[], Record<string, string>, string][] = [[[], {}, "0"], [["-O"], {}, "1"], [["-OO"], {}, "2"], [[], { PYTHONOPTIMIZE: "1" }, "1"], [[], { PYTHONOPTIMIZE: "2" }, "2"]];
    for (const [flags, env, level] of modes) assert.equal(python3(flags, env, ["-c", "import sys; print(sys.flags.optimize)"]).stdout.trim(), level, `recorder optimization level for ${flags} ${JSON.stringify(env)}`);
    const mutate = (f: (d: any) => void) => { const d = structuredClone(golden); f(d); return d; };
    const wrong: [string, any, RegExp][] = [
      ["python", mutate(d => { d.oracle.python = "3.14.4"; }), /CPython pin mismatch/],
      ["seaborn", mutate(d => { d.oracle.version = "0.13.1"; }), /seaborn pin mismatch/],
      ["numpy", mutate(d => { d.oracle.numpy = "2.4.0"; }), /numpy pin mismatch/],
      ["ids", mutate(d => { d.cases[0].id = "renamed"; }), /case ids mismatch/],
      ["driver", mutate(d => { d.oracle.driver_sha256 = "0".repeat(64); }), /driver\.py changed/],
      ["validation-without-error", mutate(d => { delete d.cases.find((c: any) => c.id === "SNS-invalid-000").error; }), /error-group mismatch/],
      ["plot-with-error", mutate(d => { d.cases.find((c: any) => c.id === "SNS-scatter-000").error = "ValueError"; }), /error-group mismatch/],
    ];
    for (const [name, output, message] of wrong) {
      const python = fake(name, output);
      for (const [flags, env] of modes) {
        const { r, out } = record(python, flags, env);
        assert.notEqual(r.status, 0, `${name} ${flags} ${JSON.stringify(env)} must be rejected`);
        assert.match(r.stderr, message);
        assert.deepEqual(readdirSync(out), [], "a rejected recording changes no artifacts");
      }
    }
    // Control: the stand-in replaying the reviewed golden is accepted in every mode, PYTHONOPTIMIZE never reaches it,
    // and the recorder reproduces the reviewed provenance byte for byte.
    const good = fake("good", golden);
    for (const [flags, env] of modes) {
      const { r, out } = record(good, flags, env);
      assert.equal(r.status, 0, r.stderr);
      assert.deepEqual(readdirSync(out).sort(), ["golden.json", "provenance.json"]);
      assert.deepEqual(JSON.parse(readFileSync(join(out, "provenance.json"), "utf8")), { ...read("provenance.json"), "golden.json": createHash("sha256").update(readFileSync(join(out, "golden.json"))).digest("hex") });
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
