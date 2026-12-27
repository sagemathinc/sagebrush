# Finite enumeration and lazy parents, pinned with Sage 10.10.
import sys
sys.tracebacklimit = int(0)


def check(probe):
    try:
        print(probe())
    except Exception as e:
        print(type(e).__name__)


def ranks(s):
    return len(s), s.cardinality(), s.list(), [s[j] for j in range(len(s))], s[-1], s[::-2]


def powers(s):
    if not s:
        return Set([s])
    tail = powers(Set(s[1:]))
    return Set(t + Set([s[0]]) for t in tail) + tail


check(lambda: ranks(Set([4, 16, 2, 1, 4])))
check(lambda: Set([11, 3, 27, 19]))
check(lambda: Set([1, 9, 2, 17, 0]))
check(lambda: Set([1, 3, 2/3, 1]))
check(lambda: Set([-1/3, 3/2, 1/2, -2, 8, 42]))
check(lambda: latex(Set([3, 1/2, 1])))
check(lambda: Set([(3,), (4,), (3, 4), ()]))
check(lambda: Set(Subsets([3, 4])))
check(lambda: Set([16, 1, 2]).subsets(2).list())
check(lambda: powers(Set([1, 2, 4])))
check(lambda: Set(list(GF(9, 'b'))))
check(lambda: Set(range(10, 1, -2)))
check(lambda: ranks(Set(range(6))))
check(lambda: Set([8, 3, 1]) + Set([8, 2]))
check(lambda: Set([8, 3, 1]) - Set([1, 2]))
check(lambda: Set([8, 3, 1]) & Set([1, 2]))
check(lambda: Set([0, 16, 4, 8]) ^^ Set([4, 1, 17]))
check(lambda: Set([0, 8, 16, 24]) ^^ Set([5, 8, 24, 0, 32, 64]))
check(lambda: Set([8, 0, 24, 4, 5, 9, 16, 11, 27, 19, 3]) - Set([16]))
check(lambda: Set([2, 3])[2])
check(lambda: Set([])[0])
check(lambda: Set([2, 3])[-3])
check(lambda: Set([2, 3])[1/2])
check(lambda: Set([2, 3])[::0])
check(lambda: Set([2]) + [3])
check(lambda: Set(ZZ))
check(lambda: (Set(ZZ).cardinality(), Set(ZZ).is_finite(), 1/2 in Set(ZZ), Set(ZZ)[2:8:2]))
check(lambda: len(Set(ZZ)))
check(lambda: Set(ZZ)[-1])
check(lambda: Set(QQ))
check(lambda: len(Set(QQ)))
check(lambda: Set(Primes())[:4])
try:
    show(set([1, 3, 2/3, 1]))
except Exception as e:
    print(type(e).__name__)
# Directly frozen subsets and copied sets can differ after a resize.
check(lambda: Subsets({1, 9, 2, 17, 0}, 1).list())
check(lambda: Subsets(Set([1, 9, 2, 17, 0]), 1).list())
check(lambda: Subsets([1, 9, 2, 17, 0], 5).list())
check(lambda: Subsets([1, 9, 2, 17, 0], 5).unrank(0))
check(lambda: FiniteEnumeratedSet(Set([1, 9, 2, 17, 0])).list())
check(lambda: cartesian_product([Set([1, 9, 2, 17, 0]), [7]]).list())
check(lambda: cartesian_product([{1, 9, 2, 17, 0}, [7]]).list())
check(lambda: Subsets([1, 9, 2, 17, 0], 5)([1, 9, 2, 17, 0]))
check(lambda: (Set(IntegerRange(oo)), Set(IntegerRange(2, oo, 3))[1:5]))
check(lambda: Set(NonNegativeIntegers())[1:6])
check(lambda: Set(cartesian_product([ZZ, [0]])))

