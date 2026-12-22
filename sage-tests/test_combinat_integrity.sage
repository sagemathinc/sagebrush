# Combinatorics and permutation groups against Sage: Catalan numbers, the
# order and membership of Subsets, partitions and compositions, words,
# equality with plain lists and tuples, permutation calls and cycles,
# enumeration near a thousand parts, tableaux, binomials, and permutation
# groups across degrees.

def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__, e)

# Catalan numbers
print([catalan_number(n) for n in [-3, -2, -1, 0, 1, 5, 2.0, 4/2, True]], parent(catalan_number(-1)), parent(catalan_number(3)))
show(lambda: catalan_number(1/2))
show(lambda: catalan_number(0.5))

# Subsets: the given order, and only sets as members
print(Subsets([2, 1], 1).list(), Subsets([2, 1]).list(), Subsets([3, 1, 2, 1]).list())
print(Subsets([3, 1, 2]), Subsets([2, 1], 1), Subsets(3, 2).list())
print([x in Subsets([1, 2]) for x in [[], [1], Set([1]), Set([]), {1}, (1,), frozenset([1]), Set([3])]])
print([x in Subsets([]) for x in [[], Set([]), (), set()]], Set([]) in Subsets([1], 1))

# partitions and compositions: membership
print([x in Partitions(0) for x in [[], (), iter([]), Partition([]), [0]]])
print([x in Partitions(3) for x in [[2, 1], (2, 1), [2, 1, 0], [1, 2], iter([2, 1]), Partition([2, 1]), [3, 0, 0]]])
print([x in Compositions(0) for x in [[], [0], [0, 0], ()]])
print([x in Compositions(3) for x in [[1, 2], [1, 0, 2], [0, 3], (1, 2), [3], iter([1, 2]), [4]]])
print(Compositions(4).list(), Compositions(0).list())

# words: slices are words; a word equals only a word
w = Word('abc')
print(repr(w[0:1]), repr(w[1:]), repr(w[::2]), repr(w[5:9]), repr(Word([1, 2, 3])[1:]), w[0])
print(Word('') == [], Word('ab') == ['a', 'b'], Word('ab') == ('a', 'b'), Word('ab') == 'ab', Word([1, 2]) == [1, 2], Word([1, 2]) == Word([1, 2]))
print(Word('a', alphabet='a'), [Word(x).is_lyndon() for x in ['', 'a', 'ab', 'ba', 'aab', 'abab', 'aba']])
show(lambda: Word('ab', alphabet='a'))
print(repr(Word('a' * 40)), repr(Word('a' * 41)), len(repr(Word('a' * 44))))

# partitions and permutations equal lists, never tuples
print(Partition([2, 1]) == [2, 1], Partition([2, 1]) == (2, 1), Partition([]) == [], Partition([]) == ())
print(Permutation([2, 1]) == [2, 1], Permutation([2, 1]) == (2, 1), Permutation([]) == [], Permutation([]) == ())

# permutation calls and cycles
p = Permutation([2, 1, 3])
print(p(1), p(3))
for i in [0, -1, 4, 2.0, 2/1, 1.5]:
    show(lambda: p(i))
for c in [[(1, 1)], [(1, 2), (2, 3)], '(1,1)', '(1,2)(2,3)', [(1, 2, 1)], [(0, 1)]]:
    show(lambda: Permutation(c))
print(Permutation([(1, 2)]), Permutation('(1,3)(2,4)'))

# enumeration near a thousand parts
print(Partitions(997, max_part=1).cardinality(), next(iter(Combinations(997, 0))), len(next(iter(Permutations(997)))), len(next(iter(Compositions(1000)))))
print(Partitions(7, max_part=3).list(), Combinations([1, 1, 2, 3], 2).list(), Permutations([1, 1, 2]).list())

# counts
print([number_of_partitions(n) for n in [0, 5, 2.0]])
show(lambda: number_of_partitions(-1))
print(binomial(0.5, 0), binomial(0.5, 1), binomial(5/2, 2), binomial(10, 3), parent(binomial(0.5, 0)), parent(binomial(2.0, 1)))
show(lambda: binomial(GF(3)(1), 0))

