import test from "node:test";
import assert from "node:assert/strict";

// The helpers a complex power computed as cexp(w * clog(z)) uses (src/runtime/numpy.ts), tested directly. Expected
// values: mpmath 1.3.0 at 50 digits (log|z| from the exact x^2 + y^2 - 1; exp and cos/sin of the float inputs),
// rounded to double or float; for the multiplication, C11 Annex G.5.1's example compiled from the standard's text
// (gcc, -ffp-contract=off, in double and in float); for cexp's special values, C11 G.6.3.1's table, each row also
// NumPy 2.5.1's np.exp(complex128). Wider sweeps (50,017 + 50,009 log|z| inputs, 30,012 exponentials, the 20,736
// products of 12 special and huge values, both precisions) gave: log|z| within 0.97 ulp in double, the float
// rounding correctly rounded on every input; cexp in float correctly rounded on every part; every product identical
// bit for bit, signed zeros included; every special value NumPy's class and sign.
const H = () => require("../src/runtime/numpy").cpowHelpersForTests;
const same = (got: number, want: number, what: string) =>
  assert.ok(Object.is(got, want), `${what}: got ${got}, want ${want}`);

const CLOG64: [number, number, number][] = [
  [3.0, 4.0, 1.6094379124341003],
  [0.7648421872844885, 0.644217687237691, 2.884756784436773e-17],
  [0.644217687237691, 0.7648421872844885, 2.884756784436773e-17],
  [-1.0, 1e-30, 5.0000000000000005e-61],
  [0.6, 0.8, 2.2204460492503132e-17],
  [1.0, 1e-200, 0],
  [1e-20, 1.0, 5e-41],
  [1e+300, 1e+300, 691.1221014884936],
  [1.7976931348623157e+308, 1.7976931348623157e+308, 710.1292864836639],
  [5e-324, 0, -744.4400719213812],
  [5e-324, 5e-324, -744.0934983311013],
  [4.909093465297727e-91, 2.4545467326488633e-91, -207.8325823923265],
  [3.055553964501729e+90, 1.0, 208.34961927609174],
  [0.9844809700652689, -0.17548835681473168, -5.281011851468289e-07],
  [-0.999, 0.04, -0.00019953981084003649],
  [1e-160, -1e-160, -368.0670412887673],
  [7.0, -1e-05, 1.9459101490563337],
];
test("clogRealPart in double: log|z| within an ulp, tiny but not 0 near the unit circle, no overflow or underflow", () => {
  const { clogRealPart } = H();
  for (const [x, y, want] of CLOG64) {
    const got = clogRealPart(x, y, false), ulp = want === 0 ? Number.MIN_VALUE : 2 ** (Math.floor(Math.log2(Math.abs(want))) - 52);
    assert.ok(Math.abs(got - want) <= ulp, `log|${x} + ${y}i|: got ${got}, want ${want}`);
    assert.equal(got === 0, want === 0, `log|${x} + ${y}i| is 0 only where |z| rounds to 1`);
  }
  same(clogRealPart(0, -0, false), -Infinity, "log|0|");
});

// (rounded to float, as complex64's power uses it: the correctly rounded log|z| of the float parts; 1e-40 is a
// float, but its square is far below 1's last bit, so log|1e-40 + i| rounds to 0)
const CLOG32: [number, number, number][] = [
  [3.0, 4.0, 1.6094379425048828],
  [9.999999682655225e-21, 1.0, 4.99997305055738e-41],
  [9.99994610111476e-41, 1.0, 0],
  [0.9950041770935059, 0.0998334139585495, 1.1488071827159274e-08],
  [-0.0998334139585495, 0.9950041770935059, 1.1488071827159274e-08],
  [1.0000001192092896, 9.999999747378752e-05, 1.2420927930634207e-07],
  [3.3999999521443642e+38, 3.3999999521443642e+38, 89.0685806274414],
  [1.401298464324817e-45, 0, -103.2789306640625],
  [1.0000000031710769e-30, 1.0000000031710769e-30, -68.7309799194336],
  [0.6000000238418579, 0.800000011920929, 2.3841858265427618e-08],
  [-2.0, 0, 0.6931471824645996],
  [0.7071067690849304, 0.7071067690849304, -1.7114270889351246e-08],
];
test("clogRealPart for complex64: rounded to float, the correctly rounded log|z|", () => {
  const { clogRealPart } = H();
  for (const [x, y, want] of CLOG32) same(Math.fround(clogRealPart(x, y, true)), want, `log|${x} + ${y}i|`);
});

// (NumPy's np.exp of a complex64 array, where it differs: each of those NumPy parts is further from mpmath's value)
const CEXP32: [number, number, number, number][] = [
  [1.0, 1.0, 1.4686939716339111, 2.2873551845550537],  // NumPy: 1.4686938524246216, 2.2873551845550537
  [0.5, -2.0, -0.6861101388931274, -1.4991780519485474],  // NumPy: -0.6861101388931274, -1.4991779327392578
  [89.0, 1.5707963705062866, -1.9624721316784183e+31, Infinity],
  [89.5, -1.5707963705062866, -3.2355695471869214e+31, -Infinity],
  [95.0, 1.5707963705062866, -7.917178053517508e+33, Infinity],
  [100.0, 0, Infinity, 0],
  [100.0, -0, Infinity, -0],
  [88.69999694824219, 0, 3.325976864406685e+38, 0],  // NumPy: 3.325976661582589e+38, 0
  [-0, -0, 1.0, -0],
  [3.3999999521443642e+38, 1.0, Infinity, Infinity],
  [-3.3999999521443642e+38, -2.0, -0, -0],
  [-103.08319854736328, -6.774441242218018, 1.401298464324817e-45, -1.401298464324817e-45],  // NumPy: 1.401298464324817e-45, -0
  [-103.6023941040039, 8.584158897399902, -0, 1.401298464324817e-45],  // NumPy: -1.401298464324817e-45, 1.401298464324817e-45
  [-110.0, 1.0, 0, 0],
  [20.0, 1.0000000150474662e+30, -296729344.0, -383844960.0],  // NumPy: -296729376.0, -383844960.0
  [-1.5, 3.3999999521443642e+38, 0.21638134121894836, -0.054462697356939316],  // NumPy: 0.21638134121894836, -0.054462701082229614
  [1.401298464324817e-45, 1.401298464324817e-45, 1.0, 1.401298464324817e-45],
];
test("cexpFinite32: exp(x + iy) correctly rounded to float, no spurious overflow, x + 0i keeping its zero", () => {
  const { cexpFinite32 } = H();
  for (const [x, y, re, im] of CEXP32) {
    const [gr, gi] = cexpFinite32(x, y);
    same(gr, re, `exp(${x} + ${y}i).real`);
    same(gi, im, `exp(${x} + ${y}i).imag`);
  }
});