# Membership uses both the hash and equality. Rank uses equality alone.
check(lambda: Set([1/2, 0.5]).cardinality())
check(lambda: (1/2 in Set([0.5]), 0.5 in Set([1/2]), Set([1/2]).rank(0.5)))
check(lambda: (Set([1/2]) == Set([0.5]), Set([1/2]).issubset(Set([0.5]))))
check(lambda: ((Set([1/2]) + Set([0.5])).list(), Set([1/2, 0.5]) - Set([0.5])))
check(lambda: (Set([Mod(0, 4), Mod(0, 6)]).cardinality(), Mod(1, 6) in Set([Mod(1, 4)])))
check(lambda: (Mod(0, 5) in Set([Mod(0, 4)]), Mod(2, 4) in Set([Mod(0, 2)])))
check(lambda: (Set([float(0), GF(2)(0)]).cardinality(), float(0) in Set([GF(2)(0)])))
check(lambda: (0.0 in Set([GF(2)(0)]), float(1) in Set([GF(2)(1)])))
check(lambda: Set([float('nan'), float('nan')]).cardinality())
check(lambda x=float('nan'): (len(Set([x, x])), x in Set([x]), float('nan') in Set([x])))

# Parent membership and the keys used in set operations can differ.
check(lambda: (2 in Set(GF(2)), 2 in Set(list(GF(2))), Set([2]) - Set(GF(2))))
check(lambda: (-1 in Set(GF(3)), 1/2 in Set(GF(3)), 4 in Set(Zmod(4))))
check(lambda: Set(Compositions(1)).cardinality())
check(lambda: ([1] in Set(Partitions(1)), [2, 1] in Set(Partitions(3)), [1, 2] in Set(Partitions(3))))
check(lambda: ([1, 2] in Set(Compositions(3)), [3] in Set(Compositions(2))))
check(lambda: Set(Partitions(3)).an_element())

# Unequal enumerated sets compare less in both directions, even for inclusion.
A, B, E = Set([1]), Set([2]), Set([1, 8])
check(lambda: (A < B, B < A, A <= B, A > B, A >= B, A.issubset(B)))
check(lambda: (A < E, E < A, E >= A, E.issuperset(A), E < Set([8, 1]), E >= Set([8, 1])))
check(lambda: A.union([2]))
check(lambda: A <= [1])
check(lambda: A >= [1])
check(lambda: (A >= {1}, A <= {1}, A < {1}, A > {1}, A >= frozenset([1])))
check(lambda: A <= {1, 2})
check(lambda: A >= {2})
check(lambda: Set([0, 1]) - iter([1]))
check(lambda: Set([0, 1]) - iter([1, 0]))
check(lambda: Set([1/2]) - [0.5])


def remainder(it):
    return Set([1, 2]) - it, list(it)


check(lambda: remainder(iter([1, 2, 3])))
check(lambda: (E, E.list(), E.an_element(), E[0], E[-1], E[:], A + B))
check(lambda: A[1])
check(lambda: A[-2])
check(lambda: (A.rank(1), A.unrank(0), A.first(), A.last()))
check(lambda: (E.rank(1), E.rank(2), E.unrank(1), E.first(), E.last()))
check(lambda: E.unrank(-1))
check(lambda: E.unrank(1/2))
check(lambda: Set().an_element())
check(lambda: Set().first())
check(lambda: Set().last())
check(lambda: (Set(None), Set(category=None)))
check(lambda: Set([[]]))
check(lambda: (Set([[1], [1]]).cardinality(), [] in Set([[]]), Set([[]]).an_element()))
check(lambda: Set(vector([1])))
check(lambda: Set(False))
check(lambda: Set(Compositions(100)).cardinality())
check(lambda: (Mod(0, 5) in Set(range(5, 7)), Set([1/2]) - {0.5}))
check(lambda: float(0) in Set(GF(4, 'a')))

