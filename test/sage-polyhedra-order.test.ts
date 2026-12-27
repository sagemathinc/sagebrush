import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// The order of the rows of a polyhedron (design/sage-deviations.md): the side that was given keeps the order Sage 10.10
// gives it, the computed side is sorted and depends only on the polyhedron.

const CLI = __dirname + "/../src/cli.js";
const run = (src: string) => {
  const r = spawnSync(process.execPath, [CLI, "--sage", "-c", src], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.stderr, "");
  return r.stdout;
};

// P is written again from its own rows: shuffled, scaled by positive numbers, with redundant rows; by its vertices, rays
// and lines, and by its inequalities and equations.
const WAYS = `import random
random.seed(1); count = {}
def check(name, ok, *data):
    count[name] = count.get(name, 0) + 1
    if not ok: print('WRONG', name, *data)
def scaled(rows, c): return [[x * y for y in r] for r in rows for x in [c()]]
def mixed(rows): random.shuffle(rows); return rows
for t in range(40):
    d = 1 + t % 4; den = [1] if RING is ZZ else [1, 1, 2, 4]
    v = lambda: [QQ(random.randint(-4, 4)) / random.choice(den) for _ in range(d)]
    c = lambda: QQ(random.randint(1, 5)) / (1 if RING is ZZ else random.choice([1, 2, 3]))
    rows = lambda k: [r for r in [v() for _ in range(k)] if any(r)]
    P = Polyhedron(vertices=[v() for _ in range(random.randint(1, 7))], rays=rows(random.choice([0, 0, 1, 2])), lines=rows(0 if RING is ZZ else random.choice([0, 0, 1])), base_ring=RING)
    V, R, L, I, E = P.vertices_list(), P.rays_list(), P.lines_list(), P.inequalities_list(), P.equations_list()
    H = set(); G = set()
    for k in range(3):
        mid = [] if RING is ZZ else [[(x + y) / 2 for x, y in zip(random.choice(V), random.choice(V))]]
        A = Polyhedron(vertices=mixed(V + [random.choice(V)] + mid), rays=mixed(scaled(R, c)), lines=mixed(scaled(L, lambda: -c())), base_ring=RING)
        B = Polyhedron(ieqs=mixed(scaled(I, c) + [[1] + [0] * d] + ([[x + y for x, y in zip(I[0], random.choice(I))]] if I else [])), eqns=mixed(scaled(E, lambda: -c())), base_ring=QQ if RING is ZZ else RING)
        for X, how in ((A, 'vertices'), (B, 'inequalities')):
            check('equal by ' + how, X == P and P == X and not X != P, V, R, L)
            check('hash by ' + how, hash(X) == hash(P), V, R, L)
        H.add(str(A.Hrepresentation())); G.add(str(B.Vrepresentation()))
    if RING is not RDF:
        check('one computed H list', len(H) == 1, V, R, L)
        check('one computed V list', len(G) == 1, I, E)
print(sorted(count.items()))
`;

for (const ring of ["ZZ", "QQ", "RDF"])
  test(`a polyhedron over ${ring} given in different ways is equal, with one hash` + (ring === "RDF" ? "" : " and one computed list"), () => {
    const lists = ring === "RDF" ? "" : ", ('one computed H list', 40), ('one computed V list', 40)";
    assert.equal(run(WAYS.replace(/RING/g, ring)),
      `[('equal by inequalities', 120), ('equal by vertices', 120), ('hash by inequalities', 120), ('hash by vertices', 120)${lists}]\n`);
  });

