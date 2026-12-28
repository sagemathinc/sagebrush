import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Unevaluated integrals to more digits than a double has (lib/_sage_tanh_sinh.py). The values are mpmath's, by other rules.

test("an unevaluated integral has the digits asked for, or refuses, by every way of asking; the precision goes to every constant", () => {
  const refused = ["I.n(100)", "I.n(55)", "I.n(digits=16)", "N(I, 100)", "N(I, digits=30)", "numerical_approx(I, 100)", "(1 + I).n(100)", "sin(I).n(100)", "abs(I).n(100)",
    "max_symbolic(I, 1).n(100)", "(t + I).n(100)", "(I == 1).n(100)", "RealField(100)(I)", "ComplexField(100)(I)", "RealField(100)(1 + I)", "vector([I, 1]).n(100)"];
  const src = [
    "t, k = var('t k'); I = integrate(x*erf(x), x, 0, 2, hold=True); J = integrate(sin(sin(x)), x, 0, 2); S = sum(1/(k^2 + sqrt(k)), k, 1, oo)",
    "def T(f):",
    "    try: return f()",
    "    except (NotImplementedError, TypeError) as e: return type(e).__name__ + ' ' + str(e)",
    ...refused.map((s) => `print(T(lambda: ${s}))`),
    "print(J.n(), J.n(53), J.n(digits=15), N(J, digits=15), RealField(30)(J), integrate(sin(sin(x)), x, 2, 2, hold=True).n(100))",
    "print(J.n(100), N(J, digits=30), RealField(100)(J), ComplexField(100)(J + i), (J - 5/4).n(100), (t + J).n(100), integrate(sin(sin(x)), x, 2, 0).n(100))",
    "print(integrate(x^(-9/10), x, 0, 1, hold=True).n(100), integrate(exp(-x^2), x, -oo, oo, hold=True).n(100), integrate(1/(x + i), x, 0, 1, hold=True).n(100))",
    // (the last two: no node of the 100-bit rule meets the peak, and only the integrand's own terms tell of the second)
    "for h, a in ((x^3, -1), (abs(x - 1/3), 0), (1/x^2, -1), (1 + exp(-(10^6*(x - 3/10))^2), 0), (exp(-x) + 10^-6/cosh(10^6*(x - 313/1000)), 0)): print(T(lambda: integrate(h, x, a, 1, hold=True).n(100)).split(' bits: ')[-1].split('. ')[0])",
    "print((t + pi).n(100)); print((pi == 3).n(70)); print((t*sqrt(2)).n(digits=20))",
    "for f in (lambda: S.n(), lambda: S.n(100), lambda: (1 + S).n(100), lambda: (t + S).n()): print(T(f))",
  ].join("\n");
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" }).trim().split("\n");
  // (Sage 10.10 gives J.n(100) as 1.247056058244003, and RealField(100)(J) as 1.2470560582440028962736278118)
  refused.forEach((s, i) => assert.match(out[i], /^NotImplementedError cannot evaluate integrate\(x\*erf\(x\), x, 0, 2\) at \d+ bits: .+\. Its \.n\(\) gives the value in double precision, and numerical_integral /, s));
  assert.deepEqual(out.slice(refused.length), [
    "1.247056058244003 1.247056058244003 1.247056058244003 1.247056058244003 1.2470561 0.00000000000000000000000000000",
    "1.2470560582440029248838921341 1.24705605824400292488389213407 1.2470560582440029248838921341 1.2470560582440029248838921341 + 1.0000000000000000000000000000*I " +
      "-0.0029439417559970751161078659265 t + 1.2470560582440029248838921341 -1.2470560582440029248838921341",
    "10.000000000000000000000000000 1.7724538509055160272981674833 0.34657359027997265470861606073 - 0.78539816339744830961566084582*I",
    "the value is 0 or too close to it for a number of correct digits", ...Array(2).fill("halving the step does not bring the digits: a kink, a pole or a fast oscillation inside"),
    "the value in double precision is another one", "the integrand has a very narrow peak or a pole at about 0.313",
    "t + 3.1415926535897932384626433833", "3.1415926535897932385 == 3.0000000000000000000", "1.4142135623730950488*t",
    ...Array(4).fill("TypeError cannot evaluate symbolic expression numerically"),
  ]);
});

