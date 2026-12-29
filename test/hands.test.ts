import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// Handles (sagebrush.world): elements of an object that a hand moves in the 3D plots of an @interact. Here what Python makes
// of the page's whole numbers and what a scene says of a handle; the moving itself in web/test-handle3d.mjs.
const cli = (...args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const g = globalThis as any;
g.window = {};
new Function(readFileSync(__dirname + "/../../web/viewer3d.js", "utf8"))();
const { checkScene } = g.window.SagebrushViewer3d;

test("a handle's value is the exact element, and what isn't a place of it is refused in words", () => {
  const out = cli("-c", `
from sagebrush.world import handle, plane, interval
from fractions import Fraction as F
p = handle(plane, (-0.44, 1.04))
print(p.value == (F(-11, 25), F(26, 25), 0), p.convert([1, -3]) == (F(1, 100), F(-3, 100), 0))
print(handle(plane(step=F(1, 3), z=2), (1, 0)).value == (1, 0, 2))
b = handle(interval(0, 1), at=lambda t: (0, 0, t))
print(b.value == F(1, 2), b.convert([10]) == F(1, 10), interval(0, 1, 0.25).elements() == [0, F(1, 4), F(1, 2), F(3, 4), 1])
print(handle([(0, 0, 0), (1, 2, 0)], (1, 2, 0)).value)
for f in (lambda: handle(plane, (1, 2, 3)), lambda: handle(plane(size=1), (2, 0)), lambda: handle(interval(1, 0)), lambda: handle(interval(0, 1), 2),
          lambda: handle([]), lambda: handle(["a"]), lambda: handle([1, 2], at=lambda v: "x"), lambda: handle(5), lambda: plane(step=0),
          lambda: p.convert([1]), lambda: p.convert([0.5, 0]), lambda: b.convert([101])):
    try: f(); print("taken")
    except (TypeError, ValueError) as e: print(e)
`).trim().split("\n");
  assert.deepEqual(out.slice(0, 4), ["True True", "True", "True True True", "(1, 2, 0)"]);
  const words = [/starts at a point/, /is outside/, /to a larger one/, /is outside/, /1 to \d+ elements/, /where each element stands/, /must give a point/, /finite list/, /step must be positive/,
    /not a place/, /not a place/, /not a place/];
  assert.equal(out.length, 4 + words.length);
  words.forEach((w, i) => assert.match(out[4 + i], w));
});

test("what is made from a formula has true proportions, however flat it is, unless it is asked otherwise", () => {
  const scale = JSON.parse(cli("-c", `
import json
from sagebrush.world import solid, sheet, dist
f = dist((-1, 0, 0)) * dist((1, 0, 0)) <= 1
flat = dist((0, 0, 0)) <= 0.1
print(json.dumps([G._scene()["scale"] for G in (solid(f), sheet(f), solid(flat) + sheet(f), sheet(f) + solid(flat))] + [solid(flat, aspect_ratio=[1, 1, 2])._scene()["scale"]]))
`)) as number[][];
  scale.slice(0, 4).forEach((s) => assert.deepEqual(s, [s[0], s[0], s[0]]));
  assert.ok(Math.abs(scale[4][2] - 2 * scale[4][0]) < 1e-9);
});

test("the viewer refuses a handle it can't place", () => {
  const h = { type: "handle", id: "p", value: [1, 2], at: [0, 0, 0], u: [0.1, 0, 0], v: [0, 0.1, 0], range: [[-9, 9], [-9, 9]] };
  const scene = (...objects: any[]) => ({ version: 1, lo: [-1, -1, -1], hi: [1, 1, 1], scale: [1, 1, 1], objects, values: { a: 0, b: 0, c: 0 } });
  const list = { type: "handle", id: "q", value: [1], points: [[0, 0, 0], [1, 0, 0]] };
  assert.equal(checkScene(scene({ ...h, names: ["a", "b", "c"], color: "#ffd9a0", label: "p" }, list, { ...h, id: "r", v: undefined, value: [3], range: [[0, 9]] })), null);
  for (const o of [{ id: "" }, { id: 3 }, { value: [1] }, { value: [0.5, 0] }, { value: [10, 0] }, { value: "1" }, { at: [0, 0] }, { u: [0, 0, 0] }, { v: [0.2, 0, 0] }, { u: [NaN, 0, 0] }, { range: [[-9, 9]] },
    { range: [[9, -9], [-9, 9]] }, { range: null }, { names: ["a", "b"] }, { names: ["a", "b", "d"] }, { color: "red" }, { label: 5 }, { points: [] }, { points: [[0, 0, 0]] }]) {
    assert.match(String(checkScene(scene({ ...h, ...o }))), /^has |^is /, JSON.stringify(o));
  }
  for (const o of [{ value: [2] }, { value: [-1] }, { points: [[0, 0]] }, { points: Array(20001).fill([0, 0, 0]) }]) assert.match(String(checkScene(scene({ ...list, ...o }))), /^has /, JSON.stringify(o).slice(0, 99));
  assert.match(checkScene(scene(h, h)), /two handles of one name/);
  assert.match(checkScene(scene(...Array.from({ length: 65 }, (_, i) => ({ ...h, id: "p" + i })))), /more than 64 handles/);
});
