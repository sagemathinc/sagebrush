import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const sage = (src: string) =>
  execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8", timeout: 120000 });

// Sage 10.10, x.n(900) and x.n(1200) rounded back in RealField(p)
// or ComplexField(p). Direct x.n(p) can lose digits even in Sage.
// For the two identities use exact zero (denesting and sin² + cos²).
test("N, n and numerical_approx refine cancellation in either component", () => {
  const out = sage(`
x = exp(pi*sqrt(163)) - 640320^3 - 744
print(N(x, digits=30))
print(x.n().exact_rational())
d = sqrt(10^60+1) - 10^30
print(numerical_approx(d, digits=30))
print(N(1/d, prec=100))
print((1+I*d).numerical_approx(prec=10))
print((exp((1+I)/10^30)-1).n(prec=100))
print(N(SR(10^30)+1-SR(10^30)), N(sqrt(2)^2-2))
print((sqrt(3+2*sqrt(2))-1-sqrt(2)).n(100))
print(N(sin(1)^2+cos(1)^2-1))
print(N(sin(10^20), digits=30))
print(sin(10^20+1).n(53).exact_rational())
print(N(tan(pi/2+1/10^40), 10))
`);
  assert.equal(out, `-7.49927402801814311120646143663e-13
-3713460633942645/4951760157141521099596496896
5.00000000000000000000000000000e-31
2.0000000000000000000000000000e30
1.0 + 5.0e-31*I
1.0000000000000000000000000000e-30 + 1.0000000000000000000000000000e-30*I
1.00000000000000 0.000000000000000
0.00000000000000000000000000000
0.000000000000000
-0.645251285265780844205811711313
5300343530445621/18014398509481984
-1.0e40
`);
});

test("complex rectangles, exact ties, the cut and real inverse functions", () => {
  const out = sage(`
z = (2+17*I)/19
for x in (sqrt(z), exp(z), log(z), sin(z), cos(z), tan(z), arctan(z), (z+pi)^-2, (z+e)^(z+1/7)):
    v = x.n(10)
    print(v.real().exact_rational(), v.imag().exact_rational())
print(N((z+e)^(z+1/7), 300))
print(N(log(-2-I/10^40),10))
print(N(log(-1+0*I), digits=30), N(arcsin(1/3), 100))
print(N(euler_gamma).exact_rational())
print([SR(t/1024).n(10).exact_rational() for t in (1025,1027)])
`);
  assert.equal(out, `363/512 323/512
89/128 887/1024
-855/8192 93/64
307/2048 519/512
727/512 -877/8192
211/4096 735/1024
861/2048 163/128
155/2048 -185/4096
509/1024 441/512
0.497014120145688681184802616065079649117406843442190510379022247971443601374581597945877658 + 0.861814001653769880782913303297529046394340329370905272143618653142037039380137045181113893*I
0.69 - 3.1*I
3.14159265358979323846264338328*I 0.33983690945412193709639251339
5199096506725913/9007199254740992
[1, 257/256]
`);
});

// Original symbolic inputs from test_exp_field and test_rr_range.
// Sage 10.10 RealField(53)(x.n(1200)), checked again at 2400 bits.
// Scaling by powers of two shows every bit even when the prints agree.
test("single rounding past the double range", () => {
  const out = sage(`
for v, k in [(N(pi^-700),1209), (N(10^-400*pi),1380), (N(sqrt(10^800)*e),-1278)]:
    print(v, v.exact_rational()*2^k)
print(n(pi^-700), n(10^-400 * pi))
print(n(pi^-700).exact_rational() * 2^1209)
print(n(10^-400 * pi).exact_rational() * 2^1380)
`);
  assert.equal(out, `9.88755959459469e-349 8716735577769903
3.14159265358979e-400 8289796871771115
2.71828182845905e400 5223481048142427
9.88755959459469e-349 3.14159265358979e-400
8716735577769903
8289796871771115
`);
});

test("an undecided reciprocal exhausts the Ziv loop without point fallback", () => {
  const out = sage(`
try:
    print(N(1/(sqrt(10^600+1)-10^300), prec=10))
except NotImplementedError as err:
    print(err)
`);
  assert.equal(out, "cannot certify numerical approximation to 10 bits at 640 working bits\n");
});

