// The proofs behind simple_factors(): what happens when the first Hecke
// operators do not separate the newforms. Ordinary spaces of small level
// never need the refinement, so it is forced here by decomposing with T_2
// (or the first prime not dividing the level) alone. Factors are Sage 10.10's.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..", "..");
const sage = (code: string) =>
  execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--sage", "-c", code], {
    encoding: "utf8",
    maxBuffer: 1 << 24,
  })
    .trim()
    .split("\n");

const spaces = "[(14,4,1),(34,4,1),(49,2,1),(64,2,1),(77,2,1),(90,2,1),(96,2,-1),(49,2,0)]";
const key =
  "key = lambda F: sorted((D.level(), D.sign(), D.dimension(), str(D.hecke_polynomial(7)), str(D.hecke_polynomial(11))) for D in F)";

test("modular symbols: a decomposition too coarse at first is refined to Sage's simple factors", () => {
  const out = sage(`import _sage_modsym as ms, _sage_modsym_split as sd
first, step, refined = sd._decompose, sd._next_block_prime, []
sd._decompose = lambda M, bound: first(M, int(2))
def counted(D):
    refined.append(D.dimension())
    return step(D)
sd._next_block_prime = counted
${key}
for N, k, s in ${spaces}:
    M = ModularSymbols(N, k, s, use_cache=False)
    refined.clear()
    print(key(M.simple_factors()))
    print(key(M.cuspidal_submodule().new_submodule().simple_factors()))
    assert refined, (N, k, s)`);
  const want = readFileSync(join(root, "test", "sage-modsym-certify.sage1010.txt"), "utf8").trim().split("\n");
  assert.deepEqual(out, want.slice(0, 16));
});

test("modular symbols: a subspace with orbits of several levels keeps them all when refined", () => {
  // The coarse blocks of these subspaces hold orbits of different levels.
  const out = sage(`import _sage_modsym as ms, _sage_modsym_split as sd
first, part, fell = sd._decompose, sd._certified_part, []
sd._decompose = lambda M, bound: first(M, int(2))
def counted(M):
    pairs = part(M)
    fell.append(pairs is None)
    return pairs
sd._certified_part = counted
${key}
for N, k, s, p in [(42,2,1,3),(77,2,0,7),(30,4,1,2),(28,4,1,0),(90,2,1,0)]:
    C = ModularSymbols(N, k, s, use_cache=False).cuspidal_submodule()
    fell.clear()
    print(key((C.new_submodule(p) if p else C.old_submodule()).simple_factors()))
    assert fell == [True], (N, k, s, p, fell)`);
  const want = readFileSync(join(root, "test", "sage-modsym-certify.sage1010.txt"), "utf8").trim().split("\n");
  assert.deepEqual(out, want.slice(19));
});

test("modular symbols: q-expansions of a simple factor do not depend on the precision asked for", () => {
  const out = sage(`F = sorted(ModularSymbols(67,2,1).cuspidal_submodule().simple_factors(), key=lambda D: str(D.hecke_polynomial(2)))
for D in F:
    print([list(D.q_expansion_basis(p)) for p in (2,3,4)])`);
  const want = readFileSync(join(root, "test", "sage-modsym-certify.sage1010.txt"), "utf8").trim().split("\n");
  assert.deepEqual(out, want.slice(16, 19));
});

test("modular symbols: the bounds of the proofs", () => {
  // Sturm bounds: weight * index / 12 at level N * prod(p : p || N), plus 1.
  // Eisenstein characters: conductor c with c^2 | N, so units modulo R with
  // R^2 the largest square dividing N. 2 has order 3 modulo 7; {1, 3} is
  // not all of (Z/8)^*.
  assert.deepEqual(
    sage(`import _sage_modsym as ms, _sage_modsym_split as sd
A = lambda N, k: ModularSymbols(N, k, 1)
print([(N, k, sd._proof_bound(A(N, k)) == k*Gamma0(M).index()//12 + 1) for N, k, M in [(11,2,121),(12,2,36),(18,4,36),(27,2,27),(30,2,900)]])
print([sd._primes_generate(int(N), int(p)) for N, p in [(15,1),(25,1),(25,2),(49,2),(49,3),(64,3),(64,5),(63,1),(63,2)]])`),
    [
      "[(11, 2, True), (12, 2, True), (18, 4, True), (27, 2, True), (30, 2, True)]",
      "[True, False, True, False, True, False, True, False, True]",
    ],
  );
});

test("modular symbols: refining a block finds a primitive element for both operators", () => {
  // On Q(sqrt2, sqrt3) with basis 1, a, b, ab: t = sqrt2, H = sqrt3 - sqrt2.
  // t + H = sqrt3 has one factor but generates only a subfield. With t = r
  // on two copies of Q(sqrt2), H = (r, r) keeps one block and (r, -r) splits.
  assert.deepEqual(
    sage(`import _sage_modsym as ms, _sage_modsym_split as sd
from fractions import Fraction as Fr
mat = lambda rows: [[Fr(int(x)) for x in r] for r in rows]
one = mat([[i == j for j in range(4)] for i in range(4)])
a = mat([[0,1,0,0],[2,0,0,0],[0,0,0,1],[0,0,2,0]])
b = mat([[0,0,1,0],[0,0,0,1],[3,0,0,0],[0,3,0,0]])
sub = lambda X, Y: [[x - y for x, y in zip(r, s)] for r, s in zip(X, Y)]
flip = [a[0], a[1], [-x for x in a[2]], [-x for x in a[3]]]
refine = lambda t, H: sorted((len(B), P.r, bool(P.contains(ms._restrict(B, H)))) for B, P in sd._refine(one, sd._Prim(t, int(2)), H, int(4)))
print(refine(a, sub(b, a)), refine(a, b), refine(a, a), refine(a, flip))`),
    ["[(4, 4, True)] [(4, 4, True)] [(4, 2, True)] [(2, 2, True), (2, 2, True)]"],
  );
});

test("modular symbols: a copy or a pickle keeps the choice of basis", () => {
  assert.deepEqual(
    sage(`import pickle, copy
M = ModularSymbols(11, sagemath_basis=True)
N = ModularSymbols(11)
print([[X.hecke_matrix(2) == Y.hecke_matrix(2) for X in (pickle.loads(pickle.dumps(Y)), copy.copy(Y), copy.deepcopy(Y))] for Y in (M, N)], M.hecke_matrix(2) == N.hecke_matrix(2))`),
    ["[[True, True, True], [True, True, True]] False"],
  );
});
