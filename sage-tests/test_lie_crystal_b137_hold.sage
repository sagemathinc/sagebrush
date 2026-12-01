# B137 hold witnesses and nearby inputs, with Sage 10.10 output.
import sys
sys.tracebacklimit = 0

def row(name, case):
    try:
        print(name, case())
    except Exception as e:
        print(name, type(e).__name__, str(e))

def exception_name(case):
    try:
        case()
    except Exception as e:
        return type(e).__name__

def coordinates():
    ring = WeylCharacterRing("A2", style="coroots")
    return ring((2, 1, 0)), ring([2, 1, 0]), ring((2, 1)), ring(2, 1, 0)

def mixed_weights():
    root = RootSystem("A1")
    p = root.weight_lattice()
    q = root.weight_space(GF(3))
    x, y = p.fundamental_weight(1), q.fundamental_weight(1)
    return x+y, y+x, (x+y).parent() == q, 2*x+y

def affine_weights():
    root = RootSystem(["A", 1, 1])
    p = root.weight_lattice()
    q = root.weight_lattice(extended=True)
    x, y = p.fundamental_weight(0), q.fundamental_weight(0)
    z = y + q.null_root()
    return x+y, z+x, (z+x).parent() == p, z-x

def real_weights():
    result = []
    for field in (RR, RealField(20)):
        w = RootSystem("A2").weight_space(field).fundamental_weight(1)
        u = (field(1)/3)*w
        c = u.coefficient(1)
        result.append((w*2 == w+w, c, c.parent() == field, u+u+u == w))
    return result

def real_weight_products():
    result = []
    for field in (RR, RealField(20)):
        w = 5*RootSystem("A2").weight_space(field).fundamental_weight(1)
        c = QQ(1)/3
        result.append(((w*c).coefficient(1).exact_rational(), (c*w).coefficient(1).exact_rational()))
    return result

def mixed_precision_products():
    w = RootSystem("A2").weight_space(RealField(20)).fundamental_weight(1)
    low, high = RealField(12)(1)/3, RealField(30)(1)/3
    return (exception_name(lambda: w*low), exception_name(lambda: low*w),
            (w*high).coefficient(1).exact_rational(),
            (high*w).coefficient(1).exact_rational())

def morphism(size, lower, check):
    letters = crystals.Letters("A1")
    t = crystals.Tableaux("A1", shape=[size]).module_generators[0]
    if lower:
        t = t.f(1)
    return letters.crystal_morphism({letters(1): t}, check=check)(letters(1))

def spin_weights(n, s):
    generators = crystals.KirillovReshetikhin(["B", n, 1], n, s).classical_decomposition().module_generators
    return [tuple(g.weight()[i] for i in range(n)) for g in generators]

def signed_shape(shape):
    c = crystals.Tableaux("D3", shape=shape)
    return c.cardinality(), c.module_generators[0].weight()

def root_coercion():
    root = RootSystem("A2")
    l, q = root.root_lattice(), root.root_space(QQ)
    x, y = l.simple_root(1), q.simple_root(2)
    z = root.root_space(GF(3)).simple_root(2)
    return x+y, (y+x).parent() == q, y-x, x+z, exception_name(lambda: y+z)

def exceptional(r):
    return crystals.KirillovReshetikhin(["E", 6, 1], r, 1).module_generators[0]

def big_power(k):
    ring = WeylCharacterRing("A1", style="coroots")
    m = 2**1024
    return (m*ring.one()).symmetric_power(k).degree() == binomial(m+k-1, k)

def kr_generator_counts():
    k = crystals.KirillovReshetikhin(["B", 6, 1], 6, 30)
    return len(k.classical_decomposition().module_generators)

def generator_access(crystal):
    return type(crystal.module_generators).__name__, exception_name(lambda: crystal.module_generators())

def tensor():
    letters = crystals.Letters("A1")
    return crystals.TensorProduct(letters, letters, generators=[[letters(1), letters(1)]])

row("1", coordinates)
row("2a", mixed_weights)
row("2b", affine_weights)
row("3", real_weights)
row("3a", real_weight_products)
row("3b", mixed_precision_products)
row("4a", lambda: morphism(3, True, True))
row("4b", lambda: (morphism(3, True, False), morphism(1, False, True)))
row("5a", lambda: spin_weights(4, 6)[5:7])
row("5b", lambda: spin_weights(5, 7)[5:7])
row("5c", lambda: spin_weights(8, 6)[20:24])
row("6a", lambda: signed_shape([1, 1, -1, 0]))
row("6b", lambda: signed_shape([QQ(1)/2, QQ(1)/2, -QQ(1)/2, 0, 0]))
row("7", root_coercion)
row("8", lambda: (exceptional(1), exceptional(6)))
row("9", lambda: (exception_name(lambda: crystals.Tableaux("A1", shape=[-1])),
                  exception_name(lambda: crystals.Tableaux("A2", shapes=[[2], [1, 2]]))))
row("10", lambda: (big_power(16), big_power(256)))
row("11", kr_generator_counts)
row("12a", lambda: generator_access(crystals.Tableaux("A1", shape=[1])))
row("12b", lambda: generator_access(tensor()))
row("13", lambda: (QQ(4)/3).denominator())
