// The coercion model's rules (lib/_parents.py, design/coercion.md sections 4 to 6), on toy families whose
// parents declare their rules: discovery (direct rules, terminal negatives, embeddings, composites through declared
// sources), its determinism and memo, the lifecycle (registration, then the freeze), the entry depth counter, the
// operations' order (action, coercion with the left operand winning, pushout taking both), the pushout's merge of
// two towers, comparisons without a common parent, partial maps, and the compatibility hook's re-entry guard.  Each
// test names the rule whose mutant it catches (section 11).
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const cli = join(__dirname, "..", "src", "cli.js");
const dir = mkdtempSync(join(tmpdir(), "sb-coercion-"));
const WALL = (ms: number) => ms * (Number(process.env.SAGEBRUSH_TIME_SCALE) || 1);

// Toy parents: Toy(name, rules, ...) coerces from the parents its rules name (True, False: a terminal negative, or a
// function giving a Map); its elements carry a value, converted unchanged.  Functors build toy parents by name, one
// parent a name.
const PRELUDE = String.raw`
import operator as op
import _parents as P
from _parents import Parent, Element, Map, CoercionException, ConstructionFunctor, coercion_model as cm

class T(Element):
    __slots__ = ("_parent", "v")
    def __init__(self, p, v):
        self._parent = p
        self.v = v
    def _add_(self, o): return T(self._parent, self.v + o.v)
    def _sub_(self, o): return T(self._parent, self.v - o.v)
    def _mul_(self, o): return T(self._parent, self.v * o.v)
    def _cmp_(self, o, f): return f(self.v, o.v)
    def __repr__(self): return "%s(%r)" % (self._parent.name, self.v)

class Toy(Parent):
    def __init__(self, name, rules=None, sources=(), targets=(), embeddings=(), construction=None, actions=None, freeze=True):
        self.name = name
        self.rules = dict(rules or {})
        self._cons = construction
        self.actions = dict(actions or {})
        for s in sources:
            self._declare_coercion_source(s)
        for t in targets:
            self._declare_coercion_target(t)
        for e in embeddings:
            self.register_embedding(e(self))
        if freeze:
            self._freeze_coercion_()
    def __repr__(self): return self.name
    def __call__(self, x): return T(self, x.v if isinstance(x, T) else x)
    def _coerce_map_from_(self, S):
        r = self.rules.get(getattr(S, "name", S))
        return r(self, S) if callable(r) else r
    def construction(self): return self._cons
    def _get_action_(self, S, o, left):
        f = self.actions.get((getattr(S, "name", None), o, left))
        return P.Action(self, S, o, f) if f else None

def chain(names, **kw):
    """parents names[0] <- names[1] <- ...: each declares the next as its source, the last pair a direct rule."""
    ps = {names[-1]: Toy(names[-1])}
    for i in range(len(names) - 2, -1, -1):
        nxt = ps[names[i + 1]]
        ps[names[i]] = Toy(names[i], sources=(nxt,), rules={nxt.name: True})
    return ps

REG = {}
def ring(name, cons=None, **kw):
    if name not in REG:
        REG[name] = Toy(name, construction=cons, **kw)
    return REG[name]

class F(ConstructionFunctor):
    def __init__(self, kind, rank, arg=None):
        self.kind, self.rank, self.arg = kind, rank, arg
    def _key(self): return (self.kind, self.arg)
    def merge(self, other):
        if isinstance(other, F) and other.kind == self.kind == "Completion":
            return F("Completion", self.rank, min(self.arg, other.arg))
        return ConstructionFunctor.merge(self, other)
    def __repr__(self): return "%s[%s]" % (self.kind, self.arg)
    def __call__(self, R):
        n = R.name
        name = {"Frac": "Frac(%s)" % n if n != "Z" else "Q", "Quot": "%s/%s" % (n, self.arg),
                "Poly": "%s[%s]" % (n, self.arg), "Series": "%s[[%s]]" % (n[:-3] if n.endswith("[s]") else n, "s"),
                "Completion": "C%s(%s)" % (self.arg, n)}[self.kind]
        return ring(name, (self, R))
`;

function py(code: string, timeout = 120000) {
  const f = join(dir, "t" + Math.random().toString(36).slice(2) + ".py");
  writeFileSync(f, PRELUDE + "\n" + code + "\n");
  const r = spawnSync(process.execPath, [cli, f], { encoding: "utf8", timeout: WALL(timeout) });
  assert.equal(r.stderr, "", r.stderr);
  return r.stdout;
}

