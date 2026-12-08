import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// quiver with complex U or V (#3816, from the course-notebook nightly: eigenvectors from np.linalg.eig), as matplotlib
// 3.11.1 draws them. Its arrows are U + V*1j, so complex components draw (Re U - Im V, Im U + Re V) with no warning;
// with angles or scale_units 'xy' it casts them to real (ComplexWarning: two with angles 'xy' alone, else one), which
// for imaginary parts of 0 (the notebook's eigenvectors) draws the real parts. Each case below is checked against
// the same call with those real arrays, whose drawing is matplotlib's already; the warning lists are matplotlib's.
const run = (program: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", program], { encoding: "utf8" });

test("quiver with complex U and V draws matplotlib's arrows (U + V*1j; the real parts with 'xy' and imaginary parts 0, with its ComplexWarnings); masked entries filled with 1; what isn't modelled refused by name", () => {
  const out = run([
    "import re, warnings, numpy as np, matplotlib.pyplot as plt",
    "nan, inf = float('nan'), float('inf')",
    "def svg(f):",
    "    plt.close('all')",
    "    with warnings.catch_warnings(record=True) as w:",
    "        warnings.simplefilter('always')",
    "        try:",
    "            f(); s = plt.gcf()._svg()",
    "        except Exception as e:",
    "            return type(e).__name__ + ': ' + str(e), []",
    "    return re.sub(r'sbclip\\d+', 'C', s), [c.category.__name__ for c in w]",
    "def q(u, v, **kw):",
    "    return lambda: plt.gca().quiver([0, 1], [0, 0], u, v, **kw)",
    "u, v = np.array([1+2j, 2]), np.array([0.5-1j, 1j]); u0, v0 = np.array([1+0j, 2]), np.array([0.5+0j, 0j]); uv = u + v * 1j",
    "XY = dict(angles='xy', scale_units='xy', scale=1)",
    "un, vn = np.array([1+0j, complex(1, nan)]), np.array([0.5+0j, 1+0j])",
    "for name, f, g in [('uv', q(u, v), q(uv.real, uv.imag)), ('uv0', q(u0, v0), q(u0.real, v0.real)),",
    "        ('xy0', q(u0, v0, **XY), q(u0.real, v0.real, **XY)), ('angles-xy0', q(u0, v0, angles='xy'), q(u0.real, v0.real, angles='xy')),",
    "        ('units-xy0', q(u0, v0, scale_units='xy', scale=1), q(u0.real, v0.real, scale_units='xy', scale=1)),",
    // (an arrow whose imaginary part only isn't finite: masked, as matplotlib's masked_invalid)
    "        ('masked-imag', q(un, vn), q(np.array([1., nan]), np.array([0.5, 1.])))]:",
    "    s1, w1 = svg(f); s2, w2 = svg(g); print(name, s1 == s2, w1)",
    "for f in (q(u, v, **XY), q(u, v, angles='xy'), q(np.array([1e308, 1], dtype=complex), np.array([-1e308j, 0j]), scale=1),",
    "          q(np.array([3e38, 1], dtype=np.complex64), np.array([-3e38j, 0j], dtype=np.complex64))):",
    "    print(svg(f)[0])",
    // (an error filter: the refusal, not the warning, for what isn't modelled)
    "with warnings.catch_warnings():",
    "    warnings.simplefilter('error', np.exceptions.ComplexWarning)",
    "    try: plt.close('all'); plt.gca().quiver(1, 1, 2+4j, 0, angles='xy', scale=1)",
    "    except Exception as e: print(type(e).__name__)",
    "plt.close('all')",
    "try: plt.quiver([0, 1], [0, 0], [1, 2], [0, 1], np.array([1j, 2]))",
    "except NotImplementedError as e: print(e)",
    "plt.close('all'); h = plt.quiver([1+2j, complex(2, inf)], [complex(nan, 3), 1j]); print(np.asarray(h.U).tolist(), np.asarray(h.V).tolist())",
    // (the notebook's call: an eigenvector's components, complex with imaginary parts 0, as np.linalg.eig gives them)
    "e = np.array([0.8506508083520399 + 0j, -0.5257311121191336 + 0j])",
    "s1, w1 = svg(lambda: plt.gca().quiver(0, 0, e[0], e[1], **XY)); s2, _ = svg(lambda: plt.gca().quiver(0, 0, e[0].real, e[1].real, **XY))",
    "arrows = lambda s: len(re.findall(r'<path d=\"M[^\"]*Z\" fill', s))",
    "plt.close('all'); print('notebook', s1 == s2, w1, arrows(s1), arrows(plt.figure()._svg()))",
  ].join("\n"));
  const refuse = "NotImplementedError: quiver: complex U or V with a nonzero imaginary part and angles or scale_units 'xy' is not supported by Sagebrush's matplotlib";
  const overflow = "NotImplementedError: quiver: complex U and V whose arrows U + V*1j overflow are not supported by Sagebrush's matplotlib";
  assert.equal(out, [
    "uv True []",
    "uv0 True []",
    "xy0 True ['ComplexWarning']",
    "angles-xy0 True ['ComplexWarning', 'ComplexWarning']",
    "units-xy0 True ['ComplexWarning']",
    "masked-imag True []",
    refuse,
    refuse,
    overflow,
    overflow,
    "NotImplementedError",
    "quiver: complex C is not supported by Sagebrush's matplotlib",
    "[(1+2j), (1+0j)] [(1+0j), 1j]",
    "notebook True ['ComplexWarning'] 1 0",
    "",
  ].join("\n"));
});

test("quiver's arrows in NumPy's dtype for U + V*1j: complex64 (float32 lengths) or complex128, as matplotlib 3.11.1 draws them and scales them (Codex and TESTS on #6368)", () => {
  // (float16 isn't in Sagebrush's NumPy yet; complex64 U and V of each dtype: matplotlib's q.scale when autoscaled, and an arrow or a dot at a length within
  // float32's rounding of minlength; with scale_units given its lengths are float64 again. Real float32 U and V are
  // float32 lengths too. With angles 'xy' and scale given, one ComplexWarning, two without a scale)
  const out = run([
    "import re, warnings, numpy as np, matplotlib.pyplot as plt",
    "def kind(**kw):",
    "    s = plt.gcf()._svg(); d = re.findall(r'<path d=\"(M[^\"]*Z)\" fill', s)[-1]",
    "    return 'arrow' if len(re.findall('[ML]', d)) == 7 else 'dot'",
    "FIX = dict(scale=8, width=0.125, minlength=1.00000003)",
    "u = np.array([2**-24 * 1j], dtype=np.complex64)",
    "for d in (np.int8, np.int16, np.bool_, np.float32, np.float64):",
    "    v = np.ones(1, dtype=d); plt.close('all')",
    "    sc = float(plt.gca().quiver(u, v).scale); plt.close('all')",
    "    plt.gca().quiver(u, v, **FIX); a = kind(); plt.close('all')",
    "    plt.gca().quiver(u, v, scale_units='width', **FIX); b = kind()",
    "    print(np.dtype(d).name, repr(sc), a, b)",
    "for d in (np.float32, np.float64):",
    "    plt.close('all'); plt.gca().quiver(np.ones(1, d), np.zeros(1, d), **FIX); print(np.dtype(d).name, kind())",
    // (a float32 mean whose products round with 1.8 cast to float32 first: TESTS on #6368)
    "plt.close('all'); print(repr(float(plt.gca().quiver(np.array([1e-3-2j], np.complex64), np.array([1], np.complex64)).scale)))",
    // (NumPy's complex abs, not math.hypot's correctly rounded one: 0.7615773043252122 here, for complex128 and
    // float64 alike; TESTS on #6368)
    "for u, v in ((np.array([0.3+0.7j], np.complex64), np.zeros(1, np.int8)), (np.array([0.30000001192092896]), np.array([0.699999988079071]))):",
    "    plt.close('all'); print(repr(float(plt.gca().quiver(u, v).scale)))",
    "for kw in (dict(angles='xy', scale=1), dict(angles='xy', scale_units='width')):",
    "    plt.close('all')",
    "    with warnings.catch_warnings(record=True) as w:",
    "        warnings.simplefilter('always'); plt.gca().quiver([1, 2], [1, 1], [1+0j, 2+0j], [1, 1], **kw)",
    "    print(len(w))",
  ].join("\n"));
  assert.equal(out, [
    "int8 18.00000107288361 arrow arrow",
    "int16 18.00000107288361 arrow arrow",
    "bool 18.00000107288361 arrow arrow",
    "float32 18.000000000000004 arrow dot",
    "float64 18.00000107288361 arrow arrow",
    "float32 arrow",
    "float64 dot",
    "18.000007629394535",
    "13.708391477853823",
    "13.708391477853823",
    "1",
    "2",
    "",
  ].join("\n"));
});