# Multiple residues match the same entry of the original right operand.
def toggles():
    a = Set([Mod(1, p**2) for p in [2, 3, 5, 7, 11, 13]])
    b = Set([Mod(1, 30030)] + list(range(2, 11)))
    c = a.symmetric_difference(b)
    return len(c), len(c.list()), len(b.symmetric_difference(a)), len(b - a)


check(toggles)
check(lambda a=Set([Mod(1, 2), Mod(1, 3)]), b=Set([1]):
      (len(a.symmetric_difference(b)), len(b.symmetric_difference(a))))
check(lambda: len(Set(range(1, 16)) - Set([Mod(1, 2), Mod(1, 3)])))

# Deduplicate the ground set by hash and equality, keeping input order.
def ground(s):
    return len(s), Subsets(s).cardinality(), s.subsets(1).cardinality(), Subsets(s).list()


check(lambda: ground(Set([1/2, 0.5])))
check(lambda: Subsets([1/2, 0.5]).list())
check(lambda s=Subsets([Mod(1, 4), Mod(1, 6)]): (s.cardinality(), [len(t) for t in s]))
check(lambda s=Subsets([Mod(1, 4)]): (Set([Mod(1, 6)]) in s, s.rank([Mod(1, 6)])))
check(lambda: [Subsets([1/2, 0.5]).rank([v]) for v in [1/2, 0.5]])
check(lambda: Subsets([1/2, 0.5]).rank([1/2, 0.5]))


def searches(a, b):
    s = Set([a])
    return b in s, s.rank(b), len(s - [b]), len(s - iter([b])), len(s - Set([b]))


check(lambda: searches(Mod(1, 4), Mod(1, 6)))
check(lambda: searches(2/3, RR(2/3)))
check(lambda: searches(RR(2/3), 2/3))
check(lambda: searches(Mod(0, 2), Mod(2, 4)))
check(lambda x=float('nan'): searches(x, x))
check(lambda: (complex(0) in Set(GF(2)), complex(0) in Set([GF(2)(0)]), complex(0) in Set(Zmod(4))))
check(lambda: (float(0) in Set(GF(2)), float(0) in Set(Zmod(4))))

# Hashes of compound keys and conversions to native sets.
check(lambda: len(Set([(1/2,), (0.5,)])))
check(lambda: len(Set([(Mod(1, 4),), (Mod(1, 6),)])))
check(lambda: len(Set([frozenset([1/2]), frozenset([0.5])])))
check(lambda s=Set([1/2, 0.5]): (len(s.set()), s == s.set(), len(s.frozenset()), s == s.frozenset()))
check(lambda: (hash(1/2), hash(-1/3), hash((1/2,))))


def message(probe):
    try:
        print(probe())
    except Exception as e:
        print(type(e).__name__, str(e))


# Python 3.14 adds set element context to issuperset's TypeError.
# Compare the complete message with the native operation on each Python.
def comparison_error(probe):
    try:
        return probe()
    except TypeError as e:
        return type(e).__name__, str(e)


message(lambda: Set(matrix([[1, 2]])))
check(lambda: comparison_error(lambda: Set([1]).issuperset(Set([[]]))) == comparison_error(lambda: {1}.issuperset([[]])))
message(lambda: Set([1]).issubset(Set([[]])))
message(lambda: Set(int(2)))
check(lambda: Set([1]).issuperset(Set([2, []])))
check(lambda: Set([1]).issubset(Set([1, []])))
check(lambda: [Set([1, 2]).issubset(Set(iter(v))) for v in ([1, 2, []], [2, 1, 1], [1, 4, 1])])
check(lambda: Set([1]).issubset(Set([[], 1])))
check(lambda: Set([1]).issuperset(Set([[], 2])))
check(lambda: [Set().issubset(Set(iter(v))) for v in ([], [1])])
check(lambda: Set([1, 2]).issubset(Set([1, [], 2])))
check(lambda: Set([1, 2]).issuperset(Set([1, 2, []])))


