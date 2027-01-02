import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL } from "./_shared";

function session(input: string) {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

test("real functions use the operand field, including reciprocal and inverse functions", () => {
  assert.equal(session(`R := RealField(12); x := R!(3/8);
Sin(x); Cos(x); Tan(x); Sec(x); Cosec(x); Cot(x);
Arcsin(x); Arccos(x); Arctan(x);
Sinh(x); Cosh(x); Tanh(x); Argsinh(x); Argcosh(R!(9/4)); Argtanh(x);
Erf(x); Erfc(x); AGM(x,R!1);
`), `0.366272529086
0.930507621913
0.393626575926
1.07468222339
2.73020748374
2.54047887302
0.384396774496
1.18639955230
0.358770670271
0.383851067914
1.07114034670
0.358357398351
0.366724604230
1.45057451382
0.394228680182
0.404116909435
0.595883090566
0.649392890155
`);
});

test("exact inputs use the session default and complex components keep their own precision", () => {
  assert.equal(session(`SetDefaultRealField(RealField(12)); GetDefaultRealField();
Sin(3/8); Cos(0); Arccos(1); Argcosh(1);
C<i> := ComplexField(9); z := 2 - 3*i; Re(z); Im(z);
Re(z) eq Real(z); Im(z) eq Imaginary(z);
`), `Real field of precision 12
0.366272529086
1.00000000000
0.000000000000
0.000000000000
2.00000000
-3.00000000
true
true
`);
});

test("sine and cosine near zeros agree with evaluation of the same input at higher precision", () => {
  assert.equal(session(`R := RealField(42); H := RealField(135); x := Pi(R); y := x/2;
Sin(x) ne 0; Cos(y) ne 0;
Sin(x) eq R!Sin(H!x); Cos(y) eq R!Cos(H!y);
Cot(x) eq R!Cot(H!x); Sec(y) eq R!Sec(H!y);
a := R!(1/10^70); Sin(a) eq a; Argtanh(a) eq a;
Erfc(R!9) gt 0; Erfc(R!9) eq R!Erfc(H!9);
`), "true\n".repeat(10));
});

test("unsettled real function cases stop explicitly", () => {
  for (const expr of [
    "Cot(0)", "Cosec(0)", "Arcsin(2)", "Arccos(-2)", "Argcosh(0)", "Argtanh(-1)", "Argtanh(2)",
    "Arcsin(1+1/10^60)", "Arccos(-1-1/10^60)", "Argcosh(1-1/10^60)",
    "AGM(RealField(9)!1,RealField(16)!2)", "AGM(-2,1)", "Sin(ComplexField(12)!1)",
  ]) assert.match(session(expr + ";\n"), /not\s+supported\s+yet/, expr);
});

test("Argcosh preserves field precision just above one", () => {
  // At 160 bits the first representable increment is 2^-159.
  // The leading term is 2^-79 and the relative correction is below 2^-161.
  assert.equal(session(`R := RealField(48); H := RealField(192); u := 1/2^159;
Argcosh(R!(1+u)) eq R!(1/2^79);
for k in [1..16] do
    x := R!(1+k*u); assert Argcosh(x) eq R!Argcosh(H!x);
end for;
Argcosh(R!1) eq 0;
`), `true
true
`);
});

test("inverse functions near zero and one and Erfc in the tail retain field precision", () => {
  // The spacing above 1 is 2^-159 at 48 digits and 2^-245 at 74 digits.
  // Immediately below 1 the spacing halves. At 24 it is sixteen times larger.
  assert.equal(session(`H := RealField(300);
for p in [48,74] do
    R := RealField(p);
    if p eq 48 then u := 1/2^159; else u := 1/2^245; end if;
    x := R!(1+u); assert Argcosh(x) eq R!Argcosh(H!x);
    for s in [-1,1] do
        a := R!(s*u); b := R!(s*(1-u/2));
        assert Argsinh(a) eq R!Argsinh(H!a);
        assert Argtanh(a) eq R!Argtanh(H!a);
        assert Arcsin(b) eq R!Arcsin(H!b);
        assert Arccos(b) eq R!Arccos(H!b);
    end for;
    t := R!(24+16*u);
    assert Erfc(t) gt 0;
    assert Erfc(t) eq R!Erfc(H!t);
    p;
end for;
`), `48
74
`);
});
