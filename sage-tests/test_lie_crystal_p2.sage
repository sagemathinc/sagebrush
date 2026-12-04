# Crystals and Lie theory regression contracts against Sage 10.10.
import sys
sys.tracebacklimit = int()

L = lambda t: RootSystem(t).weight_lattice()
E = lambda t: RootSystem(t).ambient_space()
R = lambda t: WeylCharacterRing(t, style="coroots")
K = lambda n, s: crystals.KirillovReshetikhin(["C", n, 1], 1, s)
C = crystals.Letters("A1")

def mismatched_signature():
    T = crystals.TensorProduct(C, C)
    highest = T(C(2), C(1))
    return T.crystal_morphism({highest: T(C(1), C(2))})(highest)

def full_generators():
    T = crystals.TensorProduct(C, C)
    return T.module_generators is T, len(T.module_generators), list(T.module_generators)

def exceptional_zero(t):
    B = crystals.HighestWeight(L(t).zero())
    b = B.module_generators[0]
    return (B.cardinality(), B.module_generators, b.weight(), b.epsilon(1),
            b.phi(1), b.e(1), b.f(1))

def zero_arrows(n, s):
    return sorted((str(b), str(b.e(0)), str(b.f(0)), b.epsilon(0), b.phi(0)) for b in K(n, s))