# A comparison goes through an iterator only as far as it needs to.
def walks(a, b):
    out = []
    for method in ("issubset", "issuperset"):
        for wrap in (iter, list, Set):
            other = wrap(b)
            try:
                r = getattr(Set(a), method)(other)
            except TypeError:
                r = "TypeError"
            out.append((r, len(list(other))) if wrap is iter else r)
    return out


for b in ([], [1], [[]], [1, []], [[], 1], [[], 1, []], [[], 2, []], [2, 1, [], 3], [1, [], 2], [1, 1, 2, []], [2, 3, 1, 4], [1/2, 1],
          [1, vector([1])], [vector([1]), 1], [2, matrix([[1]])], [matrix([[1]])]):
    check(lambda: [walks(a, b) for a in ([], [1], [1, 2], [2, 1, 3], [1/2])])
check(lambda: (Set([1, 2]).issubset(iter(NonNegativeIntegers())), Set([1, 2]).issuperset(iter(NonNegativeIntegers()))))
check(lambda: Set([Mod(1, 4), Mod(1, 6)]).issubset(iter([1, 1])))
check(lambda: Set([Mod(1, 4), Mod(1, 6)]).issuperset(iter([1, 1, 2])))
check(lambda: (Set([1/2]).issubset(iter([0.5, 1/2])), Set([1/2]).issubset(iter([0.5])), Set([1/2]).issuperset(iter([1/2, 0.5]))))
check(lambda: Set(IntegerRange(3)).issubset(iter([2, 0, 5, 1, []])))
check(lambda: (Set([vector([1])]), Set([matrix([[1]]), 1]).cardinality(), 1 in Set([1, vector([1])])))
check(lambda: {1} in Set([frozenset([1])]))
check(lambda: [Set(IntegerRange(n)).an_element() for n in [1, 2, 3, 4]])
check(lambda: (Set(IntegerRange(2, 10, 2)).list(), Set(IntegerRange(2, 10, 2)).an_element()))

# Signed removals, compound hashes and copies of a directly frozen subset.
check(lambda: Set([ZZ(-i) for i in range(2, 7)]).symmetric_difference(Set([QQ(-i) for i in range(2, 7)])))
check(lambda: (lambda D: (D, len(D), D.list()))(Set([ZZ(-2)]).symmetric_difference(Set([QQ(-2)]))))
check(lambda: Set(range(-4, 5)) - Set([QQ(-2)]))
check(lambda: list(Set([(1,), (1/2,)])))
check(lambda: (lambda K: list(Set([(K.gen(),), (K(1),)])))(GF(9, 'b')))
check(lambda: list(Set([Set([1]), Set([1/4])])))
check(lambda: Set([1]) - None)
check(lambda: Set([1]).issuperset(None))
check(lambda: Set([1]).issubset(None))
check(lambda: list(Subsets([1, 9, 2, 17, 0], 5).unrank(0) + Set([])))
check(lambda: (lambda s: (list(Set([]) + s), list(s + Set([3])), list(s)))(Subsets([1, 9, 2, 17, 0], 5).unrank(0)))
check(lambda: Subsets({1, 3, 2/3}, 1).list())

# Infinite parents must not iterate via polynomial-ring subscripts.
check(lambda: 1 in Set(CC))
check(lambda: next(iter(Set(RR))))
check(lambda: next(iter(Set(ComplexField(80)))))
check(lambda: (I in Set(CC), SR.var('t') in Set(CC), '1' in Set(CC), 1/3 in Set(ComplexField(80))))
check(lambda: len(Set(RR)))
check(lambda: Set(RR).list())
check(lambda: Set(SR))
check(lambda: (SR.var('t') in Set(SR), Set(SR).cardinality()))
check(lambda: 2 in (Set(ZZ) + Set([1/2])))
check(lambda: Set([1, 1/2]) - Set(ZZ))
check(lambda: (lambda s: (s, 1/2 in s, 1/3 in s, s.cardinality(), s[0]))(Set([1/2]) + Set(ZZ)))
check(lambda: Set(Permutations())[:3])
check(lambda: Set(Family(NonNegativeIntegers(), lambda i: i*i))[:3])
check(lambda: Set(Family(NonNegativeIntegers(), lambda i: i*i))[1:6:2])
check(lambda: Set(Permutations())[4:0:-1])
check(lambda: Set(Primes())[:3:0])
check(lambda: Set(Primes()).cardinality())
check(lambda: (Set(Primes()).is_finite(), Set(Primes())[4:0:-1]))
check(lambda: Set(Primes())[-1])
check(lambda: Set(range(9000000, 9900000))[:3])
check(lambda: Set(range(9899999, 8999999, -1))[-3:])
check(lambda: list(Set(range(14, 19))))
try:
    show([{3, 1, 2}])
    show(({3, 1, 2}, {1: frozenset([3, 1, 2])}))