const CMUL: number[][] = [
  [Infinity, NaN, 1.0, 0, Infinity, NaN, Infinity, NaN],
  [Infinity, 0, NaN, NaN, NaN, NaN, NaN, NaN],
  [NaN, Infinity, 2.0, -3.0, Infinity, Infinity, Infinity, Infinity],
  [Infinity, Infinity, Infinity, -Infinity, Infinity, NaN, Infinity, NaN],
  [0, 0, Infinity, NaN, NaN, NaN, NaN, NaN],
  [1e+308, 1e+308, 1e+308, -1e+308, Infinity, NaN, Infinity, NaN],
  [NaN, NaN, Infinity, 1.0, NaN, NaN, NaN, NaN],
  [1.0, 2.0, 3.0, 4.0, -5.0, 10.0, -5.0, 10.0],
  [-0, 0, -0, 0, 0, -0, 0, -0],
  [3e+38, 3e+38, 3e+38, 3e+38, 0, 1.8000000000000001e+77, NaN, Infinity],
  [Infinity, 0, 0, 1.0, NaN, Infinity, NaN, Infinity],
  [NaN, 0, 1.0, 0, NaN, NaN, NaN, NaN],
  [1e+30, 1e+30, 1e+30, -1e+30, 2.0000000000000003e+60, 0, Infinity, NaN],
  [-Infinity, NaN, -0, NaN, NaN, NaN, NaN, NaN],
  [NaN, 1e+300, 1e+300, 1e+300, -Infinity, Infinity, -Infinity, Infinity],
  [NaN, 3e+38, 3e+38, -3e+38, NaN, NaN, Infinity, Infinity],
  [-Infinity, 2.0, NaN, -1.0, NaN, Infinity, NaN, Infinity],
];
test("cmulAnnexG: C11 G.5.1's multiplication, its recovery of infinities, in double and with float rounding", () => {
  const { cmulAnnexG } = H();
  const f = Math.fround, id = (v: number) => v;
  for (const [a, b, c, d, x, y, xf, yf] of CMUL) {
    const [gx, gy] = cmulAnnexG(a, b, c, d, id);
    same(gx, x, `(${a} + ${b}i)(${c} + ${d}i).real`);
    same(gy, y, `(${a} + ${b}i)(${c} + ${d}i).imag`);
    const [hx, hy] = cmulAnnexG(f(a), f(b), f(c), f(d), f);
    same(hx, xf, `float (${a} + ${b}i)(${c} + ${d}i).real`);
    same(hy, yf, `float (${a} + ${b}i)(${c} + ${d}i).imag`);
  }
});

const CEXPNF: [number, number, number, number][] = [
  [Infinity, Infinity, Infinity, NaN],
  [Infinity, -Infinity, Infinity, NaN],
  [Infinity, NaN, Infinity, NaN],
  [Infinity, 0, Infinity, 0],
  [Infinity, -0, Infinity, -0],
  [Infinity, 1.0, Infinity, Infinity],
  [Infinity, -2.0, -Infinity, -Infinity],
  [Infinity, 1e+300, -Infinity, -Infinity],
  [-Infinity, Infinity, 0, 0],
  [-Infinity, -Infinity, 0, -0],
  [-Infinity, NaN, 0, 0],
  [-Infinity, 0, 0, 0],
  [-Infinity, -0, 0, -0],
  [-Infinity, 1.0, 0, 0],
  [-Infinity, -2.0, -0, -0],
  [-Infinity, 1e+300, -0, -0],
  [NaN, Infinity, NaN, NaN],
  [NaN, -Infinity, NaN, NaN],
  [NaN, NaN, NaN, NaN],
  [NaN, 0, NaN, 0],
  [NaN, -0, NaN, -0],
  [NaN, 1.0, NaN, NaN],
  [NaN, -2.0, NaN, NaN],
  [NaN, 1e+300, NaN, NaN],
  [0, Infinity, NaN, NaN],
  [0, -Infinity, NaN, NaN],
  [0, NaN, NaN, NaN],
  [-2.5, Infinity, NaN, NaN],
  [-2.5, -Infinity, NaN, NaN],
  [-2.5, NaN, NaN, NaN],
];
test("cexpNonFinite: C11 G.6.3.1's special values, as NumPy's np.exp", () => {
  const { cexpNonFinite } = H();
  for (const [x, y, re, im] of CEXPNF) {
    const [gr, gi] = cexpNonFinite(x, y);
    same(gr, re, `cexp(${x} + ${y}i).real`);
    same(gi, im, `cexp(${x} + ${y}i).imag`);
  }
});