test("the digits of an unevaluated integral: what lies between or beyond the nodes, what cancels around it (review of #26787)", () => {
  const cases = [
    // a tail 10^80 wide (the integral is 2), one that diverges, poles inside
    ["II(exp(-x) + 10^80/(10^80 + x)^2, 0, oo).n(100)", "the integrand has a part far out, beyond the nodes, or the integral diverges"],
    ["II(exp(-x) + 1/10^100, 0, oo).n(100)", "the integrand has a part far out, beyond the nodes, or the integral diverges"],
    ["II(exp(-x)/(x - 150)^2, 0, 200).n(100)", "the integrand has a very narrow peak or a pole at about 150.0"],
    ["II(exp(-x)/(x^2 - 150^2), 0, 200).n(100)", "the integrand has a very narrow peak or a pole at about 150.0"],
    // cancellation outside of the integral; its small imaginary part; a double beside it
    ["(II(x^2, 0, 1) - 1/3 + 1/10^40).n(100)", "1.0000000000000000000000000000e-40"],
    ["(II(x^2, 0, 1) + 1.0).n(100)", "1.3333333333333333333333333333"],
    ["II(1 + I*x/10^20, 0, 1).n(100)", "1.0000000000000000000000000000 + 5.0000000000000000000000000000e-21*I"],
    ["log(II(-1 - I*x/10^80, 0, 1)).n(100)", "1.2500000000000000000000000000e-161 - 3.1415926535897932384626433833*I"],
    ["II(exp(I*x), -1, 1).n(100)", "1.6829419696157930133050046433"],
    ["sin(II(x, 1, 1)).n(100)", "0.00000000000000000000000000000"],
    ["exp(10^80*(II(1 + x/10^80, 0, 1) - 1)).n(100)", "1.6487212707001281468486507878"],
    ["(II(x^(-9/10), 0, 1) + 1).n(100)", "11.000000000000000000000000000"],
    // decimals in the integral are the numbers that they are, too (mpmath: 0.861212206241381209824754710496931...)
    ["II(sin(sin(0.5*x)), 0, 2).n(100)", "0.86121220624138120982475471050"],
    // and complex ones
    ["(II(x^2, 0, 1) + 1.0*I).n(100)", "0.33333333333333333333333333333 + 1.0000000000000000000000000000*I"],
    ["(0.5*I*II(sin(sin(x)), 0, 2)).n(100)", "0.62352802912200146244194606704*I"],
    ["(II(x^2, 0, 1) + CC(1, 2)).n(100)", "1.3333333333333333333333333333 + 2.0000000000000000000000000000*I"],
    ["(II(x^2, 0, 1) + ComplexField(100)(1/2, 2)).n(100)", "0.83333333333333333333333333333 + 2.0000000000000000000000000000*I"],
    ["ComplexField(100)(II(x^2, 0, 1) + CDF(1, 2))", "1.3333333333333333333333333333 + 2.0000000000000000000000000000*I"],
    ["II(x^2 + 1.0*I, 0, 1).n(100)", "0.33333333333333333333333333333 + 1.0000000000000000000000000000*I"],
    // the imaginary part is exactly 0, which no digits show: the side of the logarithm's cut isn't known
    ["log(-1 + I*(2*II(x, 0, 1) - 3*II(x^2, 0, 1))).n(100)", "the value is 0 or too close to it for a number of correct digits"],
    // a small part on an infinite range (mpmath: 2.05562358636423804926288765847...e-16 + 0.0845426889745438522390709293988...*I)
    ["II(exp(-x^2 + 12*I*x), 0, oo).n(100)", "2.0556235863642380492628876585e-16 + 0.084542688974543852239070929399*I"],
    // peaks that add 2*10^-13 and 2*10^-16 of the integral: no double shows them
    ["II(exp(sin(x)) + 10^-9*exp(-10^8*(x - 3/10)^2), 0, 1).n(100)", "the integrand has a very narrow peak or a pole at about 0.3"],
    ["II(exp(sin(x)) + 10^-9*exp(-10^14*(x - 3/10)^2), 0, 1).n(100)", "the integrand has a very narrow peak or a pole at about 0.3"],
    // one that the nodes do meet (mpmath: 1.01772453850905516027298167483...)
    ["II(1 + exp(-(100*(x - 3/10))^2), 0, 1).n(100)", "1.0177245385090551602729816748"],
    // a width that the ends lose as doubles (mpmath: 7.45624141665737908637695751156...e-13)
    ["II(sin(sin(x)), 1, 1 + 1/10^12).n(100)", "7.4562414166573790863769575116e-13"],
  ];
  const src = ["II = lambda h, a, b: integrate(h, x, a, b, hold=True)", "def T(f):", "    try: print(f())",
    "    except NotImplementedError as e: print(str(e).split(' bits: ')[-1].split('. ')[0])", ...cases.map(([s]) => `T(lambda: ${s})`)].join("\n");
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" }).trim().split("\n");
  assert.deepEqual(out, cases.map(([, want]) => want));
});