// Sage 10.10 at 53, 100 and 10 bits. Use the exact identities for
// vanishing components (see the residuals in sage-deviations.md).
test("certify a zero component through complex intermediates", () => {
  const out = sage(`
for z in (
    exp(I*pi/3) + exp(-I*pi/3),
    (1+2*I)*(1-2*I),
    exp(I*pi/5)^5,
    exp(I*pi/7)^7,
    (sqrt(2)+I)*(sqrt(2)-I),
    exp(I*pi/3)^3 + 1,
    I*exp(I*pi/2),
    sqrt(-3)^2,
    exp(I*pi/6) - conjugate(exp(I*pi/6)),
    exp(I*pi/7) + exp(-I*pi/7),
    exp(I*pi/7) - exp(-I*pi/7),
    (sqrt(2)+I)^2 + (sqrt(2)-I)^2,
    (sqrt(2)+I)^2 - (sqrt(2)-I)^2,
    exp(I) + exp(-I),
    exp(I) - exp(-I),
    sin(1+I) + sin(1-I),
    sin(1+I) - sin(1-I),
    1 + I*(sqrt(3+2*sqrt(2))-1-sqrt(2)),
    I + (sqrt(3+2*sqrt(2))-1-sqrt(2)),
    1 + I*(sin(1)^2+cos(1)^2-1),
    I + (sin(1)^2+cos(1)^2-1),
):
    print(N(z), z.n(100), numerical_approx(z, 10))
`);
  assert.equal(out, `1.00000000000000 1.0000000000000000000000000000 1.0
5.00000000000000 5.0000000000000000000000000000 5.0
-1.00000000000000 -1.0000000000000000000000000000 -1.0
-1.00000000000000 -1.0000000000000000000000000000 -1.0
3.00000000000000 3.0000000000000000000000000000 3.0
0.000000000000000 0.00000000000000000000000000000 0.00
-1.00000000000000 -1.0000000000000000000000000000 -1.0
-3.00000000000000 -3.0000000000000000000000000000 -3.0
1.00000000000000*I 1.0000000000000000000000000000*I 1.0*I
1.80193773580484 1.8019377358048382524722046390 1.8
0.867767478235116*I 0.86776747823511624095153666570*I 0.87*I
2.00000000000000 2.0000000000000000000000000000 2.0
5.65685424949238*I 5.6568542494923801952067548968*I 5.7*I
1.08060461173628 1.0806046117362794348018732149 1.1
1.68294196961579*I 1.6829419696157930133050046433*I 1.7*I
2.59691516283195 2.5969151628319545896520847316 2.6
1.26992782956947*I 1.2699278295694722165101644060*I 1.3*I
1.00000000000000 1.0000000000000000000000000000 1.0
1.00000000000000*I 1.0000000000000000000000000000*I 1.0*I
1.00000000000000 1.0000000000000000000000000000 1.0
1.00000000000000*I 1.0000000000000000000000000000*I 1.0*I
`);
});

// Sage 10.10 at 1200 and 2400 bits rounded to 53. The first two
// straddle zero in a nonzero component. In the last two, both
// intervals initially contain zero and only one component vanishes.
test("refine a tiny component even when the other cancels exactly", () => {
  const out = sage(`
print((exp(I*pi/7)-exp(-I*pi/7)+1/10^40).n())
print((exp(I*pi/7)+exp(-I*pi/7)-I/10^40).numerical_approx())
d = (sqrt(2)+I)*(sqrt(2)-I)-3
print(N(d+I/10^40))
print(N(d+1/10^40))
`);
  assert.equal(out, `1.00000000000000e-40 + 0.867767478235116*I
1.80193773580484 - 1.00000000000000e-40*I
1.00000000000000e-40*I
1.00000000000000e-40
`);
});

// Sage 10.10 at 1200 and 2400 bits, rounded to 53 (80 for cosh).
test("principal values and conjugation survive unresolved cuts", () => {
  assert.equal(sage(`
print(N(log(-1+10^-40)))
print(N(sqrt(-pi)+10^-40))
print(N((-pi)^(1/3)))
print(N(conjugate(sqrt(-pi))+10^-40))
for s in (-1, 1):
    z = log(-1+s*I*(exp(10^-40)-1))
    print(N(conjugate(z)))
`), `-1.00000000000000e-40 + 3.14159265358979*I
1.00000000000000e-40 + 1.77245385090552*I
0.732295943780762 + 1.26837378080488*I
1.00000000000000e-40 - 1.77245385090552*I
5.00000000000000e-81 + 3.14159265358979*I
5.00000000000000e-81 - 3.14159265358979*I
`);
});