test("discovery: a direct rule, a terminal negative stops it (X1), embeddings and declared sources compose", () => {
  const out = py(String.raw`
K = Toy("K")
Fr = Toy("Frac", rules={"K": True})
SR = Toy("SR", rules={"Frac": True, "K": False}, sources=(Fr,))
# (both edges exist, the composite doesn't: SR's own False for K is terminal)
print(SR.has_coerce_map_from(Fr), Fr.has_coerce_map_from(K), SR.has_coerce_map_from(K))
# (a terminal negative on the path, not at the top: A <- B <- C with B's False for C)
C = Toy("C"); B = Toy("B", rules={"C": False}); A = Toy("A", sources=(B,), rules={"B": True})
print(A.coerce_map_from(C))
# (declared sources: A2 <- B2 <- C2, a composite in declaration order)
ps = chain(["A2", "B2", "C2"])
print(ps["A2"].coerce_map_from(ps["C2"]))
print(ps["A2"].coerce_map_from(ps["C2"])(T(ps["C2"], 5)))
# (an embedding registered while E is constructed: E -> R2, and R1 from R2)
R2 = Toy("R2")
R1 = Toy("R1", rules={"R2": True})
E = Toy("E", embeddings=(lambda s: Map(s, R2, kind="Embedding"),))
print(R2.coerce_map_from(E).domain(), R1.has_coerce_map_from(E), R1.has_coerce_map_from(Toy("X")))
`);
  assert.equal(out, [
    "True True False",
    "None",
    "Composite map:\n  From: C2\n  To:   A2\n  Defn:   Coercion map:\n          From: C2\n          To:   B2\n        then\n          Coercion map:\n          From: B2\n          To:   A2",
    "A2(5)",
    "E True False",
  ].join("\n") + "\n");
});

test("discovery never uses another pair's memo: a warm lookup answers as a cold one", () => {
  // P0 <- P1 <- ... <- P6: P3 finds P6 within the search depth, P0 doesn't; with P3's answer memoised, P0 still
  // doesn't (a discovery reading the memo as an edge would find P0 <- P3 <- P6).
  const out = py(String.raw`
ps = chain(["P%d" % i for i in range(7)])
cm.search_depth = 4
P.clear_caches()
cold = ps["P0"].coerce_map_from(ps["P6"])
P.clear_caches()
mid = ps["P3"].coerce_map_from(ps["P6"])
warm = ps["P0"].coerce_map_from(ps["P6"])
print(cold, mid is not None, warm)
`);
  assert.equal(out, "None True None\n");
});

test("the lifecycle: registrations before the freeze only; no lookup before it, and none cached", () => {
  const out = py(String.raw`
R2 = Toy("R2")
E = Toy("E", embeddings=(lambda s: Map(s, R2),))
before = R2.has_coerce_map_from(E)
try:
    E.register_embedding(Map(E, Toy("R3")))
except RuntimeError as e:
    print("late:", e)
print(before, R2.has_coerce_map_from(E), Toy("R3").has_coerce_map_from(E))
# (a constructor that looks itself up before its freeze: refused, and its answer after the freeze is the frozen data's)
class Early(Toy):
    def __init__(self):
        Toy.__init__(self, "Early", freeze=False)
        S = Toy("Src")
        try:
            self.has_coerce_map_from(S)
        except CoercionException as e:
            print("early:", e)
        self.rules["Src"] = True
        self._freeze_coercion_()
        self.src = S
e = Early()
print(e.has_coerce_map_from(e.src))
`);
  assert.equal(out, "late: coercion data of E is frozen\nTrue True False\nearly: Early is still being constructed\nTrue\n");
});

test("the entry depth counter refuses with a CoercionException, which isn't cached", () => {
  // (a rule that looks up another pair: two nested entries; with a bound of 1 the inner one is refused, and the
  // same lookup with the bound raised answers)
  const out = py(String.raw`
Y = Toy("Y"); X = Toy("X", rules={"Y": True})
class Nested(Toy):
    def _coerce_map_from_(self, S):
        return X.has_coerce_map_from(Y) or None
N = Nested("N"); S = Toy("S")
cm.max_depth = 1
try:
    N.coerce_map_from(S)
except CoercionException as e:
    print("refused:", e)
cm.max_depth = 64
print(N.has_coerce_map_from(S))
`);
  assert.equal(out, "refused: coercion search too deep: X, Y\nTrue\n");
});