except Exception as e:
    print(type(e).__name__)

# Exact symbolic keys share the hash of their rational value.
def rational_keys(r):
    t = SR(r)
    return len(Set([r, t])), Set([r]) - Set([t]), {r: 1}.get(t), {t: 1}.get(r), Subsets([r, t]).cardinality()


check(lambda: rational_keys(1/2))
check(lambda: rational_keys(-1/3))
check(lambda: len(Set([(2/3,), (SR(2/3),)])))
check(lambda: {1/2: 1}.get(log(2)/log(4)))


# Union uses the enumerated keys even before the parent has been listed.
def empty_union(parent):
    s = Set(parent)
    before = 4 in s.union(Set()), 4 in Set().union(Set(parent))
    s.list()
    return before, (4 in s.union(Set()), 4 in Set().union(s)), 4 in s


check(lambda: empty_union(GF(3)))
check(lambda: empty_union(Zmod(4)))
check(lambda s=Set(IntegerRange(0, 20, 4)): (s.rank(4), s.unrank(1), s.last()))
check(lambda: Set(Partitions(4)).rank(Partition([4])))
check(lambda s=Set(IntegerRange(0, 20, 4)): (s.list(), (s + Set()).list(), (Set() + s).list()))
check(lambda: Set(Permutations(3)).list())
check(lambda: Set(Subsets(4, 2)).list())


def representatives(K):
    return [(v in Set(IntegerRange(1, 6)), v in Set(Zmod(4)), v in Set(Zmod(6)), v in Set(range(1, 6)))
            for v in (K(1), K(0), K.gen())]


check(lambda: representatives(GF(4, 'a')))
check(lambda: representatives(GF(9, 'b')))
check(lambda: (Set([1]) + Set(QQ))[:3])
check(lambda: (Set([1]) + Set(RR))[:3])
check(lambda: (Set(QQ) + Set([1]))[0])
check(lambda: (Set(ZZ) + Set(RR) + Set([1]))[:1])
check(lambda: (Set([1]) + Set(ZZ))[:3])


def iterator_metadata(s):
    return s.cardinality(), s.is_finite(), s.is_empty(), list(s)


check(lambda: iterator_metadata(Set(iter([[1], [2]]))))
check(lambda: iterator_metadata(Set(iter([[1]]))))
check(lambda: Set([[1], [2]]).is_empty())


# Copying an occupied table can compact it, but must not reinsert
# colliding keys when its size is unchanged.
def union_order(s):
    return list(s), s.last(), s.rank(-1), s.unrank(6), s[6]


check(lambda: union_order(Set().union(Set(IntegerRange(-5, 6)))))
check(lambda: union_order(Set(IntegerRange(-5, 6)) + Set()))
check(lambda: (Set() + Set(Partitions(6)))[1])
check(lambda: Set(Partitions(6)).union(Set()).unrank(1))
check(lambda s=Set(IntegerRange(14, 19)): (s.list(), (Set() + s).list(), (s + Set()).list()))
check(lambda s=Set([1, 1/2, -1, -2, 2]): (list(Set() + s), list(s.union(Set()))))
