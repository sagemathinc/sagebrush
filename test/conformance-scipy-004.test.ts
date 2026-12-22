import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { isDeepStrictEqual } from "node:util";

type Tolerance = { path: string; rtol: number; atol: number; reason: string };
type Case = { id: string; family: string; setup: string; expr: string; observe: string; tolerances: Tolerance[] };
type Known = { area: string; work_item: string; classification: "capability"; reason: string; observed: any };
const root = join(__dirname, "../../test/conformance/scipy-004");
const read = (name: string) => JSON.parse(readFileSync(join(root, name), "utf8"));
const cases: Case[] = read("cases.json");
const expected: any[] = read("expected.json");
const known: Record<string, Known> = read("KNOWN.json");
const provenance = read("provenance.json");

function match(got: any, want: any, tolerances: Tolerance[], path = ""): void {
  if (want && got && want.kind === "float" && got.kind === "float") {
    assert.deepEqual(Object.keys(got).sort(), Object.keys(want).sort(), path);
    assert.equal(got.type, want.type, path + " type");
    if (got.bits === want.bits) return;
    assert.match(got.bits, /^[0-9a-f]{16}$/, path);
    assert.match(want.bits, /^[0-9a-f]{16}$/, path);
    const x = Buffer.from(got.bits, "hex").readDoubleBE();
    const y = Buffer.from(want.bits, "hex").readDoubleBE();
    // Zero signs and nonfinite classes are contracts, never approximate metadata.
    if (!Number.isFinite(x) || !Number.isFinite(y) || (x === 0 && y === 0))
      assert.equal(got.bits, want.bits, path);
    const tol = tolerances.find(t => path === t.path || path.startsWith(t.path + "."));
    assert.ok(tol, path + " has no numeric tolerance");
    assert.ok(Math.abs(x - y) <= tol.atol + tol.rtol * Math.abs(y), `${path}: ${x} vs ${y}`);
    return;
  }
  if (Array.isArray(want)) {
    assert.ok(Array.isArray(got), path);
    assert.equal(got.length, want.length, path + " length");
    want.forEach((v, i) => match(got[i], v, tolerances, path + "." + i));
  } else if (want !== null && typeof want === "object") {
    assert.ok(got !== null && typeof got === "object" && !Array.isArray(got), path);
    assert.deepEqual(Object.keys(got).sort(), Object.keys(want).sort(), path);
    for (const key of Object.keys(want)) match(got[key], want[key], tolerances, path ? path + "." + key : key);
  } else assert.equal(got, want, path);
}

function agrees(got: any, want: any, tolerances: Tolerance[], path: string): boolean {
  try { match(got, want, tolerances, path); return true; } catch (e) {
    if (!(e instanceof assert.AssertionError)) throw e;
    return false;
  }
}

// Eigenvectors are unique only up to a unit phase (a sign when real), and roundoff
// can flip the observer's (real, imag) eigenvalue sort or its largest-entry phase
// anchor when two candidates tie (#4285). Before the ordinary comparison, reorder
// got's eigenpairs to want's eigenvalues and, for a column that equals want's
// column times one unit phase within that field's tolerance, take want's entries.
// Scaling, norms, dtype/shape and every other field still compare as before.
function alignEigensystem(row: any, want: any, tolerances: Tolerance[]): any {
  const g = row?.value, w = want?.value;
  if (g?.kind !== "eigensystem" || w?.kind !== "eigensystem") return row;
  const gv = g.eigenvalues?.values?.items, wv = w.eigenvalues?.values?.items;
  if (!Array.isArray(gv) || !Array.isArray(wv) || gv.length !== wv.length) return row;
  const n = wv.length, perm: number[] = [];
  for (let j = 0; j < n; j++) {
    const k = gv.findIndex((v: any, k: number) =>
      !perm.includes(k) && agrees(v, wv[j], tolerances, "value.eigenvalues.values.items." + j));
    if (k < 0) return row;
    perm.push(k);
  }
  const out = structuredClone(row), v = out.value;
  const names = ["left", "right"].filter(name => v[name] && w[name]);
  const columns = (field: any) => {
    const rows = field?.values?.items;
    return Array.isArray(rows) && rows.every((r: any) => Array.isArray(r?.items) && r.items.length === n) ? rows : null;
  };
  v.eigenvalues.values.items = perm.map(k => gv[k]);
  for (const name of names) {
    const norms = v[name + "_norms"]?.values?.items;
    if (Array.isArray(norms) && norms.length === n) v[name + "_norms"].values.items = perm.map(k => norms[k]);
    const rows = columns(v[name]);
    if (rows) for (const r of rows) r.items = perm.map((k: number) => r.items[k]);
  }
  const form = (e: any) => JSON.stringify(e, (key, value) => key === "bits" ? undefined : value);
  const part = (f: any) => f?.kind === "float" && /^[0-9a-f]{16}$/.test(f.bits) ? Buffer.from(f.bits, "hex").readDoubleBE() : NaN;
  const decode = (e: any) => e?.kind === "complex" ? [part(e.real), part(e.imag)] : [part(e), 0];
  for (const name of names) {
    const tol = tolerances.find(t => t.path === "value." + name + ".values");
    const rows = columns(v[name]), wrows = columns(w[name]);
    if (!tol || !rows || !wrows || rows.length !== wrows.length) continue;
    for (let j = 0; j < n; j++) {
      if (!rows.every((r: any, i: number) => form(r.items[j]) === form(wrows[i].items[j]))) continue;
      const x = rows.map((r: any) => decode(r.items[j])), y = wrows.map((r: any) => decode(r.items[j]));
      if (![...x, ...y].flat().every(Number.isFinite)) continue;
      // The unit phase u = p/|p| with p = sum conj(x_i) y_i best maps x onto y.
      let pr = 0, pi = 0;
      x.forEach(([a, b]: number[], i: number) => { pr += a * y[i][0] + b * y[i][1]; pi += a * y[i][1] - b * y[i][0]; });
      const m = Math.hypot(pr, pi);
      if (!(m > 0)) continue;
      const ur = pr / m, ui = pi / m;
      const close = (got: number, want: number) => Math.abs(got - want) <= tol.atol + tol.rtol * Math.abs(want);
      if (x.every(([a, b]: number[], i: number) => close(a * ur - b * ui, y[i][0]) && close(a * ui + b * ur, y[i][1])))
        rows.forEach((r: any, i: number) => { r.items[j] = structuredClone(wrows[i].items[j]); });
    }
  }
  return out;
}

