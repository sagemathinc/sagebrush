import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// MATLAB's besselj and bessely (lib/_matlab_special.py over lib/_special.py): what
// matlab-tests/test_special.m cannot compare with Octave (negative Z, where
// Octave's values carry rounding noise in the other part) and the cases
// Sagebrush refuses.  besseli and besselk: test/packs/bessel_bessel_int.py.

const matlab = (code: string) =>
  execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--matlab", "-c", code], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

test("besselj: negative Z above the cut, the scale argument, sizes, classes and its refusals", () => {
  const out = matlab([
    "a = besselj(0.5, -2); fprintf('%.15g %.15g\\n', real(a), imag(a));",
    "b = besselj(2, -3); fprintf('%d %.15g\\n', isreal(b), b);",
    "c = besselj(1.5, [-1 1]); fprintf('%.15g ', real(c), imag(c)); fprintf('\\n');",
    "fprintf('%.15g\\n', besselj(-3, 4)); fprintf('%.15g\\n', besselj(1, 2, 1) - besselj(1, 2));",
    "disp(size(besselj([0 1 2], [1 2 3]))); disp(size(besselj(0:3, 2))); disp(class(besselj(single(1), 2)));",
    "fprintf('%g\\n', besselj(0, Inf));",
    "fprintf('%.4g\\n', besselj(-130.90617429837465, 129.18409377916606));",
    "z = besselj(1, [1+2i 3], 1); fprintf('%.15g ', real(z), imag(z)); fprintf('\\n');",
    "try, besselj(2^50, 1+2i), catch e, disp(e.message), end",
    "try, besselj(1, 2, 3), catch e, disp(e.message), end",
    "try, besselj([0; 1], [1 2]), catch e, disp(e.message), end",
    "try, besselj(1+1i, 2), catch e, disp(e.message), end",
  ].join("\n") + "\n");
  assert.deepEqual(out.split("\n").map((l: string) => l.trim()).filter(Boolean), [
    // (J_(1/2)(-2) = e^(i pi/2) J_(1/2)(2): purely imaginary; J_2(-3) = J_2(3), real)
    "0 0.513016136561828",
    "1 0.486091260585891",
    "0 0.240297839123427 -0.240297839123427 0",
    "-0.430171473875622",
    "0",
    "1     3", "1     4", "single",
    "NaN",
    // (beside a zero, where the two terms of the connection formula cancel: mpmath's -1.43661239e-16)
    "-1.437e-16",
    // (mpmath at 60 digits, here and below)
    "0.174832549914787 0.339058958525936 0.136754729095332 0",
    "besselj: Sagebrush covers orders up to 2^44.",
    "besselj: scale must be 0 or 1.",
    "besselj: nu and Z must be the same size, or one of them a scalar.",
    "besselj: nu must be real.",
  ]);
});

test("bessely: negative Z above the cut, zero, negative orders, the scale argument, sizes, classes and its refusals", () => {
  const out = matlab([
    "a = bessely(0.5, -2); fprintf('%.15g %.15g\\n', real(a), imag(a));",
    "b = bessely(2, -3); fprintf('%d %.15g %.15g\\n', isreal(b), real(b), imag(b));",
    "fprintf('%g ', bessely([0 1 -1 -2 -0.5 -0.3 -0.7], 0)); fprintf('\\n');",
    "fprintf('%.15g\\n', bessely(-0.5, 2)); fprintf('%.15g\\n', besselj(-0.5, 2)); fprintf('%.15g\\n', bessely(1, 2, 1) - bessely(1, 2));",
    "fprintf('%g %g %.15g\\n', bessely(1000, 1), bessely(-1000.5, 1), bessely(171, 2));",
    "disp(size(bessely([0 1 2], [1 2 3]))); disp(size(bessely(0:3, 2))); disp(class(bessely(single(1), 2)));",
    "fprintf('%g\\n', bessely(0, Inf));",
    "z = bessely(171.50000000000003, -1.8); fprintf('%.17g %.17g\\n', real(z), imag(z));",
    "fprintf('%.4g\\n', bessely(-46.384401075334324, 45.581111665644976));",
    "z = bessely(1, 1+2i); fprintf('%.15g %.15g\\n', real(z), imag(z));",
    "try, bessely(2^50, 1+2i), catch e, disp(e.message), end",
    "try, bessely(1, 2, 3), catch e, disp(e.message), end",
    "try, bessely([0; 1], [1 2]), catch e, disp(e.message), end",
    "try, bessely(1+1i, 2), catch e, disp(e.message), end",
    "try, bessely(1, int8(2)), catch e, disp(e.message), end",
  ].join("\n") + "\n");
  assert.deepEqual(out.split("\n").map((l: string) => l.trim()).filter(Boolean), [
    // (Y_(1/2)(-2) = e^(-i pi/2) Y_(1/2)(2), purely imaginary (Octave's real part is about -7e-16); Y_2(-3) = Y_2(3) + 2i J_2(3))
    "0 -0.234785710406248",
    "0 -0.160400393484924 0.972182521171782",
    // (Octave's values at 0: the parity sign at negative integers, 0 at negative half-integers, -sign(cos(nu pi)) otherwise)
    "-Inf -Inf Inf -Inf 0 -Inf Inf",
    "0.513016136561828", "-0.234785710406248", "0",
    // (Y_1000(1) is about -1.4e2865 and Y_(-1000.5)(1) about 5.2e-2871; Octave gives Inf+Infi for the first and for Y_171(2))
    "-Inf 0 -2.32373628765076e+306",
    "1     3", "1     4", "single",
    "NaN",
    // (the hardening review's CORR-F00-1: the real part cos(nu pi) Y_nu(1.8) is a double, -1.9058365700442774e302 at 100 digits)
    "-1.9058365700442772e+302 -Inf",
    // (the same: 9.53686139e-17)
    "9.537e-17",
    "-1.08946985520428 1.31495146453227",
    "bessely: Sagebrush covers orders up to 2^44.",
    "bessely: scale must be 0 or 1.",
    "bessely: nu and Z must be the same size, or one of them a scalar.",
    "bessely: nu must be real.",
    "Undefined function 'bessely' for input arguments of type 'int8'.",
  ]);
});

