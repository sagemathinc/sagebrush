import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// The familiar things of 3D scenes (lib/sagebrush/things.py): every thing's scene is one the 3D view accepts, small, and
// the same each time; a stair's steps are as asked; and a wrong argument is refused in words.
const cli = (...args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8", maxBuffer: 1 << 26 });
const g = globalThis as any;
g.window = {};
new Function(readFileSync(__dirname + "/../../web/viewer3d.js", "utf8"))();
const { checkScene } = g.window.SagebrushViewer3d;

type Scene = { lo: number[]; hi: number[]; scale: number[]; frame: boolean; objects: { type: string; pos: number[]; idx: number[]; colors?: number[]; flat?: boolean }[] };
const scenes = (exprs: Record<string, string>): Record<string, Scene> =>
  JSON.parse(cli("-c", `import json, math\nfrom sagebrush.things import *\nprint(json.dumps({${Object.entries(exprs).map(([k, e]) => `${JSON.stringify(k)}: (${e})._scene()`).join(", ")}}, separators=(',', ':')))`));
const triangles = (s: Scene) => s.objects.reduce((n, o) => n + o.idx.length / 3, 0);

const ALL: Record<string, string> = {
  ground: "ground()", hills: "ground(height=3)", disk: "ground(8, height=lambda x, y: x*y/20, kind='disk')",
  house: "house()", plain: "house(chimney=False, windows=0, door=False)", long: "house(9, 5, 6, windows=5)", cabin: "house(0.05, 0.04, 0.05, windows=1)",
  stairs: "stairs()", spiral: "stairs(24, turn=2*math.pi)", clockwise: "stairs(6, turn=-1)",
  stand: "person()", wave: "person(pose='wave')", sit: "person(1.2, pose='sit', color='goldenrod')",
};
for (const kind of ["round", "golden", "fir", "bare"]) for (const seed of [1, 2, 3, -5, 10 ** 12]) ALL[`${kind} ${seed}`] = `plant(5, ${seed}, ${JSON.stringify(kind)})`;

test("every thing is a scene the 3D view accepts, stands on z = 0, is within its size, and is the same each time", () => {
  const S = scenes(ALL);
  for (const [name, s] of Object.entries(S)) {
    assert.equal(checkScene(s), null, name);
    assert.ok(s.objects.length > 0 && s.objects.every((o) => o.type === "mesh"), name);
    // (true proportions: one scale on all three axes)
    assert.ok(Math.max(...s.scale) - Math.min(...s.scale) < 1e-9, name + ": " + s.scale);
    const earth = /ground|hills|disk/.test(name);
    assert.equal(s.frame, !earth, name);
    if (!earth) assert.ok(s.lo[2] === 0, `${name} stands at ${s.lo[2]}`);
    for (const o of s.objects) for (let t = 0; t < o.idx.length; t += 3) {
      const P = [0, 1, 2].map((k) => o.pos.slice(3 * o.idx[t + k], 3 * o.idx[t + k] + 3).join());
      assert.equal(new Set(P).size, 3, `${name}: a triangle with two corners at one place`);
    }
    const most = / /.test(name) ? 1500 : /house|plain/.test(name) ? 300 : /stand|wave|sit/.test(name) ? 660 : 2000;
    assert.ok(triangles(s) <= most, `${name}: ${triangles(s)} triangles, more than ${most}`);
  }
  for (const [name, h] of [["house", null], ["round 1", 5], ["golden 2", 5], ["fir 3", 5], ["bare 1", 5], ["stand", 1.75]] as const)
    if (h !== null) assert.ok(Math.abs(S[name].hi[2] - h) < 0.002, `${name} is ${S[name].hi[2]} high`);
  assert.deepEqual(scenes(ALL), S);
  for (const kind of ["round", "golden", "fir", "bare"]) assert.notDeepEqual(S[kind + " 1"], S[kind + " 2"], kind);
  // one of each, in one scene
  const all = scenes({ all: "ground() + house() + sum(plant(kind=k) for k in ('round', 'golden', 'fir', 'bare')) + stairs() + sum(person(pose=p) for p in ('stand', 'wave', 'sit'))" }).all;
  assert.equal(checkScene(all), null);
  assert.ok(JSON.stringify(all).length < 200_000, `${JSON.stringify(all).length} bytes`);
});

test("the surfaces of a house, stairs, the ground and crowns are closed: every inner edge has a triangle on both sides, the same way round", () => {
  const S = scenes({ roof: "house(windows=0, door=False, chimney=False)", straight: "stairs(3)", spiral: "stairs(24, turn=2*math.pi)", crown: "plant()", ground: "ground()", valley: "ground(height=lambda x, y: -6)", disk: "ground(kind='disk')", low: "ground(height=lambda x, y: -1, kind='disk')" });
  const open = (objects: Scene["objects"]) => {
    const seen = new Map<string, number>();
    for (const o of objects) for (let t = 0; t < o.idx.length; t += 3) {
      const P = [0, 1, 2].map((k) => o.pos.slice(3 * o.idx[t + k], 3 * o.idx[t + k] + 3).join());
      for (let k = 0; k < 3; k++) { const a = P[k], b = P[(k + 1) % 3], e = a < b ? a + "|" + b : b + "|" + a; seen.set(e, (seen.get(e) ?? 0) + (a < b ? 1 : -1)); }
    }
    return [...seen.values()].filter((n) => n !== 0).length;
  };
  const volume = (objects: Scene["objects"]) => objects.reduce((v, o) => { // (positive when the triangles are seen from outside)
    for (let t = 0; t < o.idx.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => o.pos.slice(3 * o.idx[t + k], 3 * o.idx[t + k] + 3));
      v += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    }
    return v;
  }, 0);
  assert.equal(open([S.crown.objects[1]]), 0, "the crown");
  assert.equal(open(S.ground.objects), 0, "the grass and the earth");
  for (const name of ["valley", "disk", "low"]) assert.equal(open(S[name].objects) === 0 && volume(S[name].objects) > 0, true, name);
  for (const [name, o] of [["crown", [S.crown.objects[1]]], ["ground", S.ground.objects], ["roof", [S.roof.objects[1]]], ["straight", S.straight.objects], ["spiral", S.spiral.objects]] as const)
    assert.ok(volume([...o]) > 0, name + " is seen from outside");
  assert.equal(open(S.straight.objects) > 0 && volume(S.straight.objects).toFixed(3), (0.18 * 0.28 * 6).toFixed(3), "the stairs' volume");
  assert.equal(open([S.roof.objects[1]]), 0, "the roof");
  // (the walls are open below, 4 edges, and under the roof, 2 eaves and 4 sides of gables)
  assert.equal(open([S.roof.objects[0]]), 10, "the walls");
});

