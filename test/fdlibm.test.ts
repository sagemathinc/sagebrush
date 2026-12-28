import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { X86_64, bitsWithinUlp, withinUlp } from "./x86-golden";

// The elementary functions of src/runtime/fdlibm.ts and libm.ts give the same
// bits in every JavaScript engine (TimeTravel replays a session in another
// browser: design/timetravel-replay.md); exp, exp2, log and pow are CPython's,
// and log1p, expm1, sinh, cosh, tanh and log10 those of Sun's published files.  (Their agreement with the Rust libm crate they are ported from is
// checked by bench/libm-oracle, which needs Rust.)

const runtime = join(__dirname, "..", "src", "runtime");
// a script computing every function on pseudo-random inputs: a hash of the bits per function
const SCRIPT = `
const FD = require(${JSON.stringify(join(runtime, "fdlibm.js"))});
const L = require(${JSON.stringify(join(runtime, "libm.js"))});
let s = 12345;
const rnd = () => { s = (Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9) >>> 0; s ^= s << 13; s >>>= 0; return s / 4294967296; };
const F = new Float64Array(1), U = new Uint32Array(F.buffer);
const xs = [0, -0, 1, -1, Infinity, -Infinity, NaN, 5e-324, 1e-310, 1.7976931348623157e308, Math.PI, 1e22, 709.78, -745];
for (let i = 0; i < 40000; i++) xs.push((rnd() - 0.5) * 2 ** (rnd() * 60 - 30));
for (let i = 0; i < 4000; i++) { U[0] = (rnd() * 4294967296) >>> 0; U[1] = (rnd() * 4294967296) >>> 0; xs.push(F[0]); }
const fns = {
  sin: FD.sin, cos: FD.cos, tan: FD.tan, asin: FD.asin, acos: FD.acos, atan: FD.atan, sinh: FD.sinh, cosh: FD.cosh,
  tanh: FD.tanh, asinh: FD.asinh, acosh: FD.acosh, atanh: FD.atanh, expm1: FD.expm1, log2: FD.log2, log10: FD.log10,
  cbrt: FD.cbrt, atan2: (x) => FD.atan2(x, 0.7), hypot: (x) => FD.v8hypot(x, 1.3, x / 3),
  exp: L.glibcExp, log: L.glibcLog, log1p: L.log1p, pow: (x) => L.glibcPow(Math.abs(x), 1.37), powi: (x) => L.glibcPow(x, 7),
  erf: FD.erf, erfc: FD.erfc, lgamma: FD.lgamma, tgamma: (x) => FD.tgamma(x % 180), exp2: (x) => L.glibcExp2(x % 1100),
};
const out = {};
for (const [k, f] of Object.entries(fns)) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  // (NaNs alike: engines differ in a NaN's sign and payload bits)
  for (const x of xs) { const v = f(x); F[0] = v === v ? v : NaN; if (v !== v) { U[0] = 0; U[1] = 0x7ff80000; } for (const w of [U[0], U[1]]) { h1 = Math.imul(h1 ^ w, 2654435761); h2 = Math.imul(h2 ^ w, 1597334677); } }
  out[k] = (h1 >>> 0).toString(16) + (h2 >>> 0).toString(16);
}
console.log(JSON.stringify(out));
`;