test("the computed side is sorted, equations first; the given side keeps its order", () => {
  assert.equal(run(`P = Polyhedron(vertices=[[0, 0], [1, 0], [0, 1]])
print(P.Hrepresentation(2), P.inequalities_list(), P.vertices_list())
Q = Polyhedron(ieqs=[(0, 2, 0), (0, 0, 4), (6, -2, -2)])
print(Q.vertices_list(), Q.inequalities_list())
print(Polyhedron(vertices=[[1], [1/2]]).vertices_list(), Polyhedron(ieqs=[[-1, 2], [1, -1]]).vertices_list())
print(Polyhedron(vertices=[[1, 2, 3], [4, 5, 6], [0, 0, 1]]).Hrepresentation())
print(Polyhedron(eqns=[(1, 3, 1, 1, 1), (2, 1, 5, 1, 2)]).lines())
`), `An inequality (1, 0) x + 0 >= 0 [[1, -1, -1], [0, 0, 1], [0, 1, 0]] [[0, 0], [0, 1], [1, 0]]
[[0, 0], [0, 3], [3, 0]] [[3, -1, -1], [0, 1, 0], [0, 0, 1]]
[[1], [1/2]] [[1], [1/2]]
(An equation (0, 1, -1) x + 1 == 0, An inequality (-5, 0, 4) x - 4 >= 0, An inequality (1, 0, -1) x + 2 >= 0, An inequality (2, 0, -1) x + 1 >= 0)
(A line in the direction (0, 1, 3, -4), A line in the direction (1, 0, -5, 2))
`);
});

test("faces and incidence don't depend on row numbers", () => {
  assert.equal(run(`C = polytopes.hypercube(3); D = Polyhedron(vertices=C.vertices_list())
print(C.Hrepresentation() == D.Hrepresentation() or C.inequalities_list() == D.inequalities_list(), C.vertices_list() == D.vertices_list())
print([f.ambient_V_indices() for f in C.faces(2)])
P = Polyhedron(vertices=[[1/2, 0, 0], [0, 1/2, 0]], rays=[[1, 1, 0]], lines=[[0, 0, 1]])
print([[a.is_incident(b) for b in P.Vrepresentation()] for a in P.Vrepresentation()])
`), `True True
[(0, 1, 2, 3), (0, 1, 4, 5), (0, 2, 4, 6), (1, 3, 5, 7), (2, 3, 6, 7), (4, 5, 6, 7)]
[[True, True, True, True], [True, True, True, True], [True, True, True, True], [True, True, True, True]]
`);
});

test("RDF: the size of a body doesn't matter, and rounding of about ten digits hides no face", () => {
  assert.equal(run(`from itertools import product
for s in (1e-9, 1.0, 1e9):
    cube = Polyhedron(vertices=[[s * x + 3 * s for x in v] for v in product([-1, 1], repeat=3)], base_ring=RDF)
    print(cube.f_vector(), Polyhedron(vertices=[(0, 0), (s, 0), (0, s)], base_ring=RDF).f_vector())
print(Polyhedron(vertices=[(0, 0), (1, 0), (1, 1e-5)], base_ring=RDF).dim(), Polyhedron(ieqs=[(-1, 1), (0.9999999, -1)], base_ring=RDF).is_empty())
import random; random.seed(800); prism = [[cos(2 * RDF.pi() * k / 7), sin(2 * RDF.pi() * k / 7), z] for k in range(7) for z in (-1, 1)]
print(Polyhedron(vertices=prism, base_ring=RDF).f_vector())
P = Polyhedron(vertices=[[float(x) + random.uniform(-1, 1) * 1e-10 for x in v] for v in prism], base_ring=RDF); print(P.f_vector(), P == P)
`), `(1, 8, 12, 6, 1) (1, 3, 3, 1)
(1, 8, 12, 6, 1) (1, 3, 3, 1)
(1, 8, 12, 6, 1) (1, 3, 3, 1)
2 True
(1, 14, 21, 9, 1)
(1, 14, 21, 9, 1) True
`);
});