test("the ground's underside stays below its top, over the whole disk, whatever the height", () => {
  const heights: Record<string, string> = {
    flat: "None", seed: "3", saddle: "lambda x, y: x*y/40", low: "lambda x, y: -1", deep: "lambda x, y: -30",
    valley: "lambda x, y: -4*math.exp(-((x - 2)**2 + (y + 1)**2)/3)", moat: "lambda x, y: -3*math.exp(-(math.hypot(x, y) - 5)**2)",
    slope: "lambda x, y: x/2", steps: "lambda x, y: -5 if x > 3 else 2", hill: "lambda x, y: 4 - (x*x + y*y)/6",
  };
  const exprs: Record<string, string> = {};
  for (const kind of ["disk", "island"]) for (const [name, f] of Object.entries(heights)) exprs[`${kind} ${name}`] = `ground(12, height=${f}, kind="${kind}")`;
  exprs["island large"] = "ground(200, height=lambda x, y: -9)";
  const S = scenes(exprs), wrong: string[] = [];
  // the heights of a surface over (x, y)
  const over = (o: Scene["objects"][0]) => {
    const T: number[][] = [];
    for (let t = 0; t < o.idx.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => o.pos.slice(3 * o.idx[t + k], 3 * o.idx[t + k] + 3)), d = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
      if (Math.abs(d) > 1e-9) T.push([...a, ...b, ...c, d]);
    }
    return (x: number, y: number) => T.flatMap(([ax, ay, az, bx, by, bz, cx, cy, cz, d]) => {
      const v = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / d, w = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / d;
      return v >= -1e-9 && w >= -1e-9 && v + w <= 1 + 1e-9 ? [az + v * (bz - az) + w * (cz - az)] : [];
    });
  };
  for (const [name, s] of Object.entries(S)) {
    assert.equal(checkScene(s), null, name);
    const top = over(s.objects[0]), under = over(s.objects[1]), R = name === "island large" ? 100 : 6;
    let seen = 0, worst = Infinity;
    for (let r = 0.003; r < 1.1; r += 0.021) for (let i = 0; i < 60; i++) {
      const x = R * r * Math.cos(i / 9.5), y = R * r * Math.sin(i / 9.5), a = top(x, y), b = under(x, y);
      if (!a.length || !b.length) continue;
      seen++;
      worst = Math.min(worst, Math.min(...a) - Math.max(...b));
    }
    assert.ok(seen > 2400, `${name}: ${seen} places`);
    if (!(worst > 0)) wrong.push(`${name}: ${worst.toFixed(3)}`);
  }
  assert.deepEqual(wrong, []);
});