# tableaux
for r in [[[]], [[1], []], [[1], [2, 3]]]:
    show(lambda: Tableau(r))
print(Tableau([[1, 2], [3]]), Tableau([]))
for r in [[[2, 1]], [[1, 2], [3]], [[1, 1], [2]], [[1], [1]]]:
    show(lambda: Tableau(r).schuetzenberger_involution())

# permutation groups
S2, S3 = SymmetricGroup(2), SymmetricGroup(3)
print([SymmetricGroup(1).is_transitive(d) for d in [[1, 1], [], [1]]], [S3.is_transitive(d) for d in [[1, 2, 3, 3], [1, 2], [3, 2, 1]]])
print(PermutationGroup([]).degree(), PermutationGroup([]).order(), PermutationGroup([]))
print(SymmetricGroup(1) == AlternatingGroup(2), SymmetricGroup(1) == S2, PermutationGroup([]) == SymmetricGroup(1), S2 == PermutationGroup(['(1,2)']), S2 == S3.subgroup(['(1,2)']))
print(PermutationGroupElement('()') == '()', S2('(1,2)') == '(1,2)', S2('(1,2)') == S3('(1,2)'), S2('(1,2)') == [2, 1])
print(SymmetricGroup(1).is_subgroup(S2), SymmetricGroup(1).is_normal(S2), S3.subgroup(['(1,2)']).is_normal(S3))
show(lambda: S2.is_normal(SymmetricGroup(1)))
print(S2.is_primitive([1]), S3.is_primitive([1, 2]), S3.is_primitive(), S2.is_primitive([1, 2]))
show(lambda: PermutationGroup(['(1,2)'], domain=[1]))
show(lambda: DihedralGroup(0))
show(lambda: CyclicPermutationGroup(0))
print(DihedralGroup(1).order(), DihedralGroup(2).order(), CyclicPermutationGroup(1).order())

# named groups and blocks
K = KleinFourGroup()
print(K, list(K.gens()), PermutationGroupElement('(1,2)') in K, PermutationGroupElement('(1,2)(3,4)') in K, sorted(K.list()), K.order())
print(PermutationGroup([], domain=[1, 2, 3]).blocks_all(), PermutationGroup(['(1,2)'], domain=[1, 2, 3]).blocks_all(), PermutationGroup(['(1,2)(3,4)']).blocks_all(), SymmetricGroup(3).blocks_all(), SymmetricGroup(1).blocks_all())
print(PermutationGroup([(1, 2)], domain=[1, 2]) == PermutationGroup([(1, 2)], domain=[1, 2, 3]), SymmetricGroup(2).is_subgroup(SymmetricGroup(3)), SymmetricGroup(2).is_transitive([1, 1, 2]))
show(lambda: SymmetricGroup(2).is_normal(AlternatingGroup(2)))
show(lambda: PermutationGroup([(1, 3)], domain=[1, 2]))

# binomials of reals with a non-integral k; words in their alphabet's
# order; tableaux with entries below 1; parts that are no integers; the
# trivial group's generators; domains with non-integral points; named
# groups' orders
print([binomial(*v) for v in [(0.5, 1.5), (2.5, 1.5), (0.5, -1.5), (0.5, 2)]])
show(lambda: binomial(3.0, 0.5))
show(lambda: binomial(RR('+infinity'), 0))
print(Word('ba', alphabet='ba').is_lyndon(), Word('ab', alphabet='ba').is_lyndon(), Word('bba', alphabet='ba')[1:].is_lyndon(), Word('aab').is_lyndon())
print(repr(Word(['ab'] * 41)), repr(Word([10] * 41)), repr(Word([1, 2] * 21)))
for r in [[[0]], [[-1, 2]]]:
    show(lambda: Tableau(r).schuetzenberger_involution())
