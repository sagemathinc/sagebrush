import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const cli = join(__dirname, "../src/cli.js");
const py = (code: string, sage = false) => execFileSync(process.execPath,
  [cli, ...(sage ? ["--sage"] : []), "-c", "from sagebrush.textures import *\n" + code],
  { encoding: "utf8", timeout: 60000, maxBuffer: 8 << 20 });

test("residues are integers before shading, with four private corners per entry", () => {
  const rows = py(`
import json
for n in (1, 6, 13):
    t = residues(n, lambda i,j: (2**83 + i)*j - i*i, colors=("black","white"))
    assert t.period == (n,n)
    squares = residues(n)
    cells = list(t.cells())
    mesh = paint("plane", t)[0]
    assert len(cells) == len(mesh.faces) == n*n
    assert len(mesh.vertices) == 4*n*n
    for k, (corners, rgb) in enumerate(cells):
        j, i = divmod(k,n)
        assert squares.value(i,j) == (i*j)**2 % n
        assert corners == ((i,j),(i+1,j),(i+1,j+1),(i,j+1))
        assert t.at(i+0.5,j+0.5) == t.at(i-n,j+n) == rgb
        assert all(mesh.colors[v] == rgb for v in mesh.faces[k])
        print(json.dumps([n,i,j,t.value(i-n,j+n),rgb]))
`).trim().split("\n").map(line => JSON.parse(line));
  assert.equal(rows.length, 206);
  for (const [n,i,j,v,rgb] of rows) {
    const r = ((2n**83n + BigInt(i))*BigInt(j) - BigInt(i*i)) % BigInt(n);
    const want = (Number(r) + n) % n;
    assert.equal(v, want);
    assert.deepEqual(rgb, Array(3).fill(want / Math.max(1,n-1)));
  }
});

test("one motif covers each period, with the advertised rotations and mirrors", () => {
  py(`
import math
for group, count, order in [("p1",6,1), ("p4m",24,4), ("p3",72,3), ("p6m",72,6)]:
    t = tiling(group)
    w,h = t.period
    cells = list(t.cells())
    assert len(cells) == count
    area = 0
    a = 2*math.pi/order
    c,s = math.cos(a), math.sin(a)
    mirrors, halfturns = [], []
    for ((x,y),(i,j),(k,l)), color in cells:
        size = (i-x)*(l-y) - (j-y)*(k-x)
        assert size > 0
        area += size/2
        u,v = (x+i+k)/3, (y+j+l)/3
        assert t.at(u,v) == color == t.at(u-2*w,v+3*h)
        assert t.at(c*u-s*v,s*u+c*v) == color
        mirrors.append(t.at(-u,v) == color)
        halfturns.append(t.at(-u,-v) == color)
    assert abs(area-w*h) < 1e-12
    assert all(mirrors) == (group in ("p4m","p6m"))
    assert all(halfturns) == (group in ("p4m","p6m"))
`);
});

test("hyperbolic mirror products have exact orders 7,3,2 and fix the shared edge", () => {
  // For {7,3} the parameters are t = 2 cos(pi/7) and 1. In Z[t],
  // t^3 = t^2 + 2t - 1. No approximate comparison of powers to 1.
  py(`
from sagebrush.textures import _reflect
class Zt:
    def __init__(self,x,y=0,z=0):
        self.v = (x,y,z)
    def __neg__(self):
        return Zt(*[-x for x in self.v])
    def __add__(self,b):
        return Zt(*[x+y for x,y in zip(self.v,b.v)])
    def __mul__(self,b):
        p = [0]*5
        for i,x in enumerate(self.v):
            for j,y in enumerate(b.v):
                p[i+j] += x*y
        for i in (4,3):
            p[i-1] += p[i]
            p[i-2] += 2*p[i]
            p[i-3] -= p[i]
        return Zt(*p[:3])
    def __eq__(self,b):
        return self.v==b.v
def mirror(d,i):
    return _reflect(d,i,Zt(0,1),Zt(1))
basis = [tuple(Zt(int(i==j)) for i in range(3)) for j in range(3)]
for i,j,n in [(0,1,7),(1,2,3),(0,2,2)]:
    image = basis
    for k in range(1,n+1):
        image = [mirror(mirror(d,i),j) for d in image]
        assert (image==basis) == (k==n)
# Wall 2 takes the center across the edge and fixes its midpoint and corner.
center, midpoint, corner = [tuple(-x for x in d) for d in reversed(basis)]
assert mirror(center,2) != center
assert mirror(midpoint,2) == midpoint and mirror(corner,2) == corner
assert mirror(mirror(center,2),2) == center
`);
});