test("stairs have the asked rise and run, straight and winding", () => {
  const S = scenes({ straight: "stairs(7, width=1.4, rise=0.17, run=0.29)", winding: "stairs(30, width=1.2, rise=0.2, run=0.3, turn=5)", back: "stairs(30, width=1.2, rise=0.2, run=0.3, turn=-5)" });
  const levels = (s: Scene) => { // the treads: height -> its corners
    const by = new Map<number, number[][]>(), p = s.objects[0].pos;
    for (let i = 0; i < p.length; i += 3) by.set(p[i + 2], [...(by.get(p[i + 2]) ?? []), p.slice(i, i + 3)]);
    return [...by].sort((a, b) => a[0] - b[0]);
  };
  const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) < 0.0021, `${what}: ${a}, not ${b}`);
  const flat = levels(S.straight);
  assert.equal(flat.length, 7);
  flat.forEach(([z, P], i) => {
    near(z, 0.17 * (i + 1), "the height of step " + i);
    near(Math.min(...P.map((q) => q[1])), 0.29 * i, "its front");
    near(Math.max(...P.map((q) => q[1])), 0.29 * (i + 1), "its back");
    near(Math.max(...P.map((q) => q[0])) - Math.min(...P.map((q) => q[0])), 1.4, "its width");
  });
  for (const [name, sign] of [["winding", 1], ["back", -1]] as const) {
    const L = levels(S[name]);
    assert.equal(L.length, 30);
    L.forEach(([z, P], i) => {
      near(z, 0.2 * (i + 1), "the height of step " + i);
      const r = P.map((q) => Math.hypot(q[0], q[1]));
      near(Math.max(...r) - Math.min(...r), 1.2, "its width");
      // (its angle, from its front edge, at the radius of its middle)
      const a = sign * (-Math.PI / 2 + (sign * 5 * i) / 30), turns = P.map((q) => sign * Math.atan2(q[1], q[0]) - a).map((t) => t - 2 * Math.PI * Math.round(t / (2 * Math.PI)));
      near(((Math.max(...turns) - Math.min(...turns)) * (Math.max(...r) + Math.min(...r))) / 2, 0.3, "its run");
    });
  }
});

