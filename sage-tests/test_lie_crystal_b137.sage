# B137 regression cases, with Sage 10.10 output.
import sys
sys.tracebacklimit = 0

def row(number, case):
    try:
        print(number, case())
    except Exception as e:
        print(number, type(e).__name__)

def L(t, extended=False):
    return RootSystem(t).weight_lattice(extended=extended)

def E(t):
    return RootSystem(t).ambient_space()

def R(t):
    return WeylCharacterRing(t, style="coroots")

def K(t, r, s):
    return crystals.KirillovReshetikhin(t, r, s)

a = ["A", 2, 1]
b = ["B", 2, 1]
bc = ["BC", 1, 2]
c = ["C", 2, 1]

def promotion():
    k = K(a, 2, 3)
    x = k(rows=[[2, 2, 2], [3, 3, 3]])
    y = x.f(0)
    return y, y.e(0) == x, sum(z.f(0) is not None for z in k)

def g2():
    g = crystals.HighestWeight(L("G2").fundamental_weight(2))
    return g.cardinality(), g.module_generators[0], [sum(x.f(i) is not None for x in g) for i in (1, 2)]

def signed_d():
    g = crystals.Tableaux("D3", shape=[1, 1, -1])
    return g.cardinality(), g.module_generators[0].weight(), g.module_generators[0]

def monomial_character():
    g = crystals.NakajimaMonomials("A2", L("A2").fundamental_weight(2))
    return g.character(), g.character(R("A2"))

def virtual():
    r = R("A1")
    v = -r.one()
    return v.exterior_square(), v.symmetric_power(2), (-r([1])).exterior_power(3).degree()

def coefficient_ring():
    p = RootSystem("A1").weight_space(GF(2))
    w = p.fundamental_weight(1)
    return 2*w, w+w, w.simple_reflection(1), p.base_ring() == GF(2)

def another_coefficient_ring():
    f = GF(5)
    w = RootSystem("A1").weight_space(f).fundamental_weight(1)
    return w.simple_reflection(1), f(2)*w, w.coefficient(1).parent() == f

def affine_weyl_action():
    p = L(["A",1,1])
    w = p.weyl_group(prefix="s")
    s0, s1 = w.simple_reflections()
    return s0.action(p.fundamental_weight(0)), s0.reduced_word(), (s0*s1).reduced_word()

def dual_roots():
    return [E(CartanType(t).dual()).simple_roots()[1] for t in ("G2", "F4")]

def e6_dual():
    a = crystals.Letters("E6")
    b = crystals.Letters("E6", dual=True)
    return a == b, a.module_generators, b.module_generators

row(1, promotion)
row(2, g2)
row(3, signed_d)
row(4, monomial_character)
row(5, lambda: [K(b, 2, s).classical_decomposition().cardinality() for s in (1, 2, 3, 4)])
row(6, virtual)
row(7, lambda: R("B2")(1,0) + R("C2")(1,0))
row(8, lambda: (R("A1")([1,1]), R("A2")([2,1,0]), R("A2")([1,0])))
row(9, dual_roots)
row(10, lambda: [RootSystem(CartanType(["BC", n, 2]).dual()).cartan_matrix().list() for n in (1, 2)])
row(11, lambda: [L(t, True).null_root() for t in (bc, CartanType(bc).dual(), ["BC", 2, 2], a)])
row(12, lambda: (L(["A",1,1]).fundamental_weight(0).simple_reflection(0), L(a).null_root()))
row(13, coefficient_ring)
row("14a", lambda: E("A1")((1,0)) == E("B2")((1,0)))
row("14b", lambda: L("A1").fundamental_weight(1) + L("B2").fundamental_weight(1))
row("14c", lambda: E("A1")((1,0)) + E("B2")((1,0)))
row(15, lambda: WeylGroup("A1").simple_reflection(1) * WeylGroup("B2").simple_reflection(2))
row(16, lambda: [E("A1")(v) for v in ((), (1,), (1,2), (1,2,3))])
row(17, lambda: (CartanType("D2").is_irreducible(), CartanType("D2").is_reducible(), CartanType("D3").is_irreducible()))
row(18, e6_dual)
row(19, lambda: (crystals.infinity.Tableaux("A1").is_finite(), crystals.infinity.NakajimaMonomials("A1").is_finite(), crystals.elementary.Elementary("A1", 1).is_finite(), crystals.Letters("A1").is_finite()))
row(20, lambda: (R("A1")([1]).symmetric_power(-1), R("A1")([1]).exterior_power(-2)))
row(21, lambda: R("A1")([QQ(1)/2]).degree())
row(22, lambda: crystals.Letters("A1").character(R("B2")))
def morphism():
    x = crystals.Letters("A1")
    return x.crystal_morphism({x(1):x(2)})(x(1))