test("the rounded disk agrees on opposite sides of each mirror", () => {
  py(`
import math
for p,q in [(3,7),(4,5),(7,3),(8,6)]:
    t = hyperbolic(p,q)
    a = 2*math.pi/p
    b = math.cos(math.pi/q)
    c = b/math.sqrt(b*b-math.sin(a/2)**2)
    for x,y in [(0.21,0.11), (-0.34,0.57), (0.7,0.08)]:
        scale = (c*c-1)/((x-c)**2+y*y)
        for u,v in [(x,-y),(x*math.cos(a)-y*math.sin(a),x*math.sin(a)+y*math.cos(a)),(c+(x-c)*scale,y*scale)]:
            assert all(abs(l-r) < 1e-10 for l,r in zip(t.at(x,y),t.at(u,v)))
    assert t.at(0,0) != t.at(1,0)
`);
});

test("noise uses the same lattice bits and octave weights as independent integer arithmetic", () => {
  const sampled = py(`
import json
for seed in (0, -5, 2**70+17):
    t = noise(seed,octaves=3,colors=("black","white"))
    for i in range(8):
        for j in range(8):
            rgb = t.at(i/8,j/8)
            assert t.at(1+i/8,-1+j/8) == rgb
            print(json.dumps(rgb))
`).trim().split("\n").map(x => JSON.parse(x));
  const lattice = (seed:number, i:number, j:number) => {
    let x = (seed + Math.imul(i,0x9e3779b9) + Math.imul(j,0x85ebca6b)) >>> 0;
    x = Math.imul(x ^ (x >>> 16),0x7feb352d);
    x = Math.imul(x ^ (x >>> 15),0x846ca68b);
    return (x ^ (x >>> 16)) >>> 0;
  };
  for (const seed of [0,-5,17]) for (let i=0; i<8; i++) for (let j=0; j<8; j++) {
    let sum = 0;
    for (const u of [i>>1,(i+1)>>1]) for (const v of [j>>1,(j+1)>>1]) sum += lattice(seed,u%4,v%4);
    const value = (sum+2*lattice(seed,i,j)+lattice(seed,2*i,2*j))/(7*2**32);
    assert.deepEqual(sampled.shift(), [value,value,value]);
  }
  assert.equal(sampled.length,0);
});

test("both modes emit checked data on named and user-defined surfaces", () => {
  const window: any = {};
  new Function("window", readFileSync(join(__dirname,"../../web/viewer3d.js"),"utf8"))(window);
  const viewer = window.SagebrushViewer3d;
  for (const sage of [false,true]) {
    const scenes = py(`
import json
t = level_lines(lambda u,v: u-v,step=0.5,colors=("black","white"))
assert t.at(0,0.5) == (0,0,0) and t.at(0,0.25) == (1,1,1)
g = paint(lambda u,v: (u,v,u-v),t,resolution=8)
assert len(g[0].vertices) == 81 and len(g[0].faces) == 64
r = paint("torus", residues(7,lambda i,j: i*j),repeat=(2,1))
for picture in [g+r,paint("sphere",noise(314),resolution=12),
                paint("plane",tiling("p4m")),paint("disk",hyperbolic(7,3),resolution=16)]:
    assert "<path " in picture._repr_svg_()
    print(json.dumps(picture._scene()))
`,sage).trim().split("\n").map(line=>JSON.parse(line));
    assert.equal(scenes.length,4);
    assert.equal(scenes[0].objects.length,2);
    for(const s of scenes){
      assert.equal(viewer.checkScene(s),null);
      for(const tri of viewer.geometry(s).tris){
        assert.ok(tri.pos.length>0 && tri.pos.every(Number.isFinite));
        assert.equal(tri.col.length,tri.pos.length);
        assert.ok(tri.col.some((c, i) => c !== tri.col[i%3]));
      }
    }
  }
});

test("reject fractional residues, impossible angles, invalid surfaces and grids", () => {
  py(`
for bad in [lambda:residues(2.5,int), lambda:residues(0,int),
            lambda:residues(7,lambda i,j:1.2).at(0,0), lambda:tiling("p7"),
            lambda:hyperbolic(6,3), lambda:hyperbolic(3,5),lambda:hyperbolic(7,3).at(1,1),
            lambda:hyperbolic(7,3).at(float("nan"),0),
            lambda:noise(1.5), lambda:noise(1,octaves=0),lambda:level_lines(abs,step=0),
            lambda:paint("plane",noise(1),resolution=0),lambda:paint("sky",noise(1)),
            lambda:paint(lambda u,v: (u,v,float('nan')),noise(1))]:
    try:
        bad()
    except (TypeError,ValueError):
        continue
    raise AssertionError("accepted an invalid input")
`);
});