const allowedPaths = new Set(["value", "value.items.0", "value.items.1.fields.root", "value.fields.root", "value.values",
  "value.items.0.values", "value.items.1", "value.items.1.values", "value.items.3.values",
  "value.eigenvalues.values", "value.left.values", "value.right.values", "value.left_norms.values", "value.right_norms.values"]);
function integrity(): void {
  assert.equal(provenance.reference, "SciPy");
  assert.equal(provenance.version, "1.18.1");
  assert.equal(provenance.numpy_version, "2.5.1");
  assert.equal(provenance.python_version, "3.14.10");
  assert.ok(cases.length > 0 && cases.length <= 60);
  assert.equal(provenance.case_count, cases.length);
  assert.equal(new Set(cases.map(c => c.id)).size, cases.length);
  assert.deepEqual(expected.map(row => row.id), cases.map(c => c.id));
  assert.deepEqual(Object.keys(provenance.sha256).sort(), ["cases.json", "expected.json", "observe.py", "record.py"]);
  for (const [name, hash] of Object.entries(provenance.sha256))
    assert.equal(createHash("sha256").update(readFileSync(join(root, name))).digest("hex"), hash, name);
  assert.equal(createHash("sha256").update(readFileSync(join(root, "KNOWN.json"))).digest("hex"), provenance.target.known_sha256);
  for (const c of cases) for (const t of c.tolerances) {
    assert.ok(allowedPaths.has(t.path), c.id + " tolerance path");
    assert.ok(t.reason.trim() && Number.isFinite(t.rtol) && t.rtol >= 0 && t.rtol <= 3e-6);
    assert.ok(Number.isFinite(t.atol) && t.atol >= 0 && t.atol <= 3e-7);
    // Root tolerances may never encompass count/status metadata.
    if (c.observe === "root" || c.observe === "root-counted") assert.equal(t.path, "value.fields.root");
    if (c.observe === "root-pair") assert.ok(["value.items.0", "value.items.1.fields.root"].includes(t.path));
  }
  for (const [id, entry] of Object.entries(known)) {
    const i = cases.findIndex(c => c.id === id);
    assert.ok(i >= 0 && entry.area === "numeric" && entry.work_item && entry.reason);
    assert.equal(entry.classification, "capability");
    assert.equal(entry.observed.id, id);
    assert.ok(!isDeepStrictEqual(entry.observed, expected[i]), "KNOWN must retain a differing observation");
  }
}
integrity();
test("scipy-004 immutable reference and capability snapshots", integrity);