const BODY = `from itertools import product
def R(**kw): return Polyhedron(base_ring=RDF, **{k: [[RDF(x) for x in r] for r in rows] for k, rows in kw.items()})
# (what must hold for every body: its rows, vertices, faces and volume are of one and the same)
def sound(P):
    if P.is_empty(): return P == P and P.dim() == -1
    f = list(P.f_vector()); H = P.inequalities()
    ok = P == P and P.n_facets() == len(H) == len(P.facets()) or P.dim() == 0
    if P.is_compact(): ok = ok and sum((-1) ** k * x for k, x in enumerate(f)) == 0 or P.dim() == 0
    ok = ok and all(P.contains(v) and not P.interior_contains(v) for v in P.vertices_list())
    ok = ok and all(h.contains(v) for h in P.Hrepresentation() for v in P.Vrepresentation())
    A = R(vertices=P.vertices_list(), rays=P.rays_list(), lines=P.lines_list()); B = R(ieqs=P.inequalities_list(), eqns=P.equations_list())
    return ok and A == P and P == A and B == P and P == B and hash(A) == hash(P) == hash(B)
def show(name, P, *more): print(name, P.dim(), P.f_vector(), sound(P), *more)
`;

test("equal polyhedra over different rings have one hash, and unequal ones are told apart", () => {
  assert.equal(run(`S = [[(0, 0), (0, 1), (1, 0)], [(0, 0), (0, 1), (1, 0), (1, 1)], [(0, 0), (2, 0)], [(1, 1)]]
for V, W in [(V, []) for V in S] + [([(0, 0), (0, 1)], [(1, 0)]), ([], []), ([(1,), (4,)], [])]:
    A = [Polyhedron(vertices=V, rays=W, base_ring=R, ambient_dim=len(V[0]) if V else 2) for R in (ZZ, QQ, RDF)]
    print(all(P == Q and hash(P) == hash(Q) and Q in {P} and {P: 7}.get(Q) == 7 for P in A for Q in A), len(set(A)))
print([[Polyhedron(vertices=V) == Polyhedron(vertices=W, base_ring=QQ) for W in S] == [V == W for W in S] for V in S])
# (another vertex on an edge, moved by rounding: equal, with another number of vertices)
T = Polyhedron(vertices=[(0, 0), (1, 0), (1/2, 1)]); U = Polyhedron(vertices=[(0, 0), (1, 0), (1/2, 1), (1/2, -1e-10)], base_ring=RDF)
print(T != U or hash(T) == hash(U))
A = Polyhedron(vertices=[(0, 0)], rays=[(1, 0)], lines=[(0, 1)]); B = Polyhedron(vertices=[(0, 5)], rays=[(2, 3)], lines=[(0, -2)])
C = Polyhedron(vertices=[(0, 0)], rays=[(1, 0), (0, 1)]); D = Polyhedron(vertices=[(0, 0)], rays=[(2, 0), (1, 1)])
print(A == B, len({A, B}), C == D, C == Polyhedron(vertices=[(0, 0)], rays=[(0, 3), (2, 0)]))
`), "True 1\n".repeat(7) + "[True, True, True, True]\nTrue\nTrue 1 False True\n");
});

test("RDF: rows, faces, volume and membership are of one body", () => {
  assert.equal(run(BODY + `V = [(x, y, z) for x, y in [(2, 0), (1, 1), (-1, 1), (-2, 0), (-1, -1), (1, -1)] for z in (-1, 1)]
show('a lid', R(vertices=V + [(0, 0, 1.000000015)]))
V = list(product([-1, 1], repeat=3)); V[-1] = (1, 1, 1.00000002); P = R(vertices=V)
show('a corner moved', P, len(P.facets()) == P.n_inequalities(), abs(P.volume() - 8) < 1e-7)
P = R(vertices=[(0, 0), (0, 3), (1, 1)]); show('triangle', P, P.contains((1, 1)), P.contains((1.00001, 1)))
P = R(vertices=[(0, 0), (0, 1), (1, 0), (1, 1.00000001)]); show('square', P, P.contains((1, 1.00000001)))
P = R(vertices=[(1, 10**9)]); show('point', P, P.contains((1, 10**9)), P.contains((0, 10**9)), P.equations_list())
P = R(ieqs=[(-0.001, 1), (10**6, -1)]); show('interval', P, min(P.vertices_list()))
for b in (1000000.01, 999999.999): show('far off', R(ieqs=[(-1000000, 1), (b, -1)]))
P = R(vertices=[(0, 0), (1, 10**9)], lines=[(0, 1)]); show('strip', P)
A, B = [R(ieqs=[(-t, 7 * t), (10000, -1)]) for t in (1, 1000)]; show('scaled rows', B, A == B, B == A)
P = R(vertices=[(0, 0), (1e-10, 0), (0, 1e-10)]); show('small', P, abs(P.volume() - 5e-21) < 1e-35)
`), `a lid 3 (1, 12, 18, 8, 1) True
a corner moved 3 (1, 8, 13, 7, 1) True True True
triangle 2 (1, 3, 3, 1) True True False
square 2 (1, 4, 4, 1) True True
point 0 (1, 1) True True False [[-1.0, 1.0, 0.0], [-1000000000.0, 0.0, 1.0]]
interval 1 (1, 2, 1) True [0.001]
far off 1 (1, 2, 1) True
far off -1 (1) True
strip 2 (1, 0, 2, 1) True
scaled rows 1 (1, 2, 1) True True True
small 2 (1, 3, 3, 1) True True
`);
});

