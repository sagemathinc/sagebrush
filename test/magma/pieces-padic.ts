import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL } from "./_shared";

function session(input: string) {
  const r = spawnSync(process.execPath, [CLI, "--magma"], {
    input: input + "\n", encoding: "utf8", timeout: WALL(60000),
  });
  assert.equal(r.status, 0, r.error?.message ?? r.stderr);
  return r.stdout;
}

test("series precision counts exponents from zero or from the leading term", () => {
  assert.equal(session(`P<t> := PowerSeriesRing(Rationals());
a := t^3 + 5*t^5 + O(t^9);
AbsolutePrecision(a);
RelativePrecision(a);
RelativePrecision(O(t^6));
L<u> := LaurentSeriesRing(Rationals());
b := 5*u^(-3)+O(u^4);
AbsolutePrecision(b);
RelativePrecision(b);`), "9\n6\n0\n4\n7\n");
});

test("series reversion solves 2*g - 3*g^2 = t through degree five", () => {
  assert.equal(session(`P<t> := PowerSeriesRing(Rationals());
g := Reversion(2*t-3*t^2+O(t^6));
g eq 1/2*t + 3/8*t^2 + 9/16*t^3 + 135/128*t^4 + 567/256*t^5 + O(t^6);
2*g-3*g^2 eq t + O(t^6);`), "true\ntrue\n");
});

test("composition propagates the precision of both inputs", () => {
  assert.equal(session(`P<t> := PowerSeriesRing(Rationals());
f := 2*t-3*t^2+O(t^6);
h := t^2+3*t^3+O(t^7);
Composition(f,h) eq 2*t^2 + 6*t^3 - 3*t^4 - 18*t^5 - 27*t^6 + O(t^7);
Composition(h,f) eq 4*t^2 + 12*t^3 - 99*t^4 + 162*t^5 - 81*t^6 + O(t^7);
Composition(1+2*t+O(t^3), t^2) eq 1 + 2*t^2 + O(t^6);`), "true\ntrue\ntrue\n");
});

test("reversion is a two-sided inverse even past the characteristic", () => {
  assert.equal(session(`F<v> := PowerSeriesRing(GF(7));
r := 3*v+2*v^2+O(v^9);
s := Reversion(r);
Composition(r,s) eq v + O(v^9);
Composition(s,r) eq v + O(v^9);`), "true\ntrue\n");
});

test("series substitution refuses a missing leading term or an incompatible ring", () => {
  const out = session(`P<t> := PowerSeriesRing(Rationals());
Q<u> := PowerSeriesRing(Integers());
Reversion(O(t^5));
Reversion(2*u+O(u^4));
Reversion(t^2+O(t^5));
AbsolutePrecision(t);
RelativePrecision(2);
Composition(1+t+O(t^5),u);
Composition(t+O(t^5),1+t);`);
  assert.equal(out.match(/not\s+supported\s+yet/g)?.length, 7, out);
});

test("composition in a fixed precision ring keeps the precision of the inner series", () => {
  assert.equal(session(`P<t> := PowerSeriesRing(Rationals(),256);
v := t^128;
Composition(t,v) eq v;
AbsolutePrecision(Composition(t,v));`), "true\n256\n");
});

test("a distant error term in composition does not require a dense polynomial", () => {
  assert.equal(session(`P<t> := PowerSeriesRing(Rationals());
v := t^128;
AbsolutePrecision(Composition(t+O(t^256),v));
h := Composition(2*t^3-3*t^5+O(t^256),v);
AbsolutePrecision(h);
Coefficient(h,384);
Coefficient(h,640);
AbsolutePrecision(Composition(5+O(t^256),v));
AbsolutePrecision(Composition(t+O(t^256),v+O(t^137)));`),
    "32768\n32768\n2\n-3\n32768\n137\n");
});