print([Infinity] in Compositions(3), [1, Infinity] in Compositions(3))
G0 = PermutationGroup([])
print(len(G0.gens()), G0.ngens())
G = SymmetricGroup(2)
print([G.is_transitive(d) for d in [[1.5, 2.5], [1.0, 2.0], [1, 2.0], [3]]], [G.is_primitive(d) for d in [[1.5, 2.5], [1.0, 2.0]]])
print(CyclicPermutationGroup(3.0), CyclicPermutationGroup(4/2), CyclicPermutationGroup('3'))
for n in [2.5, 3/2]:
    show(lambda: CyclicPermutationGroup(n))
    show(lambda: DihedralGroup(n))

# binomial with a real n: the complement n - k in n's field and the shorter
# product; k = 0 is one, a NaN n too; text k refused; supplied domains of
# text, residues, floats and rationals; an integer alphabet; the repr's
# comma by the letters shown
print(binomial(RealField(8)(2048), QQ(1)/2), binomial(RR(2)^54, QQ(1)/2), binomial(RR(2)^54, QQ(3)/2), binomial(RR(10.5), QQ(1)/2))
print(binomial(RR('NaN'), 0), binomial(RR('NaN'), 1), binomial(RR(3.5), 2.0), binomial(3, '2'))
for f in [lambda: binomial(RR(100), QQ(1)/2), lambda: binomial(RR(3.5), '2'), lambda: binomial(RR('inf'), 1)]:
    show(f)
G = SymmetricGroup(2)
for d in [['1', '2'], [GF(5)(1), GF(5)(2)], [Mod(1, 7), Mod(2, 7)], [1.0, 2.0], [QQ(1), QQ(2)], [1/2, 2]]:
    print(G.is_transitive(d), G.is_primitive(d))
print(Word([2, 3], alphabet=3).is_lyndon(), Word([1, 3], alphabet=3).is_lyndon(), Word([3, 1, 2], alphabet=3)[1:].is_lyndon())
show(lambda: Word([0, 1], alphabet=3))
for w in [['a'] * 40 + ['bb'], ['bb'] + ['a'] * 40, ['a'] * 39 + ['bb'] + ['a'], ['a'] * 41]:
    print(repr(Word(w))[-12:])
# binomial with an exact n: a non-integral k through n - k, else Sage's
# TypeError; integer text an Integer; a real n integral: a zero factor, the
# shorter product, the reflection; p-adic domain points; a large alphabet
for a in [(3, 3/2), (3, 1.5), (3, RR(1.5)), (QQ(3), 1/2), (int(3), 2.5), (3, 'a'), (3, '2.0')]:
    show(lambda: binomial(*a))
for a in [(3, '2'), (3, '0x2'), (3, '_2'), (-3, 2), (-3, '2'), (3, True), (3, 2.0), (3, RR(2)), (3/2, 1/2), (5/2, 1/2), (1/2, 3/2), (3, Mod(2, 5))]:
    r = binomial(*a)
    print(r, parent(r))
for a in [(RDF(16777217), 16777217), (float(16777217), 16777217), (RR(2), 16777217), (RR(2), 2**24), (RDF(2), 2**24 + 1), (float(2), 2**24 + 1), (RDF(16777217), 16777216), (RR(16777217), 16777217), (RR(-2), 2**25), (RDF(-3), 2**25 + 1), (float(2**53), 2**53 - 1), (RR(2)**60, 2**60 - 2), (RR(2), 3), (RDF(2), -1)]:
    r = binomial(*a)
    print(r, 'float' if type(r) is float else parent(r))
G = SymmetricGroup(2)
for d in [[Qp(5)(6/5), Qp(5)(11/5)], [Zp(5)(1), Zp(5)(2)], [Qp(5)(1), Qp(5)(2)], [Zp(5, 3)(1), Zp(5)(2, absprec=1)]]:
    print(G.is_transitive(d), G.is_primitive(d))
print(Word([1, 10**18], alphabet=10**18).is_lyndon(), Word([10**18, 1], alphabet=10**18).is_lyndon(), Word([2, 3], alphabet=10**18)[1:])
for w in [[0], [10**18 + 1], ['2'], [1.5]]:
    show(lambda: Word(w, alphabet=10**18))