test("RDF: equations that contradict the inequalities give the empty polyhedron", () => {
  assert.equal(run(BODY + `T = R(vertices=[(0, 0), (1, 0), (0, 1)])
P = [R(vertices=[(2.0, 2.0)]).intersection(T), R(vertices=[(0, 0), (1, 1)]).intersection(R(vertices=[(2, 3), (3, 2)])),
     R(eqns=[(-1.5, 1, 0), (-2, 0, 1)], ieqs=[(1, -1, 0), (1, 0, -1)]), R(eqns=[(-1.0, 1.0)], ieqs=[(0.5, -1.0)]),
     R(eqns=[(-2, 1)], ieqs=[(1, -1)]), R(eqns=[(-3, 1, 1), (0, 1, -1)], ieqs=[(1, -1, 0)]),
     R(eqns=[(-3.123456789012, 1.23456789012, 1), (0.111222333444, 1.23456789012, 1)])]
print([X.is_empty() for X in P], [X.dim() for X in P])
show('meets', R(vertices=[(0.25, 0.25)]).intersection(T)); show('touches', R(vertices=[(1, 1), (0, 0)]).intersection(T))
`), `[True, True, True, True, True, True, True] [-1, -1, -1, -1, -1, -1, -1]
meets 0 (1, 1) True
touches 1 (1, 2, 1) True
`);
});

test("RDF: bodies that share a face meet in it", () => {
  assert.equal(run(BODY + `def turned(a, b, h):
    A = [[cos(a), -sin(a), 0], [sin(a), cos(a), 0], [0, 0, 1]]; B = [[1, 0, 0], [0, cos(b), -sin(b)], [0, sin(b), cos(b)]]
    M = [[RDF(sum(A[i][k] * B[k][j] for k in range(3))) for j in range(3)] for i in range(3)]
    return lambda v: [sum(M[i][j] * v[j] for j in range(3)) + h for i in range(3)]
C = list(product((0, 1), repeat=3)); count = {}
for a in (0.2, 0.7, 1.1):
    for b in (0.0, 0.4, 1.3):
        for h in (0.0, 1.0, 10.0):
            m = turned(a, b, h); P = R(vertices=[m(v) for v in C])
            for k in range(3):
                e = [int(i == k) for i in range(3)]
                Q = R(vertices=[m([x + y for x, y in zip(v, e)]) for v in C]); F = R(vertices=[m(v) for v in C if v[k]])
                far = R(vertices=[m([x + 1.001 * y for x, y in zip(v, e)]) for v in C])
                for name, X in (('neighbour', P.intersection(Q)), ('face', P.intersection(F)), ('apart', P.intersection(far))):
                    f = (name, tuple(X.f_vector())); count[f] = count.get(f, 0) + 1
print(sorted(count.items()))
`), "[(('apart', (1,)), 81), (('face', (1, 4, 4, 1)), 81), (('neighbour', (1, 4, 4, 1)), 81)]\n");
});