test("action and compatibility lookups guard both construction and depth", () => {
  const out = py(String.raw`
B = Toy("B")
A = Toy("A", actions={("B", op.mul, True): lambda x, y: "action"}, freeze=False)
def show(f):
    try:
        print(f())
    except CoercionException as e:
        print("CoercionException:", e)

show(lambda: cm.get_action(A, B, op.mul))
show(lambda: cm.get_action(B, A, op.mul))
A._freeze_coercion_()
print(cm.get_action(A, B, op.mul).act(A(1), B(1)))

class Recursive(Toy):
    def _get_action_(self, S, operation, left):
        return cm.get_action(self, S, operation)
R = Recursive("R")
cm.max_depth = 4
show(lambda: cm.get_action(R, B, op.mul))
print(cm._depth)

class Legacy:
    def parent(self): return "LegacyRing"
    def __radd__(self, other): return "legacy reflected"
    def __eq__(self, other): return "legacy comparison"

x = Legacy()
cm.max_depth = 0
show(lambda: A(1) + x)
show(lambda: A(1) == x)
cm.max_depth = 4
show(lambda: Toy("Early", freeze=False)(1) + x)
print(A(1) + x, A(1) == x, cm._depth)
`);
  assert.equal(out, [
    "CoercionException: A is still being constructed",
    "CoercionException: A is still being constructed",
    "action",
    "CoercionException: coercion search too deep: R, B",
    "0",
    "CoercionException: coercion search too deep: A, 'LegacyRing'",
    "CoercionException: coercion search too deep: A, 'LegacyRing'",
    "CoercionException: Early is still being constructed",
    "legacy reflected legacy comparison 0",
  ].join("\n") + "\n");
});

test("evicted maps release temporary Python type domains", () => {
  // Run the shared model under CPython so collection runs before the count.
  const src = join(__dirname, "..", "..", "lib");
  const r = spawnSync("python3", ["-B", "-c", String.raw`
import gc, operator, sys, weakref
sys.path.insert(0, sys.argv[1])
import _parents as P

class Owner(P.Parent):
    def _coerce_map_from_(self, source): return True
    def __call__(self, x): return x

owner = Owner()
owner._freeze_coercion_()
P._MAPS.per_owner = 2
types = []
for i in range(20):
    T = type("Temporary%d" % i, (), {})
    m = owner.coerce_map_from(T)
    if i == 0:
        held = m
    types.append(weakref.ref(T))
del T, m
def live():
    gc.collect()
    return [i for i, ref in enumerate(types) if ref() is not None]
print(live(), P._MAPS.owner_count(owner))
P.clear_caches()
T = types[0]()
print(live(), held.domain() is P.SetPythonType(T), type(held(T())) is T)
del T, held
print(live())
`, src], { encoding: "utf8", timeout: WALL(120000) });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "[0, 18, 19] 2\n[0] True True\n[]\n");
});

test("the memo is bounded per parent and in all, and an evicted answer comes back the same", () => {
  const out = py(String.raw`
Z = Toy("Z")
class AnyZn(Toy):
    def _coerce_map_from_(self, S):
        return True if getattr(S, "name", "").startswith("Z") else None
A = AnyZn("A")
P._MAPS.per_owner, P._MAPS.total = 8, 20
first = [A.coerce_map_from(Toy("Z%d" % i)) is not None for i in range(30)]
print(all(first), P._MAPS.owner_count(A), len(P._MAPS) <= 20)
# (10^5 parents, each mixed with one parent through the model: the memos stay within their bounds)
P._MAPS.per_owner, P._MAPS.total = 256, 65536
P.clear_caches()
z = T(Z, 1)
for n in range(10**5):
    Zn = Toy("Z%d" % n, rules={"Z": True})
    w = T(Zn, n) + z
print(w, P._MAPS.owner_count(Z) <= 256, len(P._MAPS) <= 65536, len(P._PLANS) <= 65536)
`, 600000);
  assert.equal(out, "True 8 True\nZ99999(100000) True True True\n");
});

test("operations: an action first for * (never for +), then a coercion, the left operand's parent winning both ways", () => {
  const out = py(String.raw`
S = Toy("S")
# (M offers an action for + too: the model never asks for one there)
M = Toy("M", rules={"S": True}, actions={("S", op.mul, True): lambda x, y: ("acted", x.v, y.v),
                                         ("S", op.add, True): lambda x, y: ("acted +", x.v, y.v)})
m, s = T(M, 2), T(S, 3)
print(m * s, m + s)
# (both ways: RR and RDF; the left operand's parent wins)
A = Toy("A"); B = Toy("B", rules={"A": True}); A.rules["B"] = True
print(T(A, 1) + T(B, 2), T(B, 2) + T(A, 1))
`);
  assert.equal(out, "('acted', 2, 3) M(5)\nA(3) B(3)\n");
});

