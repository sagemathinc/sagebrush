import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

// Exercise the public Python names and the bytes passed to the 3D viewer.
test("balls, rods, a tapering tube and copies in one plot", () => {
  const result = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "-c", `
from sagebrush.bodies import balls, rods, tube, copies
from sage_plot3d import Graphics3d, cube, point3d
import base64, struct
def data(s, fmt):
    return struct.unpack("<" + fmt, base64.b64decode(s))

P = [(0,0,0), (2,1,0), (1,1,1)]
A = balls(P, .25, colors=["red", "blue", "white"], material="metal")
B = rods(P, [(0,1),(2,1)], radius=.125, opacity=.5)
C = tube(P, radii=[.25,.5,.125], sides=9, color="gold")
M = [[2,0,0,1], [0,1,0,2], [0,0,-1,3], [0,0,0,1]]
D = copies(cube(color="red"), [(0,0,0), M])
G = A + B + C + D + point3d(P[0])
assert isinstance(G, Graphics3d) and len(G) == 5
a,b,c,d = G._scene()["objects"][:-1]
assert [a["type"], b["type"], c["type"], d["type"]] == ["balls", "rods", "tube", "copies"]
assert a["material"] == "metal" and data(a["colors"], "3I") == (0xff0000, 0xff, 0xffffff)
assert data(a["positions"], "9f") == tuple(P[0] + P[1] + P[2])
assert b["opacity"] == .5 and data(b["pairs"], "4I") == (0,1,2,1)
assert c["sides"] == 9 and data(c["radii"], "3f") == (.25,.5,.125)
assert d["of"]["type"] == "mesh2" and d["of"]["color"] == "#ff0000"
assert len(data(d["of"]["indices"], "36I")) == 36
assert data(d["matrices"], "32f")[16:] == (2,0,0,0,0,1,0,0,0,0,-1,0,1,2,3,1)
assert A.bounding_box() == ((-.25,-.25,-.25),(2.25,1.25,1.25))
assert D.bounding_box() == ((-.5,-.5,-.5),(2,2.5,3.5))
assert D.scale(2,3,4).translate(1,0,0).bounding_box() == ((0,-1.5,-2),(5,7.5,14))
assert B.rotateZ(1)[0]._object()["radius"] == .125
assert data(C.scale(2)[0]._object()["radii"], "3f") == (.5,1,.25)
for p in G.all()[:-1]:
    assert p.describe() and "<path " in Graphics3d([p], frame=False)._svg()
for bad in [lambda: balls(P, 0), lambda: balls(P, colors=["red"]), lambda: balls(P, material="mist"),
            lambda: balls(P, opacity=2), lambda: balls([(0,0,float("inf"))]), lambda: rods(P, [(1,3)]),
            lambda: rods(P, [(1,1)]), lambda: tube(P, radii=[1,2]), lambda: tube(P, sides=33),
            lambda: tube(P, radii=[1,1,0]), lambda: tube(P[:1]), lambda: copies(A,P),
            lambda: copies(cube(), [[M[0], M[0], M[2], M[3]]]), lambda: copies(cube(), [[0]*16])]:
    try:
        bad()
    except (TypeError, ValueError):
        pass
    else:
        raise AssertionError("invalid 3D shape accepted")
print("ok")
`], { encoding: "utf8" });
  assert.equal(result, "ok\n");
});

test("dense still views keep opacity when simplified to marks and lines", () => {
  execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "-c", `
from sagebrush.bodies import balls, rods, tube, copies
from sage_plot3d import cube
P = [(i,0,0) for i in range(112)]
assert "<circle" not in balls(P, opacity=0, frame=False)._svg()
for g in (balls(P), copies(cube(), [(i,0,0) for i in range(667)]),
          tube(P), rods(P, [(i,i+1) for i in range(111)] + [(0,2)])):
    g[0].options["opacity"] = .5
    svg = g._svg(frame=False)
    assert 'opacity="0.5"' in svg, svg[:500]
`], { encoding: "utf8" });
});