test("RDF: bodies whose coordinates are computed in a few steps still touch; a real gap stays one", () => {
  assert.equal(run(BODY + `import math
def pair(p, q, gap=0.0):
    a = math.radians(20); c, s = math.cos(a), math.sin(a); f = lambda x, y: (c*x - s*y, s*x + c*y)
    A = [f(0,0), f(1,0), f(1,1), f(0,1)]; B = [(float(x + p - p), float(y + q - q)) for x, y in [f(1+gap,.5), f(2,.5), f(2,1.5), f(1+gap,1.5)]]
    return (R(vertices=A) & R(vertices=B)).f_vector()
print([pair(p, q) for p, q in ((1000.5, 0.0), (77.25, 0.0), (0.0, 1000.5), (1000.5, 77.25))])
print([pair(0.0, 0.0, g) for g in (1e-8, 1e-6, 1e-3)])
def around(k, X):
    t = math.radians(7)
    for _ in range(k): X = [(math.cos(t)*x - math.sin(t)*y, math.sin(t)*x + math.cos(t)*y) for x, y in X]
    return X
print((R(vertices=around(360, [(0.0,0.0), (1.0,0.0), (1.0,1.0), (0.0,1.0)])) & R(vertices=[(1.0,0.5), (2.0,0.5), (2.0,1.5), (1.0,1.5)])).f_vector())
A = [[-0.1337200288799958, -0.7793706857984866, -0.4548095310539617], [-1.567943246538904, -1.113366178349006, 0.2885171532469375], [-0.46658410930753125, 0.2580942803686266, -0.6309000345424322], [-1.9008073269664394, -0.07590121218189294, 0.11242664975846706], [0.5093409709816964, -0.32803055890407784, 0.988753046511377], [-0.9248822466772119, -0.6620260514545973, 1.7320797308122762], [0.17647689055416094, 0.7094344072630352, 0.8126625430229066], [-1.2577463271047473, 0.37543891471251567, 1.5559892273238058]]
B = [[-1.2577463271047415, 0.3754389147125117, 1.5559892273238025], [-1.969231210716606, 0.20975149505681626, 1.9247363602343193], [-1.5487327143837897, 1.2823802165369642, 1.402052703507699], [-2.2602175979956542, 1.1166927968812685, 1.7707998364182156], [-1.0459033609346158, 0.5241234582526684, 2.0315406576693005], [-1.7573882445464801, 0.35843603859697293, 2.400287790579817], [-1.336889748213664, 1.431064760077121, 1.877604133853197], [-2.0483746318255283, 1.2653773404214252, 2.2463512667637136]]
P = R(vertices=A) & R(vertices=B); print(P.f_vector(), P.is_compact(), P.lines_list())
T = lambda e: R(vertices=[(0, 0), (e, 0), (0, e)])
print([(T(e) & R(vertices=[(2*e, 0), (3*e, 0), (2*e, e)])).f_vector() for e in (1e-4, 1e-8, 1e-12)], [(T(e) & T(1)).f_vector() for e in (1e-4, 1e-8, 1e-12)])
`), `[(1, 2, 1), (1, 2, 1), (1, 2, 1), (1, 2, 1)]
[(1), (1), (1)]
(1, 2, 1)
(1, 1) True []
[(1), (1), (1)] [(1, 3, 3, 1), (1, 3, 3, 1), (1, 3, 3, 1)]
`);
});

test("RDF: a flat body cut with its own corner or edge gives that corner or edge", () => {
  assert.equal(run(BODY + `import random
T = [(-0.5, -0.5, 0.1), (-0.7, -0.4, 0.9), (0.0, -0.7, 0.2)]
P, Q = R(vertices=T), R(vertices=T[:1])
print((P & Q).f_vector(), (Q & P).f_vector(), max(abs(a - b) for a, b in zip((P & Q).vertices_list()[0], T[0])) < 1e-14)
random.seed(3); wrong = []
for t in range(150):
    T = [tuple(round(random.uniform(-1, 1), 1) for _ in range(3)) for _ in range(3)]
    P = R(vertices=T)
    if P.dim() < 2: continue
    for F in (T[:1], T[1:2], T[2:], T[:2], T[1:]):
        Q = R(vertices=F)
        for X in (P & Q, Q & P):
            if X.dim() != Q.dim() or X.n_vertices() != Q.n_vertices(): wrong.append((T, F))
print(len(wrong))
`), `(1, 1) (1, 1) True
0
`);
});