function has(cmd: string): boolean {
  try {
    execFileSync(cmd, ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

test("elementary functions: the same bits in V8 (node) and JavaScriptCore (bun)", { skip: !has("bun") && "no bun here" }, () => {
  const file = join(mkdtempSync(join(tmpdir(), "fdlibm-")), "bits.js");
  writeFileSync(file, SCRIPT);
  const v8 = JSON.parse(execFileSync(process.execPath, [file], { encoding: "utf8" }));
  const jsc = JSON.parse(execFileSync("bun", [file], { encoding: "utf8" }));
  assert.equal(Object.keys(v8).length, 28);
  assert.deepEqual(jsc, v8);
});

test("exp, exp2, log, pow: glibc's bits (CPython's math)", { skip: !has("python3") && "no python3 here" }, () => {
  const FD = require(join(runtime, "fdlibm.js"));
  const L = require(join(runtime, "libm.js"));
  let s = 777;
  const rnd = () => { s = (Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9) >>> 0; s ^= s << 13; s >>>= 0; return s / 4294967296; };
  const n = 20000;
  const pos = Array.from({ length: n }, () => 2 ** (rnd() * 200 - 100) * (1 + rnd()));
  const sm = Array.from({ length: n }, () => (rnd() - 0.5) * 2 ** (rnd() * 12 - 4));
  const py = Array.from({ length: n }, () => (rnd() - 0.5) * 80);
  const file = join(mkdtempSync(join(tmpdir(), "glibc-")), "in.json");
  writeFileSync(file, JSON.stringify({ pos, sm, py }));
  // (bits as strings: JSON numbers are doubles)
  const ref = JSON.parse(execFileSync("python3", ["-c", `
import json, math, struct
d = json.load(open(${JSON.stringify(file)}))
b = lambda v: str(struct.unpack('<q', struct.pack('<d', v))[0])
def safe(f, *a):
    try: return b(f(*a))
    except (OverflowError, ValueError): return None
print(json.dumps({
  'exp': [safe(math.exp, x) for x in d['sm']], 'exp2': [safe(math.exp2, x * 13) for x in d['py']], 'log': [b(math.log(x)) for x in d['pos']],
  'pow': [safe(math.pow, x, y) for x, y in zip(d['pos'], d['py'])],
}))`], { encoding: "utf8", maxBuffer: 1 << 26 }));
  const F = new Float64Array(1), B = new BigInt64Array(F.buffer);
  const bits = (v: number) => ((F[0] = v), B[0].toString());
  const check = (name: string, f: (i: number) => number) => {
    let bad = 0, ex = "";
    ref[name].forEach((r: string | null, i: number) => {
      // (glibc's bits on x86-64; aarch64's glibc may differ in the last bit, x86-golden.ts)
      if (r !== null && bits(f(i)) !== r && (X86_64 || !bitsWithinUlp(bits(f(i)), r))) { bad++; ex ||= `#${i}`; }
    });
    assert.equal(bad, 0, `${name}: ${bad} of ${n} differ from glibc (${ex})`);
  };
  check("exp", (i) => L.glibcExp(sm[i]));
  check("exp2", (i) => L.glibcExp2(py[i] * 13));
  check("log", (i) => L.glibcLog(pos[i]));
  check("pow", (i) => L.glibcPow(pos[i], py[i]));
});

const F64 = new Float64Array(1), B64 = new BigUint64Array(F64.buffer);
const hex = (v: number) => ((F64[0] = v), B64[0].toString(16).padStart(16, "0"));
const unhex = (h: string) => ((B64[0] = BigInt("0x" + h)), F64[0]);

// [function, argument, the bits of Sun's file built by GCC 15.2 -O2 -mfma (sinh, cosh and log10 over Arm's exp and
// log), the right value to 25 digits (mpmath)]. In the first four of each a build without fused steps has other bits;
// the last of sinh and of cosh is midway between two of exp's table entries.
const SUN: [string, number, string, string][] = [
  ["log1p", 0.45143315997875333, "3fd7d7e20e47e61f", "0.3725514544927096853714134"],
  ["log1p", -0.33904061965064014, "bfda8001a5cdaffe", "-0.4140628928350906004595115"],
  ["log1p", 0.5579810417611066, "3fdc6083b7d96c68", "0.4433907790568753665248101"],
  ["log1p", -0.14983254881581465, "bfc4c6f72ffb8257", "-0.1623219475068419935157462"],
  ["log1p", 1.5104616948143226, "3fed747689172700", "0.9204666783855088238002156"],
  ["log1p", 1.9800586075798814, "3ff17899305a351a", "1.091942967297035263059963"],
  ["expm1", 0.2847997879819384, "3fd51675a33b3037", "0.3294958204321604454249383"],
  ["expm1", 0.2825164157858042, "3fd4e4c75f7ee5b5", "0.3264635498595354340449354"],
  ["expm1", -0.29634956936040124, "bfd06a0bc4239d5f", "-0.2564725318356604030359892"],
  ["expm1", 1.0129744800870215, "3ffc0f7b8576f651", "1.753779908510655067615652"],
  ["expm1", 0.6827899540057567, "3fef572ed5a5567c", "0.9793924496431851239508893"],
  ["expm1", -0.4408794935514604, "bfd6d1622e497ae6", "-0.3565297557851593263936627"],
  ["sinh", -1.0564258659093544, "bff43a1da06cd8d8", "-1.264188410435556688690529"],
  ["sinh", -0.3379210904982899, "bfd60a78c8c6ac6e", "-0.3443891487792772839410128"],
  ["sinh", 0.22131281312249929, "3fcc8f52acee33af", "0.2231238693606463047450632"],
  ["sinh", -0.9590700185682683, "bff1cee36257e2d5", "-1.113009819177184097954695"],
  ["sinh", -1.4192835305775011, "bfff235e848628fa", "-1.94613506095134754358119"],
  ["sinh", 1.6259504789202568, "40038bccdb9f5b2d", "2.44326182918611902729575"],
  ["sinh", 42.14389009927949, "43abdf69c3f3a210", "1004220124578777151.83573"],
  ["cosh", -13.95351274442611, "4121844a0f6eace8", "573989.0301412615030726998"],
  ["cosh", -6.413444664718412, "40730ff180958dd8", "304.9964605180698044259065"],
  ["cosh", 3.568507304098535, "4031bef3cc6b32a1", "17.74590757004864684121019"],
  ["cosh", -16.24219874889642, "415597fdbb5d9e10", "5660662.92758895542821702"],
  ["cosh", -4.669603698543847, "404aaa8cc6d17d3e", "53.33242116192785313417501"],
  ["cosh", -7.665412533418955, "4090aa8bd5ca7a83", "1066.636557735183231453908"],
  ["cosh", 1.9900905379357805, "400dcfbf8eff4fb5", "3.726439587751850135319409"],
  ["tanh", 0.09507635124287206, "3fb8443770349042", "0.09479090203655095526940262"],
  ["tanh", 0.1866262672116501, "3fc79d58c5303bbd", "0.184489342006115042500521"],
  ["tanh", -0.11016124347495881, "bfbc1676d162d266", "-0.1097177754589409790348125"],
  ["tanh", -0.8496000282582135, "bfe61b8763f5166a", "-0.6908604576389739515313298"],
  ["tanh", 0.7843386584089416, "3fe4f750e2010ae9", "0.6551899351255459600178199"],
  ["tanh", -0.6263651557961065, "bfe1c704c51759a3", "-0.5555442666471219109859365"],
  ["log10", 0.9507245912489839, "bf9678d24ffe6f4b", "-0.02194527257198268175890894"],
  ["log10", 0.9717173555405121, "bf8984a6504a27ce", "-0.01246004040264727931177534"],
  ["log10", 0.9529869288667923, "bf956a3b6fd34540", "-0.0209130560877544024554827"],
  ["log10", 1.0215101678210043, "3f82edd55deecac2", "0.009242693833447451460485697"],
  ["log10", 0.9318931493579055, "bf9f5e7cf24f2be1", "-0.03063388089121222387170232"],
  ["log10", 0.9049624129391883, "bfa634858c759628", "-0.04336945857611978736204005"],
];
test("log1p, expm1, sinh, cosh, tanh, log10: the bits of Sun's published files", () => {
  const FD = require(join(runtime, "fdlibm.js")), L = require(join(runtime, "libm.js"));
  for (const [f, x, bits, right] of SUN) {
    const y = f === "log1p" ? L.log1p(x) : FD[f](x);
    assert.equal(hex(y), bits, `${f}(${x})`);
    assert.ok(Math.abs(y - +right) <= 2.0 ** -51 * Math.abs(y), `${f}(${x}) = ${y}, right ${right}`);
  }
});

// (the arguments of the test above, where CPython's log1p, log10 and cosh were compared before)
test("log1p, log10, cosh: within 1 ulp of the right value (mpmath)", { skip: !has("python3") && "no python3 here" }, (t) => {
  try {
    execFileSync("python3", ["-c", "import mpmath"], { stdio: "ignore" });
  } catch {
    return t.skip("no mpmath here");
  }
  const FD = require(join(runtime, "fdlibm.js")), L = require(join(runtime, "libm.js"));
  let s = 777;
  const rnd = () => { s = (Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9) >>> 0; s ^= s << 13; s >>>= 0; return s / 4294967296; };
  const n = 20000;
  const pos = Array.from({ length: n }, () => 2 ** (rnd() * 200 - 100) * (1 + rnd()));
  const sm = Array.from({ length: n }, () => (rnd() - 0.5) * 2 ** (rnd() * 12 - 4));
  const file = join(mkdtempSync(join(tmpdir(), "right-")), "in.json");
  writeFileSync(file, JSON.stringify({ log1p: pos, log10: pos, cosh: sm }));
  const right = JSON.parse(execFileSync("python3", ["-c", `
import json, mpmath
mpmath.mp.prec = 200
d = json.load(open(${JSON.stringify(file)}))
print(json.dumps({f: [float(getattr(mpmath, f)(mpmath.mpf(float(x)))).hex() if f != "cosh" or abs(x) < 710 else None for x in a] for f, a in d.items()}))`], { encoding: "utf8", maxBuffer: 1 << 26 }));
  const parse = (h: string) => { const m = /^(-?)0x1\.([0-9a-f]{13})p([+-]\d+)$/.exec(h)!; return (m[1] ? -1 : 1) * (1 + parseInt(m[2], 16) / 2 ** 52) * 2 ** +m[3]; };
  const fns: Record<string, (i: number) => number> = { log1p: (i) => L.log1p(pos[i]), log10: (i) => FD.log10(pos[i]), cosh: (i) => FD.cosh(sm[i]) };
  for (const [f, g] of Object.entries(fns)) {
    let far = 0, ex = "";
    right[f].forEach((h: string | null, i: number) => { if (h !== null && !withinUlp(g(i), parse(h))) { far++; ex ||= `#${i}`; } });
    assert.equal(far, 0, `${f}: ${far} of ${n} are more than an ulp from the right value (${ex})`);
  }
});

// Arguments midway between two of exp's table entries: only the exact product InvLn2N x says which entry is nearer
test("exp: the bits of Arm's file midway between two table entries", () => {
  const L = require(join(runtime, "libm.js"));
  for (const [x, want] of [["3fffd7692d08362b", "401d43c8eacaa1d7"], ["400b5078007da3d8", "403e653924676d76"]]) assert.equal(hex(L.glibcExp(unhex(x))), want);
});

test("powf: the bits of Arm's file where its fused steps decide the float", () => {
  const L = require(join(runtime, "libm.js"));
  for (const [x, y, want] of [[1.2442731857299805, -195.6938018798828, 2.664266034972047e-19], [0.976555347442627, -3579.42431640625, 7.573575341937056e+36],
    [0.5952273607254028, -134.55026245117188, 2.0724152911527585e+30]]) assert.equal(L.glibcPowf(x, y), want);
});

test("pow: the bits of Arm's file where its fused logarithm polynomial decides them", () => {
  const L = require(join(runtime, "libm.js"));
  for (const [x, y, want] of [["3ff15649f003b498", "40b98fc853fd6c9e", "6f49d1f9d2437be9"], ["3fee706bc776de6d", "40cac2d35f684aac", "0226bc27fe1f5242"],
    ["3fef60f93be77703", "40e06c9e0af659b9", "0479e2883d4e0a46"], ["3ff2b62ec5a0e5ef", "c0b07a459385ac96", "0462e5f322aaa0f8"]])
    assert.equal(hex(L.glibcPow(unhex(x), unhex(y))), want);
});

// (correctly rounded in all of 1.3*10^8 random pairs compared (normal results), not always next to a rounding boundary or
// below 2^-1022; a NaN operand gives x + y, a step of our own)
test("complexLength: the correctly rounded length of these pairs, the special values, x + y for a NaN", () => {
  const { complexLength } = require(join(runtime, "libm.js"));
  for (const [x, y, want] of [[3.1622776601683795, 2, 3.7416573867739413], [98, 43, 107.01868995647442], [0.3, 0.5, 0.5830951894845301], [3, -4, 5], [0, -0, 0], [-0, -0, 0],
    [Infinity, NaN, Infinity], [NaN, -Infinity, Infinity], [5e-324, 5e-324, 5e-324], [1e308, 1e308, 1.4142135623730951e308], [1.7976931348623157e308, 1.7976931348623157e308, Infinity], [1, 2 ** -54, 1]])
    assert.ok(Object.is(complexLength(x, y), want), `${x}, ${y}: ${complexLength(x, y)}`);
  assert.ok(Number.isNaN(complexLength(NaN, 1)) && Number.isNaN(complexLength(1, NaN)));
});