test("hyperbolic and inverse functions refine with the enclosing expression", () => {
  assert.equal(sage(`
print(N(cosh(10^-10)-1,80))
print((arcsin(10^-10)-10^-10).n())
print(numerical_approx(cos(10^-40)-1+I*arcsin(1/3)))
print(N(sinh(10^-10)-10^-10))
print(N(tanh(10^-10)-10^-10))
print(N(arccos(10^-10)-pi/2))
print(N(cosh(1+I)), N(sinh(1+I)), N(tanh(1+I)))
`), `5.0000000000000000000042e-21
1.66666666666667e-31
-5.00000000000000e-81 + 0.339836909454122*I
1.66666666666667e-31
-3.33333333333333e-31
-1.00000000000000e-10
0.833730025131149 + 0.988897705762865*I 0.634963914784736 + 1.29845758141598*I 1.08392332733869 + 0.271752585319512*I
`);
});

test("unsupported calls refuse the whole approximation by name", () => {
  assert.equal(sage(`
for z in (cos(10^-40)-1+I*erf(1), zeta(3)+cos(10^-40)-1, arctan(2*I), arcsin(1+I)):
    try:
        print(z.n())
    except NotImplementedError as err:
        print(err)
`), `cannot certify numerical approximation of erf
cannot certify numerical approximation of zeta
cannot certify numerical approximation of arctan
cannot certify numerical approximation of arcsin
`);
});

test("bound the zero proof before expansion or radical identification", () => {
  // Time the calls inside the interpreter, excluding process startup.
  assert.equal(sage(`
import time
for x in ((sin(1)^2+cos(1)^2)^1000000-1, sqrt(1+I/10^60)-1, 1+I*(sqrt(1+I/10^60)-1)):
    start = time.perf_counter()
    v = N(x)
    print(v, time.perf_counter()-start < 1)
`), `0.000000000000000 True
1.25000000000000e-121 + 5.00000000000000e-61*I True
1.00000000000000 + 1.25000000000000e-121*I True
`);
});

// Original symbolic inputs from the inverse hyperbolic fixture. Use
// composition for the two identities and the exact real continuations
// at ±sqrt(2), where Sage 10.10's real evaluation prints NaN.
test("inverse hyperbolic identities and complex continuations", () => {
  assert.equal(sage(`
print(tanh(arctanh(2)).n())
print(cosh(arccosh(-2)).n())
print(arctanh(sqrt(2)).n(100))
print(arccosh(-sqrt(2)).n(100))
print(N(arcsin(1-10^-40)-pi/2))
print(N(arccos(1-10^-40)))
print(N(arccos(2)), N(arccos(-2)), N(arccos(1+10^-40)))
print(N(arctanh(1+10^-40)))
print(N(log(-1+10^-40)+I*(-pi+10^-100)))
`), `2.00000000000000
-2.00000000000000
0.88137358701954302523260932498 + 1.5707963267948966192313216916*I
-0.88137358701954302523260932498 + 3.1415926535897932384626433833*I
-1.41421356237310e-20
1.41421356237310e-20
1.31695789692482*I 3.14159265358979 - 1.31695789692482*I 1.41421356237310e-20*I
46.3982754501609 + 1.57079632679490*I
-1.00000000000000e-40 + 1.00000000000000e-100*I
`);
});

test("symbolic special functions without enclosures refuse by name at 53 and 100 bits", () => {
  assert.equal(sage(`
for z, name in (
    (gamma(1+I), "gamma"),
    (log_gamma(1+I), "log_gamma"),
    (psi(1+I), "psi"),
    (psi(1, 2.5), "psi"),
    (psi(2, 1), "zeta"),
    (zeta(3), "zeta"),
    (zeta(1/2), "zeta"),
    (zeta(1/2+14*I), "zeta"),
    (zeta(I), "zeta"),
    ((2*zeta(3)+1), "zeta"),
    (hurwitz_zeta(3, 1/3), "hurwitz_zeta"),
    (beta(1/3, 1/3), "beta"),
    (erf(1+I), "erf"),
    (erfc(1+I), "erfc"),
    (erfi(1), "erfi"),
    (erfinv(1/2), "erfinv"),
    (exp_integral_e1(1+I), "exp_integral_e1"),
    (dilog(I), "dilog"),
    (polylog(3, 1/2), "polylog"),
    (lambert_w(1), "lambert_w"),
    (lambert_w(1+I), "lambert_w"),
    (elliptic_kc(1/2), "elliptic_kc"),
    (beta(1+I,-1-I), "beta"),
    (arccosh(2)+erf(1), "erf"),
    (log_gamma(-3/2), "log_gamma"),
):
    for approx in (z.n, z.numerical_approx, lambda: N(z, 100)):
        try:
            print(approx())
        except NotImplementedError as err:
            if str(err) != "cannot certify numerical approximation of " + name:
                print(err)
`), "");
});