test("the pushout merges two towers in order (K1): C7 and C9, merges of one kind, and an ambiguity", () => {
  const out = py(String.raw`
from _parents import pushout
Z = ring("Z")
Q = F("Frac", 5)(Z)
Z6 = F("Quot", 4.5, 6)(Z)
Zs = F("Poly", 9, "s")(Z)
Zss = F("Series", 4, "s")(Zs)
print(pushout(Zss, Z6))                   # C7: (Z/6)[[s]]
Qt = F("Poly", 9, "t")(Q)
FQt = F("Frac", 5)(Qt)
R53 = F("Completion", 4, 53)(Q)
print(pushout(FQt, R53))                  # C9: Frac(R[t])
R24 = F("Completion", 4, 24)(Q)
print(pushout(R53, R24))                  # the smaller precision
Zx = F("Poly", 9, "x")(Z); Qy = F("Poly", 9, "y")(Q)
try:
    pushout(Zx, Qy)
except CoercionException as e:
    print(type(e).__name__, e)
`);
  assert.equal(out, "Z/6[[s]]\nFrac(C53(Q)[t])\nC24(Q)\nCoercionException ('Ambiguous Base Extension', Z[x], Q[y])\n");
});

test("arithmetic needs both operands to coerce into the pushout (C13): GF(5) and QQ", () => {
  const out = py(String.raw`
Z = ring("Z")
Q = ring("Q", (F("Frac", 5), Z), rules={"Z": True})
G = ring("Z/5", (F("Quot", 4.5, 5), Z), rules={"Z": True})
class FieldFrac(F):
    def __call__(self, R): return R if R.name == "Z/5" else F.__call__(self, R)
Q._cons = (FieldFrac("Frac", 5), Z)
from _parents import pushout
print(pushout(G, Q))
try:
    T(G, 3) + T(Q, 1)
except TypeError as e:
    print(e)
`);
  assert.equal(out, "Z/5\nunsupported operand parent(s) for +: 'Z/5' and 'Q'\n");
});

test("comparisons without a common parent (X5), partial maps (X2), and the hook's re-entry guard", () => {
  const out = py(String.raw`
A = Toy("A"); B = Toy("B")
a, b = T(A, 1), T(B, 1)
print(a == b, a != b, a > None, a < None)
try:
    a < b
except TypeError as e:
    print(e)
# (a partial map: the coercion exists, and an element it doesn't cover is its TypeError, not a wrong answer)
def partial(R, S):
    def f(x):
        if x.v < 0:
            raise TypeError("%r is not in the image" % (x,))
        return T(R, x.v)
    return Map(S, R, f)
C = Toy("C", rules={"D": partial}); D = Toy("D")
print(C.has_coerce_map_from(D), T(C, 1) + T(D, 2))
try:
    T(C, 1) + T(D, -2)
except TypeError as e:
    print(e)
# (an operand of a family not on Parent, whose reflected method calls back into the model: the re-entry gives up,
# and the operation is Sage's TypeError, never a recursion)
class Legacy:
    def parent(self): return "LegacyRing"
    def __radd__(self, other): return other + self
try:
    T(A, 1) + Legacy()
except TypeError as e:
    print(e)
`);
  assert.equal(out, [
    "False True True False",
    "unsupported operand parent(s) for <: 'A' and 'B'",
    "True C(3)",
    "D(-2) is not in the image",
    "unsupported operand parent(s) for +: 'A' and 'LegacyRing'",
  ].join("\n") + "\n");
});

test("a transient refusal inside a plan's pushout isn't cached: answered at top level, and after the freeze", () => {
  // (A and B meet in T, a coercion target A declares: a sum refused while nested, then the same sum at top level;
  // C and D meet in T2, not yet frozen, then frozen; no memo is cleared in between)
  const out = py(String.raw`
Tp = Toy("T", rules={"A": True, "B": True})
A = Toy("A", targets=(Tp,)); B = Toy("B")
cm._depth = 62
try:
    print(A(1) + B(2))
except CoercionException as e:
    print("refused:", e)
cm._depth = 0
print(A(1) + B(2))
T2 = Toy("T2", rules={"C": True, "D": True}, freeze=False)
C = Toy("C", targets=(T2,)); D = Toy("D")
try:
    print(C(1) + D(2))
except CoercionException as e:
    print("refused:", e)
T2._freeze_coercion_()
print(C(1) + D(2))
`);
  assert.equal(out, "refused: coercion search too deep: T, A\nT(3)\nrefused: T2 is still being constructed\nT2(3)\n");
});
