# Sage 10.10 oracle rows for combinatorics and permutation groups.
import sys
sys.tracebacklimit = 0


def show(item, probe):
    try:
        print(item, repr(probe()))
    except Exception as e:
        print(item, ("%s %s" % (type(e).__name__, str(e))).rstrip())


show("12", lambda: Permutation([1])(0))
show("12", lambda: Permutation([2, 1])(float(2)))
show("12", lambda: Permutation([2, 1])(2))
show("13", lambda: Permutation([(1, 1)]))
show("13", lambda: Permutation("(1,2)(2,3)"))
show("13", lambda: Permutation([(3,)]))
show("14", lambda: (SymmetricGroup(1).is_subgroup(SymmetricGroup(2)),
                    SymmetricGroup(2).is_subgroup(SymmetricGroup(1))))
show("15", lambda: SymmetricGroup(2).is_normal(SymmetricGroup(1)))
show("15", lambda: (AlternatingGroup(3).is_normal(SymmetricGroup(3)),
                    PermutationGroup(["(1,2)"]).is_normal(SymmetricGroup(3))))
show("16", lambda: [SymmetricGroup(2).is_primitive(d) for d in ([], [1], [1, 2, 2], [3])])
show("16", lambda: PermutationGroup(["(1,2)"], domain=[1, 2, 3]).is_primitive([3]))
show("17", lambda: PermutationGroup(["(1,2)"], domain=[1]).order())
show("17", lambda: PermutationGroup(["(2)"], domain=[1]).order())
show("17", lambda: PermutationGroup([SymmetricGroup(2).identity()], domain=[1]).degree())
show("18", lambda: DihedralGroup(0).order())
show("18", lambda: DihedralGroup(-1).order())
show("18", lambda: [DihedralGroup(n).order() for n in (1, 2, 3)])
show("19", lambda: Set([GF(2)(1), GF(3)(1)]).list())
show("19", lambda: Set([GF(2)(1), GF(3)(0), GF(3)(1)]).list())
show("20", lambda: Partitions(997, max_part=1).cardinality())
show("20", lambda: Partitions(6, max_part=3, min_part=2, length=3).list())
show("21", lambda: next(iter(Combinations(997, 0))))
show("21", lambda: len(next(iter(Permutations(997)))))
show("21", lambda: len(next(iter(Compositions(1000)))))
show("21", lambda: next(iter(Combinations(list(range(1000)) + [0], 1))))
show("21", lambda: len(next(iter(Permutations([0] * 1000)))))
show("21", lambda: (Combinations([1, 2, 1], 2).list(), Permutations([1, 2, 1]).list(),
                    Compositions(4).list()))


def first_partition():
    partitions = Partitions(1, max_part=0)
    first = partitions.first()
    return first, first in partitions, partitions.list()


show("22", first_partition)
show("22", lambda: Partitions(1, length=2).first())
show("23", lambda: catalan_number(float(0.5)))
show("23", lambda: catalan_number(QQ(1) / 2))
show("23", lambda: catalan_number("2"))
show("24", lambda: number_of_partitions(-1))
show("24", lambda: number_of_partitions(0))
show("25", lambda: [(binomial(x, 0), str(parent(binomial(x, 0))))
                    for x in (float(0.5), QQ(1) / 2, RR("0.5"))])
show("25", lambda: [binomial(float(0.5), k) for k in (-1, 0, 1, 2)])
show("25", lambda: binomial(float(0.5), float(0.5)))
show("25", lambda: binomial(2, float(0.5)))
show("26", lambda: binomial(GF(3)(1), 0))
show("26", lambda: binomial(Zmod(6)(2), 0))
show("27", lambda: Word("a", alphabet="a"))
show("27", lambda: Word("z", alphabet="a"))
show("27", lambda: repr(Word("ba", alphabet="ba")[1:].parent()))
show("28", lambda: [Word(s).is_lyndon() for s in ("", "a", "ab", "ba", "aa", "aab", "abab", "aba")])
show("28", lambda: [Word(s, alphabet="ba").is_lyndon() for s in ("ab", "ba")])
show("29", lambda: (repr(Poset()), Poset().cardinality(), Poset().list()))
show("29", lambda: (sorted(Poset([[1, 2, 3], [(1, 3), (2, 3)]]).minimal_elements()),
                    Poset([[1, 2, 3], [(1, 3), (2, 3)]]).maximal_elements()))
show("29", lambda: Poset([[1, 2], [(1, 2), (2, 1)]]))
show("30", lambda: Tableau([[]]))
show("30", lambda: Tableau([[1], []]))
show("30", lambda: Tableau([[1], [2, 3]]))
show("30", lambda: Tableau([]))
show("31", lambda: Tableau([[2, 1]]).schuetzenberger_involution())
show("31", lambda: Tableau([[1], [1]]).schuetzenberger_involution())
show("31", lambda: Tableau([[1, 2], [3]]).schuetzenberger_involution(n=4))
show("32", lambda: SymmetricGroup(2).order())