row(23, morphism)
row(24, lambda: crystals.HighestWeight(L("A1").fundamental_weight(1), model="LSPaths").module_generators[0])
row(25, lambda: crystals.HighestWeight(L("E6").zero()).cardinality())
row(26, lambda: L("A1").fundamental_weight(1).simple_reflection(1))
row(27, lambda: (RootSystem("A1").root_lattice().simple_root(1), RootSystem("B2").root_space(QQ).simple_root(2)))
row(28, lambda: (CartanMatrix([[2]]).det(), CartanMatrix([[2,-3],[-3,2]]).det()))
def tensor():
    x = crystals.Letters("A1")
    return len(crystals.TensorProduct(x,x).module_generators)
row(29, tensor)
row(30, lambda: K(c,1,1).module_generator().e(0))
row(31, lambda: crystals.Tableaux("A1",shape=[-1]).cardinality())
row(32, lambda: list(crystals.Letters("A1").subcrystal(direction="up")))
row(33, lambda: (WeylGroup("A1").simple_reflection(1).descents(index_set=[]), WeylGroup("A1").simple_reflection(1).descents()))
row(34, lambda: (CartanType("A0").rank(), CartanType("A0").index_set(), E("A0").dimension()))

# Check neighboring cases for the same operations.
def more_promotion():
    result = []
    for n, r, s in [(2, 1, 4), (3, 2, 3), (3, 3, 4)]:
        k = K(["A", n, 1], r, s)
        edges = [(x, x.f(0)) for x in k]
        edges = [(x, y) for x, y in edges if y is not None]
        result.append((len(edges), all(y.e(0) == x for x, y in edges)))
    return result

def signed_spin():
    q = QQ(3)/2
    g = crystals.Tableaux("D3", shape=[q, q, -q])
    return g.cardinality(), g.module_generators[0].weight()

def spin_components():
    k = K(["B", 4, 1], 4, 4)
    return [x.weight() for x in k.classical_decomposition().module_generators]

def root_coordinates():
    p = RootSystem("B2").root_lattice()
    u, v = p.simple_root(1), p.simple_root(2)
    return u + 2*v, u.simple_reflection(2), v.parent() == p

def c_row():
    k = K(c, 1, 3)
    edges = [(x, x.f(0)) for x in k]
    edges = [(x, y) for x, y in edges if y is not None]
    top = k.module_generator()
    return top.e(0), top.epsilon(0), top.phi(0), len(edges), all(y.e(0) == x for x, y in edges)

row("1b", more_promotion)
row("2b", lambda: crystals.HighestWeight(L("G2").rho()).cardinality())
row("3b", signed_spin)
row("5b", spin_components)
row("7b", lambda: R("B2")(1,0) * R("C2")(1,0))
row("8b", lambda: (R("A2")([1,1]), R("A2")(1,1), R("A1")([1,1,0])))
row("11b", lambda: (L(bc, True).basis()["delta"], L(bc, True).simple_root(0)))
row("12b", lambda: L(["A",1,1], True).fundamental_weight(0).simple_reflection(0))
row("12c", affine_weyl_action)
row("13b", another_coefficient_ring)
row("14d", lambda: L("A1").fundamental_weight(1) + RootSystem("A1").weight_space(QQ).fundamental_weight(1))
row("15b", lambda: WeylGroup("A1", prefix="s").simple_reflection(1) * WeylGroup("A1", prefix="t").simple_reflection(1))
row("23b", lambda: (lambda x: x.crystal_morphism({x(1):x(2)}, check=False)(x(1)))(crystals.Letters("A1")))
row("24b", lambda: crystals.HighestWeight(L("A1").fundamental_weight(1), model="NakajimaMonomials").module_generators[0])
row("25b", lambda: crystals.HighestWeight(L("E6").zero()).module_generators[0].weight() == 0)
row("27b", root_coordinates)
row("30b", c_row)
row("30c", lambda: K(["C",1,1],1,2).module_generator().e(0))
row("31b", lambda: crystals.Tableaux("D3", shape=[1,0,-1]).cardinality())
