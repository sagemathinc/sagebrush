# Sage 10.10 oracle rows for combinatorics and permutation groups.
import sys
sys.tracebacklimit = 0


def show(item, probe):
    try:
        print(item, repr(probe()))
    except Exception as e:
        print(item, type(e).__name__, str(e))


show("01", lambda: [catalan_number(n) for n in (-3, -2, -1, 0, 3)])
show("02", lambda: (Subsets([2, 1], 1).list(), Subsets(iter([3, 1, 3, 2]), 2).list()))
show("03", lambda: [x in Subsets([]) for x in ([], (), set(), Set([]))])
show("04", lambda: [x in Partitions(0) for x in (iter([]), [], (), Partition([]), [0, 0])])
show("05", lambda: ([x in Compositions(0) for x in ([0], [0, 0], [], (), [1, -1])],
                    [x in Compositions(2) for x in ([2, 0], [1, 1], (2,), [-1, 3])]))
show("06", lambda: [Word("abc")[i] for i in (slice(0, 1), slice(None, None, -1), slice(1, 1), 0)])
show("07", lambda: (Word("") == [], Partition([]) == (), Permutation([]) == (),
                    PermutationGroupElement("()") == "()", Partition([2]) == [2],
                    Permutation([2, 1]) == [2, 1],
                    PermutationGroupElement("(1,2)") == SymmetricGroup(3)("(1,2)")))


def product_parents():
    transposition = SymmetricGroup(2)("(1,2)")
    identity = SymmetricGroup(3).identity()
    disjoint = PermutationGroup(["(3,4)"]).gen()
    return [(str(g * h), (g * h).parent().order()) for g, h in
            ((transposition, identity), (identity, transposition), (transposition, disjoint))]


show("08", product_parents)
show("08", lambda: (SymmetricGroup(0).identity() * SymmetricGroup(1).identity()).parent().degree())
show("09", lambda: SymmetricGroup(1).is_transitive([1, 1]))
show("09", lambda: [SymmetricGroup(2).is_transitive(d) for d in
                    ([], [1, 1, 2], [1, 1], [1, 2, 3])])
show("10", lambda: [G.degree() for G in
                    (PermutationGroup([]), PermutationGroup(["()"]),
                     PermutationGroup([], domain=[]), PermutationGroup(["(3)"]))])
show("11", lambda: (SymmetricGroup(1) == AlternatingGroup(2),
                    hash(SymmetricGroup(1)) == hash(AlternatingGroup(2)),
                    SymmetricGroup(3) == CyclicPermutationGroup(6)))
