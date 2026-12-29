import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// sagebrush.world: solids and sheets given by a formula, as the viewer gets them (web/solid3d.js); the light of points and
// lines on a dark ground (web/glow3d.js). What the shader does with a formula is checked here on the formula's own list, by an
// evaluator written for this test; the pictures themselves in web/test-world3d.mjs.
const cli = (...args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const g = globalThis as any;
g.window = {};
new Function(readFileSync(__dirname + "/../../web/viewer3d.js", "utf8"))();
const { SagebrushViewer3d: { checkScene, LIMITS }, SagebrushSolid3d: S, SagebrushMaterial3d: M, SagebrushGlow3d: G } = g.window;

function value(f: (number | string)[], p: number[]): number {
  const s: number[] = [];
  for (const t of f) {
    if (typeof t === "number") { s.push(t); continue; }
    if ("xyz".includes(t)) { s.push(p["xyz".indexOf(t)]); continue; }
    if (t === "dist") { const [a, b, c] = s.splice(-3); s.push(Math.hypot(p[0] - a, p[1] - b, p[2] - c)); continue; }
    if (t[0] === "^") { s.push(s.pop()! ** Number(t.slice(1))); continue; }
    const one: any = { neg: (a: number) => -a, sqrt: Math.sqrt, sin: Math.sin, cos: Math.cos, exp: Math.exp, log: Math.log, abs: Math.abs };
    if (one[t]) { s.push(one[t](s.pop()!)); continue; }
    const [a, b] = s.splice(-2);
    s.push(({ "+": a + b, "-": a - b, "*": a * b, "/": a / b, min: Math.min(a, b), max: Math.max(a, b) } as any)[t]);
  }
  assert.equal(s.length, 1);
  return s[0];
}
const taken = (s: any) => assert.equal(checkScene(s), null);
const refused = (s: any, why = /^(has|is) /) => assert.match(String(checkScene(s)), why, JSON.stringify(s).slice(0, 300));
const near = (a: number, b: number, e = 1e-9) => assert.ok(Math.abs(a - b) <= e * Math.max(1, Math.abs(b)), `${a} is not ${b}`);
const P = [[0.3, -0.7, 0.2], [1.1, 0.4, -0.9], [-0.6, 0.5, 1.3]];

const PLAIN = `
import json
from sagebrush.world import *
r2 = x**2 + y**2 + z**2
f = dist((1, 0, 0)) * dist((-1, 0, 0))
G = [solid(r2 <= 1, material="glass"), solid(f <= 1.5) + sheet(f <= 1.5), solid(abs(sin(3*x)*cos(2*y)) - 1/(2 + z**2) <= 0, r2 <= 4),
     solid(f <= 1.5).rotateZ(0.7).translate(1, 2, 3).scale(2), solid(r2 <= 1).scale(1, 2, 3), solid(dist((1, 2, 3)) <= 1).scale(1, 2, 3),
     solid(exp(x) + log(2 + y) - sqrt(z + 5) + 2**z <= 1, (x, -1, 1), (y, -1, 1), (z, -1, 1)), solid(z >= 0, z <= 1, x**2 + y**2 <= 1),
     solid((r2 <= 1) | (dist((3, 0, 0)) <= 1))]
for g in G: print(json.dumps(g._scene()))
`;

test("a formula reaches the viewer as it was written, also turned, moved and stretched; the viewer takes every one", () => {
  const scenes = cli("-c", PLAIN).trim().split("\n").map((l) => JSON.parse(l));
  scenes.forEach(taken);
  const f = scenes.map((s) => s.objects[0].f), d = (p: number[], q: number[]) => Math.hypot(...p.map((v, i) => v - q[i]));
  const ab = (p: number[]) => d(p, [1, 0, 0]) * d(p, [-1, 0, 0]) - 1.5;
  for (const p of P) {
    const [x, y, z] = p, r2 = x * x + y * y + z * z;
    near(value(f[0], p), r2 - 1);
    near(value(f[1], p), ab(p));
    near(value(scenes[1].objects[1].f, p), ab(p));
    near(value(f[2], p), Math.max(Math.abs(Math.sin(3 * x) * Math.cos(2 * y)) - 1 / (2 + z * z), r2 - 4));
    // (the place it came from: back from the stretching by 2, the move, the turn)
    const [u, v, w] = [x / 2 - 1, y / 2 - 2, z / 2 - 3], c = Math.cos(0.7), s = Math.sin(0.7);
    near(value(f[3], p), ab([u * c + v * s, v * c - u * s, w]));
    near(value(f[4], p), x * x + y * y / 4 + z * z / 9 - 1);
    near(value(f[5], p), d([x, y / 2, z / 3], [1, 2, 3]) - 1);
    near(value(f[6], p), Math.exp(x) + Math.log(2 + y) - Math.sqrt(z + 5) + 2 ** z - 1);
    near(value(f[7], p), Math.max(-z, z - 1, x * x + y * y - 1));
    near(value(f[8], p), Math.min(r2 - 1, d(p, [3, 0, 0]) - 1));
  }
});

test("in Sage a symbolic condition gives the same, and x stays Sage's own", () => {
  const out = cli("--sage", "-c", `
import json
from sagebrush.world import *
t = (1 + sqrt(5))/2
print(json.dumps(solid(4*(t^2*x^2 - y^2)*(t^2*y^2 - z^2)*(t^2*z^2 - x^2) >= (1 + 2*t)*(x^2 + y^2 + z^2 - 1)^2, x^2 + y^2 + z^2 <= 3)._scene()['objects'][0]['f']))
print(json.dumps(solid(x^2 + dist((0, 1, 0)) <= 2/3, tan(x) <= 1, z^2 <= 1)._scene()['objects'][0]['f']))
print(diff(x^3, x), type(x).__name__)
`).trim().split("\n");
  const [barth, mixed] = out.map((l, i) => (i < 2 ? JSON.parse(l) : null)), t2 = ((1 + 5 ** 0.5) / 2) ** 2, t = (1 + 5 ** 0.5) / 2;
  for (const p of P) {
    const [x, y, z] = p, r = x * x + y * y + z * z;
    near(value(barth, p), Math.max((1 + 2 * t) * (r - 1) ** 2 - 4 * (t2 * x * x - y * y) * (t2 * y * y - z * z) * (t2 * z * z - x * x), r - 3), 1e-8);
    near(value(mixed, p), Math.max(x * x + Math.hypot(x, y - 1, z) - 2 / 3, Math.sin(x) / Math.cos(x) - 1, z * z - 1));
  }
  assert.equal(out[2], "3*x^2 Expression");
});

test("the box found holds the whole solid and little more; what can't be drawn is refused in words", () => {
  const out = JSON.parse(cli("-c", `
import json, random
from sagebrush.world import *
from sagebrush import world as W
r2 = x**2 + y**2 + z**2
boxes = [solid(c, *more).all()[0].box for c, *more in [(r2 <= 1,), (dist((100, 0, 0)) <= 1,), (x**4 + y**4 + z**4 - r2 <= 0,), (r2 <= 1e-4,), (r2 <= 9e4,), (sum(1/dist(p) for p in [(1, 1, 1), (-1, -1, 1)]) >= 2,),
                                                          (x**2 + y**2 <= z**2, z >= 0, z <= 2)]]
# (two ranges given, equal or not, and the third found)
boxes += [solid(z**2 <= 1, (x, -1, 1), (y, -1, 1)).all()[0].box, solid(x**2 <= 4, (y, -1, 1), (z, -1, 1)).all()[0].box]
said = []
for what in (lambda: solid(x**2 + y**2 <= 1), lambda: solid(r2 <= -1), lambda: solid(0 <= z <= 1), lambda: solid(r2), lambda: solid(r2 == 1), lambda: solid(r2 <= 1, colour=3),
             lambda: solid(r2 <= 1, material='wood'), lambda: solid(), lambda: solid(3 <= 4), lambda: sheet(r2 <= 1, levels=range(17)), lambda: solid(sum(dist((k, 0, 0)) for k in range(90)) <= 1e4)):
    try: what(); said.append('')
    except (TypeError, ValueError) as e: said.append(str(e))
# bounds of a formula on a box against its values there
random.seed(5)
F = [x*y - z**3, sin(4*x) * cos(y - z), exp(x) / (2 + y**2), abs(x - y) - sqrt(z + 9), dist((1, 2, 0)) * dist((0, 0, 1)) - 1/dist((5, 5, 5)), 1 / (x - y), x**5 - log(z + 9)]
wrong = 0
for f in F:
    for k in range(60):
        b = tuple(tuple(sorted((random.uniform(-3, 3), random.uniform(-3, 3)))) for i in range(3))
        lo, hi = W._bound(f, b)
        for j in range(25):
            v = W._value(f, tuple(random.uniform(*r) for r in b))
            wrong += not lo - 1e-9 * abs(lo) - 1e-12 <= v <= hi + 1e-9 * abs(hi) + 1e-12
print(json.dumps([boxes, said, wrong]))
`));
  const [boxes, said, wrong] = out;
  const true_: number[][][] = [
    [[-1, 1], [-1, 1], [-1, 1]], [[99, 101], [-1, 1], [-1, 1]],
    // (x^4 - x^2 is least, -1/4, twice: x^4 - x^2 = 1/2 at the farthest)
    Array(3).fill([-1, 1].map((s) => s * Math.sqrt((1 + Math.sqrt(3)) / 2))),
    Array(3).fill([-0.01, 0.01]), Array(3).fill([-300, 300]),
  ];
  true_.forEach((t, i) => t.forEach(([a, b], k) => {
    const [u, v] = boxes[i][k], w = b - a;
    assert.ok(u <= a && u >= a - 0.12 * w && v >= b && v <= b + 0.12 * w, `box ${i}, axis ${k}: ${u} to ${v} for ${a} to ${b}`);
  }));
  assert.ok(boxes[6][2][0] >= -0.1 && boxes[6][2][1] >= 2);
  for (const [box, k, r] of [[boxes[7], 2, 1], [boxes[8], 0, 2]] as [number[][], number, number][]) box.forEach(([u, v], i) => {
    if (i !== k) return assert.deepEqual([u, v], [-1, 1]);
    assert.ok(u <= -r && u >= -1.24 * r && v >= r && v <= 1.24 * r, `the axis left out: ${u} to ${v}`);
  });
  const words = [/go on for ever/, /no point satisfies/, /one by one/, /conditions such as/, /implicit_plot3d/, /unexpected option 'colour'/, /material must be one of/, /needs a condition/, /conditions such as|always/, /levels must be/, /implicit_plot3d draws it/];
  assert.equal(said.length, words.length);
  words.forEach((w, i) => assert.match(said[i], w));
  assert.equal(wrong, 0, "values outside the bounds");
});

test("the viewer refuses every formula and value it doesn't know", () => {
  const scene = (o: any, more: any = {}) => ({ version: 1, lo: [-1, -1, -1], hi: [1, 1, 1], scale: [1, 1, 1], objects: [{ type: "solid", f: ["x", 1, "-"], bounds: [-1, 1, -1, 1, -1, 1], color: "#ffffff", ...o }], ...more });
  taken(scene({}));
  taken(scene({ f: ["x", "$t", "-"] }, { values: { t: 0.5 } }));
  const bad: any[] = [
    { f: [] }, { f: "x" }, { f: ["x", "y"] }, { f: ["-"] }, { f: ["x", "eval"] }, { f: ["x", "constructor"] }, { f: ["x", "__proto__"] }, { f: ["x", "^25"] }, { f: ["x", "^1"] },
    { f: ["x", null, "-"] }, { f: ["x", NaN, "-"] }, { f: ["x", 1e31, "-"] }, { f: ["x", 0, 0, "dist"] }, { f: ["$t"] }, { f: ["x;discard", 1, "-"] }, { f: Array(25).fill("x").concat(Array(24).fill("+")) },
    { f: Array(201).fill(1).concat(Array(200).fill("+")) }, { f: [["x"], 1, "-"] }, { material: "wood" }, { material: "toString" }, { color: "red" }, { bounds: [0, 0, 0, 1, 0, 1] }, { steps: 1000 }, { steps: 20.5 },
    { type: "sheet" }, { type: "sheet", at: [0, 0, 0], u: [0, 0, 0], v: [0, 1, 0] }, { type: "sheet", at: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], levels: Array(17).fill(0) }, { type: "sheet", at: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], net: "blue" },
  ];
  for (const o of bad) refused(scene(o));
  for (const values of [{ t: "1" }, { t: Infinity }, { "t t": 1 }, { __proto__x: 1, t: null }, [1], Object.fromEntries(Array.from({ length: 33 }, (_, i) => ["v" + i, 1]))]) refused(scene({}, { values }));
  // (the work of all solids together)
  const long = ["x", ...Array(60).fill(["y", "+"]).flat(), 1, "-"], s = scene({ f: long, steps: 160 });
  taken(s);
  s.objects.push(...Array(3).fill(s.objects[0]));
  refused(s, /too much work/);
});