test("RDF: each coordinate has its own unit", () => {
  assert.equal(run(BODY + `P = R(ieqs=[(0, 1, 0), (0, 0, 1), (2.5e6, -1, 0), (0.04, 0, -1), (1, -3e-7, -20)]); show('a rate', P, round(P.volume(), 2))
show('flat box', R(vertices=[(x, y, z * 1e-8) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)]))
for ieqs in ([[0.0, 1.0, 0.0, 0.0], [7732015.040637831, -1.0, 0.0, 0.0], [0.0, 0.0, 1.0, 0.0], [1.4397237682756856, 0.0, -1.0, 0.0], [0.0, 0.0, 0.0, 1.0], [2.027793058597478, 0.0, 0.0, -1.0], [5.431935004994192, -6.820047988021939e-07, -1.2124426353834734, -1.4752160365262317]],
             [[0.0, 1.0, 0.0], [7072075.650914902, -1.0, 0.0], [0.0, 0.0, 1.0], [8.234445685252204, 0.0, -1.0], [8.928107874768573, -1.258768921266204e-06, -0.7804751005150217]]):
    show('by rows', R(ieqs=ieqs), R(ieqs=ieqs).f_vector() == Polyhedron(ieqs=[[QQ(float(x)) for x in r] for r in ieqs], base_ring=QQ).f_vector())
for V in ([[2076955.134411335, -0.8073499075231383, 0.8002985124262987], [-1744280.4955194846, -0.7679769175468605, -0.5972213919244997], [361577.6554352263, 0.7908617611483997, -0.7843282808650065], [702150.1603588552, 0.05714928081433723, -0.049752145585399754], [1800387.735904598, -0.49605763252926005, 0.8023125202223649], [-1074197.703105625, -0.2185824766487463, 0.004859818017832529], [261842.21628268872, 0.4123465153237935, 0.6335121258943082]],
          [[2521779.326103195, 0.24224366386474783], [4145551.91931788, -0.1292081995290335], [-9038039.856846511, -0.5490305871314316], [5770960.903219979, -0.15782219129987007], [1304058.962505783, 0.35280852212918346], [5136651.6326415315, -0.6749779535548623]]):
    show('by vertices', R(vertices=V), R(vertices=V).f_vector() == Polyhedron(vertices=[[QQ(float(x)) for x in r] for r in V], base_ring=QQ).f_vector())
`), `a rate 2 (1, 5, 5, 1) True 74791.67
flat box 3 (1, 8, 12, 6, 1) True
by rows 3 (1, 10, 15, 7, 1) True True
by rows 2 (1, 5, 5, 1) True True
by vertices 3 (1, 6, 12, 8, 1) True True
by vertices 2 (1, 5, 5, 1) True True
`);
});

test("a float beside an exact polyhedron is allowed its rounding, and no more", () => {
  assert.equal(run(`P = Polyhedron(ieqs=[(-3, 10, 10), (3, 0, -10)]); print(P.base_ring(), P.contains((0.1, 0.2)), P.contains((0.1, 0.2 - 1e-9)), P.contains((1, 0.3)), P.contains((1, 0.3 + 1e-9)))
Q = polytopes.hypercube(3); D = Polyhedron(vertices=Q.vertices_list(), base_ring=RDF); print(Q == D, D == Q, Q.interior_contains((0.5, 0, 1 - 1e-9)), Q.contains((0, 0, 1 + 1e-9)), D.contains((0, 0, 1 + 1e-9)), D.contains((0, 0, 1 + 1e-6)))
`), `Rational Field True False True False
True True True False True False
`);
});
