import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// quiver with complex U or V (#3816, from the course-notebook nightly: eigenvectors from np.linalg.eig), as matplotlib
// 3.11.1 draws them. Its arrows are U + V*1j, so complex components draw (Re U - Im V, Im U + Re V) with no warning;
// with angles and scale_units both 'xy' it casts them to real (ComplexWarning) and draws the real parts. Each case
// below is checked against the same call with those real arrays, whose drawing is matplotlib's already.
const run = (program: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", program], { encoding: "utf8" });

test("quiver with complex U and V draws matplotlib's arrows (U + V*1j, or the real parts with angles and scale_units 'xy', and a ComplexWarning); complex C and the unmodelled mixed 'xy' case are refused by name", () => {
  const out = run([
    "import re, warnings, numpy as np, matplotlib.pyplot as plt",
    "def svg(u, v, **kw):",
    "    plt.close('all'); fig, ax = plt.subplots()",
    "    with warnings.catch_warnings(record=True) as w:",
    "        warnings.simplefilter('always')",
    "        try:",
    "            ax.quiver([0, 1], [0, 0], u, v, **kw); s = fig._svg()",
    "        except Exception as e:",
    "            return type(e).__name__ + ': ' + str(e), []",
    "    return re.sub(r'sbclip\\d+', 'C', s), sorted({c.category.__name__ for c in w})",
    "u, v = np.array([1+2j, 2]), np.array([0.5-1j, 1j]); u0, v0 = np.array([1+0j, 2]), np.array([0.5+0j, 0j]); uv = u + v * 1j",
    "XY = dict(angles='xy', scale_units='xy', scale=1)",
    "for name, (a, b, kw), (ra, rb, rkw) in [('uv', (u, v, {}), (uv.real, uv.imag, {})), ('xy', (u, v, XY), (u.real, v.real, XY)),",
    "        ('uv0', (u0, v0, {}), (u0.real, v0.real, {})), ('xy0', (u0, v0, XY), (u0.real, v0.real, XY)),",
    "        ('angles-xy0', (u0, v0, dict(angles='xy')), (u0.real, v0.real, dict(angles='xy')))]:",
    "    s1, w1 = svg(a, b, **kw); s2, w2 = svg(ra, rb, **rkw); print(name, s1 == s2, w1)",
    "print(svg(u, v, angles='xy')[0])",
    "plt.close('all')",
    "try: plt.quiver([0, 1], [0, 0], [1, 2], [0, 1], np.array([1j, 2]))",
    "except NotImplementedError as e: print(e)",
    "plt.close('all'); q = plt.quiver([0, 1], [0, 0], u, v); print(np.asarray(q.U).tolist())",
    // (the notebook's call: an eigenvector's components, complex with imaginary parts 0, as np.linalg.eig gives them)
    "e = np.array([0.8506508083520399 + 0j, -0.5257311121191336 + 0j])",
    "warnings.simplefilter('ignore'); plt.close('all'); fig, ax = plt.subplots(); ax.quiver(0, 0, e[0], e[1], **XY); print('sb-' in fig._svg())",
  ].join("\n"));
  assert.equal(out, [
    "uv True []",
    "xy True ['ComplexWarning']",
    "uv0 True []",
    "xy0 True ['ComplexWarning']",
    "angles-xy0 True ['ComplexWarning']",
    "NotImplementedError: quiver: complex U or V with a nonzero imaginary part and only one of angles and scale_units 'xy' is not supported by Sagebrush's matplotlib",
    "quiver: complex C is not supported by Sagebrush's matplotlib",
    "[(1+2j), (2+0j)]",
    "True",
    "",
  ].join("\n"));
});