// #4285: SciPy's eig(A.astype(complex)) for the conjugate case returns its pairs as
// [2j, 5.55e-17-2j], so the observer's sort and phase anchor give the golden's columns
// swapped and each rotated by -i or i. These controls are synthetic transforms of
// the goldens, not new reference observations.
test("scipy-004 eigenpairs compare up to column order and unit phase", () => {
  const bits = (x: number) => { const b = Buffer.alloc(8); b.writeDoubleBE(x); return b.toString("hex"); };
  const num = (f: any) => Buffer.from(f.bits, "hex").readDoubleBE();
  const scale = (e: any, cr: number, ci: number) => {
    const out = structuredClone(e);
    if (e.kind === "float") { out.bits = bits(num(e) * cr); return out; }
    const a = num(e.real), b = num(e.imag);
    out.real.bits = bits(a * cr - b * ci); out.imag.bits = bits(a * ci + b * cr);
    return out;
  };
  const rowOf = (id: string) => structuredClone(expected[cases.findIndex(c => c.id === id)]);
  const tolOf = (id: string) => cases.find(c => c.id === id)!.tolerances;
  const accepts = (got: any, id: string) => agrees(alignEigensystem(got, rowOf(id), tolOf(id)), rowOf(id), tolOf(id), "");
  const swap = (got: any) => {
    const v = got.value;
    v.eigenvalues.values.items.reverse();
    v.right_norms.values.items.reverse();
    for (const r of v.right.values.items) r.items.reverse();
    return got;
  };
  const turn = (got: any, name: string, column: number, cr: number, ci: number) => {
    for (const r of got.value[name].values.items) r.items[column] = scale(r.items[column], cr, ci);
    return got;
  };
  const replay = () => {
    const got = turn(turn(rowOf("SP004-eig-conjugate"), "right", 0, 0, -1), "right", 1, 0, 1);
    got.value.eigenvalues.values.items[1].real.bits = bits(5.551115123125783e-17);
    return swap(got);
  };
  assert.ok(!agrees(replay(), rowOf("SP004-eig-conjugate"), tolOf("SP004-eig-conjugate"), ""));
  assert.ok(accepts(replay(), "SP004-eig-conjugate"));
  // A real eigenvector's free sign, including the -0.0 it leaves on a zero entry.
  assert.ok(accepts(turn(rowOf("SP004-eig-both"), "left", 0, -1, 0), "SP004-eig-both"));
  assert.ok(accepts(turn(turn(rowOf("SP004-eig-both"), "right", 1, -1, 0), "left", 1, -1, 0), "SP004-eig-both"));
  // Negative controls: anything beyond reordering and one unit phase per column still fails.
  assert.ok(!accepts(turn(replay(), "right", 0, 2, 0), "SP004-eig-conjugate"));
  assert.ok(!accepts(turn(replay(), "right", 1, 0.6, 0.8 + 1e-9), "SP004-eig-conjugate"));
  const mixed = replay(); for (const r of mixed.value.right.values.items) r.items.reverse();
  assert.ok(!accepts(mixed, "SP004-eig-conjugate"));
  // The complex conjugate of a column is no unit phase of it.
  const conj = replay();
  for (const r of conj.value.right.values.items) r.items[0].imag.bits = bits(-num(r.items[0].imag));
  assert.ok(!accepts(conj, "SP004-eig-conjugate"));
  const norm = replay(); norm.value.right_norms.values.items[0].bits = bits(1.5);
  assert.ok(!accepts(norm, "SP004-eig-conjugate"));
  const value = replay(); value.value.eigenvalues.values.items[0].imag.bits = bits(1.9);
  assert.ok(!accepts(value, "SP004-eig-conjugate"));
  const entry = turn(rowOf("SP004-eig-symmetric"), "right", 0, -1, 0);
  entry.value.right.values.items[0].items[0].bits = bits(num(entry.value.right.values.items[0].items[0]) + 1e-9);
  assert.ok(!accepts(entry, "SP004-eig-symmetric"));
  assert.ok(accepts(turn(rowOf("SP004-eig-single"), "right", 1, -1, 0), "SP004-eig-single"));
});

const output = execFileSync(process.execPath,
  [join(__dirname, "../src/cli.js"), join(root, "observe.py"), join(root, "cases.json")],
  { encoding: "utf8", timeout: 90_000, maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, SAGEBRUSH_CPUS: "1", OPENBLAS_CORETYPE: "Haswell", OPENBLAS_NUM_THREADS: "1",
      OMP_NUM_THREADS: "1", NPY_DISABLE_CPU_FEATURES: "X86_V4 AVX512_ICL AVX512_SPR" } });
const actual = output.trim().split("\n").map(line => JSON.parse(line));
assert.equal(actual.length, cases.length, "missing observation");
for (let i = 0; i < cases.length; i++) {
  const c = cases[i]; const entry = known[c.id];
  test(c.id + " " + c.family + (entry ? " CAPABILITY " + entry.work_item : ""), t => {
    assert.equal(actual[i].id, c.id);
    const got = alignEigensystem(actual[i], expected[i], c.tolerances);
    if (agrees(got, expected[i], c.tolerances, "")) {
      if (entry) t.diagnostic("KNOWN resolved; matches real reference, remove capability exemption");
    } else if (entry) {
      assert.deepEqual(actual[i], entry.observed, c.id + " KNOWN drift or available-but-wrong output");
      t.diagnostic("Capability gap; zero numerical agreement: " + entry.reason);
    } else match(got, expected[i], c.tolerances);
  });
}