print(Word([1.0, 2], alphabet=10**18).is_lyndon())
# the reflection for a negative integral real n with a large k, exactly;
# Sage's bound past it
for a in [(RR(-2**12 - 1), 2**25), (RR(-65537), 2**24), (RR(-3), 2**64 - 1), (RR(2), 10**30), (RR(3), -2**64)]:
    r = binomial(*a)
    print(r, parent(r))
for a in [(RR(-3), 10**30), (RR(2**70), 2**64), (RDF(-3), 10**30)]:
    show(lambda: binomial(*a))
# a reflection under the work bound; k past an unsigned long first; real k
# of any precision read exactly; a rational n's parent; text k only with an
# integer n; a float's or RDF's binomial from the exact integer; residue
# letters
for a in [(RR(-350001), 350001), (RDF(400), 235), (float(-40), 2**35), (QQ(3)/2, 0)]:
    r = binomial(*a)
    print(r, 'float' if type(r) is float else parent(r))
for a in [(RR(2**66), 3*2**64 - 1), (3, RealField(80)(1.5)), (3, RealField(8)(1.5)), (QQ(3)/2, '0x2')]:
    show(lambda: binomial(*a))
print(Word([GF(5)(1), 2], alphabet=3).is_lyndon())
# a real k with an exact n: the complement in k's field, then the shorter
# of d and n - d; the shorter product before the unsigned bound
for a in [(QQ(7)/2, RR(0.5)), (QQ(7)/2, RR(1.5)), (QQ(1)/3, RealField(80)(1)/3), (QQ(1)/3, RR(1)/3), (QQ(5)/2, RR(2.5)), (QQ(1)/3, RealField(80)(4)/3), (RR(2)**64, 2**64), (RDF(2)**64, 2**64), (float(2**64), 2**64)]:
    r = binomial(*a)
    print(r, 'float' if type(r) is float else parent(r))
for a in [(QQ(2)/3, RR(1)/3), (RR(2**66), 3*2**64 - 1)]:
    show(lambda: binomial(*a))
# n - d exact: the shorter product from the exact n; RDF's infinities, int()'s errors
for a in [(2**53 + 1, RR(0.5)), (257, RealField(8)(0.5)), (QQ(39)/5, RealField(4)(-QQ(1)/5)), (999999, RealField(16)(-1.5)), (2**55 - 1, RR(-1.5))]:
    r = binomial(*a)
    print(r, parent(r))
for a in [(QQ(1)/3, RDF('+infinity')), (QQ(1)/3, RDF('NaN')), (QQ(1)/3, float('inf'))]:
    show(lambda: binomial(*a))
# merged with the same audit's other fix: a real k of another precision, an
# integral k past 2^24 through the shorter product, k = 0 in n's own ring,
# bytes for k, and a letter with no int() in a small integer alphabet
for a in [(RR(5), RealField(80)(2)), (RR(7)/2, RealField(80)(1)/2), (2**25, RR(2**25)), (2**25, RDF(2**25 - 1)), (CC(2), 0), (SR(5), 0), (Integer(5), b'0x2')]:
    r = binomial(*a)
    print(r, parent(r))
print(Word([GF(4, 'a')(1)], alphabet=3))
# an integral real n from the exact integer, rounded once; a letter with no
# int() in a large integer alphabet; a bytearray k; an infinite real k
print(int(binomial(RealField(4)(11), RealField(80)(7))), Word([GF(4, 'a')(1), Integer(2)], alphabet=65537).is_lyndon())
for f in [lambda: binomial(Integer(5), bytearray(b'0x2')), lambda: binomial(RR(5), RealField(80)('+infinity')), lambda: binomial(RDF(5), RealField(80)('+infinity'))]:
    try:
        f()
    except Exception as e:
        print(type(e).__name__)
# p-adic letters in an integer alphabet; a nonfinite double k with a
# high-precision n
print(Word([Qp(5)(1), Integer(2)], alphabet=1000).is_lyndon(), Word([Zp(5)(1), Integer(2)], alphabet=1000).is_lyndon())
for f in [lambda: binomial(RealField(80)(5), RDF('inf')), lambda: binomial(RealField(80)(5), RDF('NaN'))]:
    try:
        f()
    except Exception as e:
        print(type(e).__name__)