rows = [
    (7, "B2 + C2 characters", lambda: R("B2")(1, 0) + R("C2")(1, 0)),
    (7, "B2 * C2 characters", lambda: R("B2")(1, 0) * R("C2")(1, 0)),
    (7, "A1 + A1 characters", lambda: R("A1")(1) + R("A1")(1)),
    (14, "A1 == B2 ambient vectors", lambda: E("A1")((1, 0)) == E("B2")((1, 0))),
    (14, "A1 + B2 ambient vectors", lambda: E("A1")((1, 0)) + E("B2")((1, 0))),
    (14, "A1 + A2 lattice weights", lambda: L("A1").fundamental_weight(1) + L("A2").fundamental_weight(1)),
    (14, "A1 == A1 ambient vectors", lambda: E("A1")((1, 0)) == E("A1")((1, 0))),
    (15, "A1 * B2 Weyl reflections", lambda: WeylGroup("A1").simple_reflection(1) * WeylGroup("B2").simple_reflection(2)),
    (15, "A1 * A1 Weyl reflections", lambda: WeylGroup("A1").simple_reflection(1) * WeylGroup("A1").simple_reflection(1)),
    (20, "negative symmetric and exterior degrees", lambda: (R("A1")(1).symmetric_power(-1), R("A1")(1).exterior_power(-2))),
    (20, "zero symmetric and exterior degrees", lambda: (R("A1").zero().symmetric_power(0), (-R("A1")(1)).exterior_power(0))),
    (20, "noninteger symmetric degree", lambda: R("A1")(1).symmetric_power(-QQ(1)/2)),
    (20, "noninteger exterior degree", lambda: R("A1")(1).exterior_power(QQ(3)/2)),
    (21, "nonintegral ambient highest weight in coroot style", lambda: R("A1")([QQ(1)/2]).degree()),
    (21, "nonintegral coroot labels", lambda: R("A2")((QQ(1)/2, 0))),
    (21, "nonintegral ambient vector", lambda: WeylCharacterRing("A1")(E("A1")((QQ(1)/2, 0)))),
    (21, "nondominant coroot labels", lambda: R("A2")(-2, 0)),
    (21, "valid half-integral B2 spin highest weight", lambda: WeylCharacterRing("B2")([QQ(1)/2, QQ(1)/2]).degree()),
    (22, "A1 letter character in B2 ring", lambda: C.character(R("B2"))),
    (22, "B2 letter character in C2 ring", lambda: crystals.Letters("B2").character(R("C2"))),
    (22, "A1 letter character in A1 ring", lambda: C.character(R("A1"))),
    (23, "morphism with unequal weights", lambda: C.crystal_morphism({C(1): C(2)})(C(1))),
    (23, "morphism with unequal epsilons", mismatched_signature),
    (23, "unchecked morphism", lambda: C.crystal_morphism({C(1): C(2)}, check=False)(C(1))),
    (23, "endomorphism of A1 letters", lambda: [C.crystal_morphism({C(1): C(1)})(b) for b in C]),
    (23, "morphism into A2 letters", lambda: C.crystal_morphism({C(1): crystals.Letters("A2")(1)})(C(1))),
    (24, "A1 LSPaths generator", lambda: crystals.HighestWeight(L("A1").fundamental_weight(1), model="LSPaths").module_generators[0]),
    (24, "A2 LSPaths crystal", lambda: crystals.HighestWeight(L("A2").fundamental_weight(1), model="LSPaths").list()),
    (24, "A1 Nakajima monomial crystal", lambda: crystals.HighestWeight(L("A1").fundamental_weight(1), model="NakajimaMonomials").list()),
    (24, "A1 tableaux crystal", lambda: crystals.HighestWeight(L("A1").fundamental_weight(1), model="Tableaux").list()),
    (24, "invalid crystal model", lambda: crystals.HighestWeight(L("A1").fundamental_weight(1), model="unknown")),
    (25, "E6 trivial highest-weight crystal", lambda: exceptional_zero("E6")),
    (25, "E7 trivial highest-weight crystal", lambda: exceptional_zero("E7")),
    (26, "A1 reflection of a fundamental weight", lambda: L("A1").fundamental_weight(1).simple_reflection(1)),
    (26, "A2 reflection fixes the other fundamental weight", lambda: L("A2").fundamental_weight(1).simple_reflection(2)),
    (26, "B2 reflection of a fundamental weight", lambda: L("B2").fundamental_weight(2).simple_reflection(2)),
    (26, "A1 reflection with an invalid node", lambda: L("A1").zero().simple_reflection(2)),
    (27, "A1 simple root", lambda: RootSystem("A1").root_lattice().simple_root(1)),
    (27, "affine simple root family", lambda: RootSystem(["A", 2, 1]).root_lattice().simple_roots()),
    (27, "B2 simple root reflection", lambda: RootSystem("B2").root_lattice().simple_root(1).simple_reflection(2)),
    (27, "root reflection with a node outside the index set", lambda: (RootSystem("A1").root_lattice().simple_root(1).simple_reflection(2), RootSystem("B2").root_lattice().simple_root(1).simple_reflection(3))),
    (27, "A2 root space division", lambda: RootSystem("A2").root_space().simple_root(2)/2),
    (28, "one by one Cartan determinant", lambda: CartanMatrix([[2]]).det()),
    (28, "finite and singular Cartan determinants", lambda: (CartanMatrix([[2, -1], [-2, 2]]).det(), CartanMatrix([[2, -2], [-2, 2]]).det())),
    (29, "full tensor generators", full_generators),
    (29, "generated tensor generators", lambda: crystals.TensorProduct(C, C, generators=[[C(1), C(1)]]).module_generators),
    (30, "C1 width-two affine strings", lambda: zero_arrows(1, 2)),
    (30, "C2 one-box affine strings", lambda: zero_arrows(2, 1)),
    (30, "C2 width-two affine strings", lambda: zero_arrows(2, 2)),
    (30, "C3 width-three affine strings", lambda: zero_arrows(3, 3)),
    (31, "negative A1 shape", lambda: crystals.Tableaux("A1", shape=[-1])),
    (31, "increasing A2 shape", lambda: crystals.Tableaux("A2", shape=[1, 2])),
    (31, "negative C2 shape", lambda: crystals.Tableaux("C2", shape=[1, -1])),
    (31, "overheight B2 shape", lambda: crystals.Tableaux("B2", shape=[1, 1, 1])),
    (31, "valid signed D3 shape", lambda: crystals.Tableaux("D3", shape=[2, 1, -1]).cardinality()),
    (31, "invalid signed D3 shape", lambda: crystals.Tableaux("D3", shape=[2, 1, -2])),
    (31, "valid B2 half-integer shape", lambda: crystals.Tableaux("B2", shape=[QQ(3)/2, QQ(1)/2]).cardinality()),
    (31, "noninteger A1 shape", lambda: crystals.Tableaux("A1", shape=[QQ(1)/3])),
    (31, "short C2 half-integer shape", lambda: crystals.Tableaux("C2", shape=[QQ(1)/2])),
    (31, "valid shape with trailing zero", lambda: crystals.Tableaux("A2", shape=[2, 0])),
    (32, "invalid subcrystal direction", lambda: list(C.subcrystal(direction="up"))),
    (32, "bounded lower and upper subcrystals", lambda: (list(C.subcrystal(generators=[C(1)], direction="lower", max_depth=1)), list(C.subcrystal(generators=[C(2)], direction="upper", max_depth=0)))),
    (33, "empty index set for A1 descents", lambda: WeylGroup("A1").simple_reflection(1).descents(index_set=[])),
    (33, "empty index set for A1 first descent", lambda: WeylGroup("A1").simple_reflection(1).first_descent(index_set=[])),
    (33, "default and restricted A2 descents", lambda: (WeylGroup("A2").simple_reflection(1).descents(), WeylGroup("A2").simple_reflection(1).descents(index_set=[2]))),
    (34, "rank zero string type", lambda: (CartanType("A0").rank(), CartanType("A0").index_set(), CartanType("A0").is_irreducible())),
    (34, "rank zero list type and matrix", lambda: (CartanType(["A", 0]), CartanType(["A", 0]).cartan_matrix().det())),
    (34, "rank zero ambient and Weyl group", lambda: (E("A0").dimension(), E("A0").roots(), WeylGroup("A0").cardinality())),
    (34, "invalid affine type A0", lambda: CartanType(["A", 0, 1])),
    (34, "invalid finite type B0", lambda: CartanType(["B", 0])),
]

for item, label, case in rows:
    try:
        print(item, label, "->", repr(case()))
    except Exception as error:
        print(item, label, "->", type(error).__name__, repr(str(error)))