test("things add, move and carry their options; a thing on a hill stands on it", () => {
  const out = cli("-c", `
from sagebrush.things import *
from sage_plot3d import plot3d
g = house() + plant().translate(4, 0, 0).rotateZ(1).scale(2) + ground()
print(g, g.options())
print((plot3d(lambda x, y: 0, (0, 1), (0, 1)) + person()).options())
print({p.options.get("material") for p in house(material="porcelain")}, {p.options["opacity"] for p in plant(opacity=0.5)}, ground(frame=True, title="here").options())
h = hills(4)
print(h(0, 0), 0 < h(5, 4) + h(-5, 4) + h(0, -6) < 3.7, h(0, 9.5), h(1, 2) == hills(4)(1, 2))
P = ground(height=h).all()[0].vertices
print(max(abs(z - h(x, y)) for x, y, z in P if x*x + y*y < 64) < 0.001)
print(house().description())
print(house()._svg()[:4], "nan" in plant()._svg())
`);
  assert.equal(out, `Graphics3d Object {'aspect_ratio': 1, 'frame': False}
{'axes_labels': ['x', 'y', 'z'], 'aspect_ratio': 1}
{'porcelain'} {0.5} {'frame': True, 'title': 'here', 'aspect_ratio': 1}
0.0 True 0.0 True
True
3D plot: house walls of 29 polygons, roof of 24 polygons, chimney of 11 polygons, doorstep of 5 polygons, door of 1 polygons, window frames of 40 polygons, lit windows of 16 polygons; x from -2.84 to 2.84; y from -2.45 to 2.34; z from 0 to 4.905
<svg False
`);
});

test("a wrong argument is refused in words", () => {
  const cases: [string, string][] = [
    ["ground(0)", "ValueError: ground: size must be positive, not 0.0"],
    ["ground(kind='square')", "ValueError: ground: kind must be one of \"island\", \"disk\", not 'square'"],
    ["ground(height=1.5)", "TypeError: ground: height (a function f(x, y), or a seed) must be a whole number, not 1.5"],
    ["ground(height=lambda x, y: float('nan'))", "ValueError: ground: the height at ("],
    ["house(width='wide')", "TypeError: house: width must be a number, not 'wide'"],
    ["house(height=float('inf'))", "ValueError: house: height must be finite, not inf"],
    ["house(windows=-1)", "ValueError: house: windows must be at least 0, not -1"],
    ["house(roofs='red')", "TypeError: house() has no option 'roofs'"],
    ["house(opacity=2)", "ValueError: house: opacity must be from 0 to 1, not 2.0"],
    ["house(material=3)", "TypeError: house: material must be a name, not 3"],
    ["plant(kind='palm')", "ValueError: plant: kind must be one of \"round\", \"fir\", \"bare\", \"golden\", not 'palm'"],
    ["plant(seed='oak')", "TypeError: plant: seed must be a whole number, not 'oak'"],
    ["plant(height=-1)", "ValueError: plant: height must be positive, not -1.0"],
    ["plant(color='nocolor')", "ValueError: unknown color 'nocolor'"],
    ["stairs(0)", "ValueError: stairs: steps must be at least 1, not 0"],
    ["stairs(8, turn=6.28)", "ValueError: stairs: 8 steps with a run of 0.28 are too few for a turn of 6.28 radians at width 1: take at least 13 steps, or a smaller turn or width"],
    ["person(pose='run')", "ValueError: person: pose must be one of \"stand\", \"wave\", \"sit\", not 'run'"],
  ];
  const out = cli("-c", `from sagebrush.things import *\nfor s in ${JSON.stringify(cases.map((c) => c[0]))}:\n    try:\n        eval(s)\n        print("no error")\n    except Exception as e:\n        print(type(e).__name__ + ": " + str(e))\nstairs(13, turn=6.28)`).trimEnd().split("\n");
  cases.forEach(([expr, want], i) => assert.ok(out[i] === want || (want.endsWith("(") && out[i].startsWith(want)), `${expr}: ${out[i]}`));
});

test("the examples of its documentation run, in Sage mode too", () => {
  assert.match(cli("-m", "_pyjs_doctest", "sagebrush.things"), /^sagebrush\.things: \d+ examples, 0 failed$/m);
  assert.equal(cli("--sage", "-c", "from sagebrush.things import *\nprint(stairs(ZZ(24), turn=2*pi, rise=1/5).bounding_box()[1][2], plant(seed=2^70) + house(windows=3))"), "4.8 Graphics3d Object\n");
});