test("points and lines glow on a dark ground only, unless it is said otherwise", () => {
  const scenes = cli("-c", `
import json
from sage_plot3d import line3d, point3d
a, b = line3d([(0, 0, 0), (1, 1, 1)]), point3d((0, 0, 0))
for g in (a + b, (a + b)._with({'background': 'night'}), (a + b)._with({'background': '#102030', 'alive': False}), (a + b)._with({'background': 'white'}),
          line3d([(0, 0, 0), (1, 1, 1)], glow=0, background='night') + b, line3d([(0, 0, 0), (1, 1, 1)], glow=0.5) + b):
    print(json.dumps(g._scene()))
`).trim().split("\n").map((l) => JSON.parse(l));
  scenes.forEach(taken);
  assert.deepEqual(scenes.map((s) => s.objects.map((o: any) => o.glow)), [[undefined, undefined], [1, 1], [1, 1], [undefined, undefined], [0, 1], [0.5, undefined]]);
  assert.deepEqual(scenes.map((s) => [s.background, s.ink, s.alive]), [[undefined, undefined, undefined], ["#070813", "#f6f4ff", undefined], ["#102030", "#f6f4ff", false], ["#ffffff", "#1d1c24", undefined], ["#070813", "#f6f4ff", undefined], [undefined, undefined, undefined]]);
  const s = scenes[1];
  for (const glow of [3, -1, NaN, "1"]) refused({ ...s, objects: [{ ...s.objects[0], glow }] }, /glow/);
  refused({ ...s, objects: [{ type: "points", pos: Array(3 * LIMITS.glows + 3).fill(0), color: "#ffffff", glow: 1 }] }, /glowing/);
  refused({ ...s, alive: 1 }, /alive/);
  // (a curve's light in longer pieces: no part of it left out)
  const q: number[] = [];
  for (let i = 0; i < 1000; i++) q.push(i / 1000, 0, 0, (i + 1) / 1000, 0, 0);
  q.push(5, 5, 5, 6, 6, 6);
  const pieces = G.joined(q, 0.025);
  assert.ok(pieces.length < 60);
  assert.deepEqual([pieces[0][0], pieces.at(-2)[3], pieces.at(-1).slice(0, 6)], [0, 1, [5, 5, 5, 6, 6, 6]]);
  for (let i = 1; i < pieces.length - 1; i++) assert.equal(pieces[i][0], pieces[i - 1][3]);
});

test("the names of the materials are the same in Python and in the viewer", () => {
  assert.deepEqual(JSON.parse(cli("-c", "import json; from sagebrush.world import MATERIALS; print(json.dumps(MATERIALS))")), Object.keys(M.NAMES));
  assert.deepEqual(S.MATERIALS, M.NAMES);
});