test("besseli and besselk: mpmath's values, negative Z above the cut, the scale argument, the ends, classes and refusals", () => {
  const out = matlab([
    "fprintf('%.14g ', besseli([0 1 2.5], 3), besselk([0 1 2.5], 3)); fprintf('\\n');",
    "fprintf('%.14g ', besseli(1, [1 1000], 1), besselk(1, [1 1000], 1)); fprintf('\\n');",
    "a = besseli(0.5, -2); fprintf('%.14g %.14g\\n', real(a), imag(a)); b = besselk(2, -3); fprintf('%.14g %.14g\\n', real(b), imag(b));",
    "fprintf('%d ', isreal(besseli(2, -3)), isreal(besselk(2, 3)), isreal(besselk(2, -3))); fprintf('\\n');",
    "fprintf('%g ', besseli(1, [0 Inf]), besselk(1, [0 Inf])); fprintf('\\n');",
    "disp(size(besseli(zeros(0, 2), 1))); disp(class(besselk(single(1), 2))); disp(size(besseli((0:2)', 1)));",
    "try, besselk(1, 2, 3), catch e, disp(e.message), end",
    "try, besselk([0; 1], [1 2]), catch e, disp(e.message), end",
    "try, besseli(1), catch e, disp(e.message), end",
  ].join("\n") + "\n");
  assert.deepEqual(out.split("\n").map((l: string) => l.trim()).filter(Boolean), [
    "4.880792585865 3.9533702174026 1.515339446682 0.034739504386279 0.040156431128194 0.084060631974117",
    "0.20791041534971 0.012610930256929 1.6361534862633 0.03964813081296",
    "0 2.0462368630891",
    "0.061510458471742 -7.0535429101739",
    "1 1 0",
    "0 Inf Inf 0",
    "0     2",
    "single",
    "3     1",
    "besselk: scale must be 0 or 1.",
    "besselk: nu and Z must be the same size, or one of them a scalar.",
    "Not enough input arguments.",
  ]);
});

test("besseli, besselk and besselh: values, the scale argument, the cut, zero and infinity, sizes, classes and refusals", () => {
  const p = (e: string) => `z = ${e}; fprintf('%.15g ', real(z), imag(z)); fprintf('\\n');`;
  const out = matlab([
    p("besseli(1, [2 1+2i])"), p("besseli(1, -2+1i, 1)"), p("besseli(0.5, -4)"),
    p("besselk(1.5, [2 1+2i])"), p("besselk(1, 2, 1)"), p("besselk(1, -2)"),
    p("besselh(0, 1)"), p("besselh(0, 2, 1)"), p("besselh(1, 1, 1+2i, 1)"), p("besselh(1, 2, 1+2i, 1)"),
    "disp([besseli(0, [0 Inf]) besselk(0, [0 Inf]) besseli(0, Inf, 1)]); disp(besselh(0, 0));",
    "disp([isreal(besseli(1, -2)) isreal(besselk(1, 2)) isreal(besselk(1, -2)) isreal(besselh(1, 2))]);",
    "disp(size(besseli([1 2 3], 1))); disp(size(besselk(1, zeros(0, 3)))); disp(class(besselh(1, single(2))));",
    ...["besselh(0, 3, 1)", "besselh(0)", "besselh(0, 1, 2, 3)", "besselh(0, 1, 2, 0, 0)", "besseli(1i, 1)", "besseli([1 2], [1 2 3])", "besseli(1e15, 1i)", "besselk(1, int8(1))"]
      .map((e) => `try, ${e}, catch e, disp(e.message), end`),
  ].join("\n") + "\n");
  assert.deepEqual(out.split("\n").map((l: string) => l.trim()).filter(Boolean), [
    // (mpmath at 60 digits)
    "1.59063685463733 -0.0799326941677761 0 0.790623392553428",
    "-0.136754729095332 0.174832549914787",
    "0 10.8871017985884",
    "0.179906657952092 -0.376272169345698 0 -0.10262602586821",
    "1.03347684706869 0",
    "-0.139865881816522 -4.99713305705781",
    "0.765197686557967 0.088256964215677",
    "0.765197686557967 -0.088256964215677",
    "-0.583319776670924 -0.171666849037602",
    "-0.0485304760188403 0.450417202435145",
    "1   Inf   Inf     0     0", "1.0000 -    Infi",
    "1   1   0   0",
    "1     3", "0     3", "single",
    "besselh: K must be 1 or 2.", "Not enough input arguments.", "besselh: scale must be 0 or 1.", "Too many input arguments.",
    "besseli: nu must be real.", "besseli: nu and Z must be the same size, or one of them a scalar.",
    "besseli: Sagebrush covers orders up to 2^44.", "Undefined function 'besselk' for input arguments of type 'int8'.",
  ]);
});
