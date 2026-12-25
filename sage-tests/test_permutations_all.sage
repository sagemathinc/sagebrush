# Permutations(), the permutations of every size: enumeration, conversion and
# parent() asked together. Recorded with Sage 10.9.
import itertools
import pickle
P = Permutations()


def row(f):
    try:
        print(repr(f()))
    except Exception as e:
        print(type(e).__name__)


def about(p):
    Q = p.parent()
    return (p, Q, Q is P, Q == P, hash(Q) == hash(P), Q.cardinality(), p in Q)


row(lambda: about(P[3]))
row(lambda: about(P[0]))
row(lambda: about(P.unrank(5)))
row(lambda: about(P.first()))
row(lambda: about(P.an_element()))
row(lambda: [p.parent() is P for p in itertools.islice(P, 12)])
row(lambda: [(p, p.parent() is P) for p in P[1:5]])
row(lambda: {p.parent() for p in P[0:12]})
row(lambda: about(Permutation([2, 1])))
row(lambda: Permutation([2, 1]).parent()[3])
row(lambda: Permutation([2, 1]).parent().unrank(5))
row(lambda: P.rank(P[5]))
row(lambda: about(P[5].inverse()))
row(lambda: about(Permutation(P[3])))
# conversion into P forgets the parent of the element, which keeps its own
q = Permutations(3)([2, 1, 3])
row(lambda: about(P(q)))
row(lambda: q.parent())
row(lambda: about(P(P[3])))
row(lambda: about(P([2, 1, 3])))
row(lambda: Permutations(2)(P[3]).parent())
row(lambda: P[3].parent())
# a tuple holds the images here, and is a cycle for Permutation
row(lambda: about(P((1, 2, 3))))
row(lambda: about(P((2, 1))))
row(lambda: about(P(())))
row(lambda: Permutation((1, 2, 3)))
row(lambda: P([(1, 3), (2, 4)]))
row(lambda: P([(1, 2)]))
row(lambda: P("(1,2)"))
row(lambda: P([1, 1]))
row(lambda: P([0, 1]))
row(lambda: P([1, 3]))
row(lambda: P(5))
# the permutations of one size keep their finite parent, equal elements or not
row(lambda: (Permutations(2)[1], Permutations(2)[1].parent(), Permutations(2)[1].parent().cardinality()))
row(lambda: (P[3] == Permutations(2)[1], P[3].parent() == Permutations(2)[1].parent()))
row(lambda: (P[3] in Permutations(2), Permutations(2)[1] in P, P[3] in Permutations(3)))
row(lambda: [p.parent() for p in DisjointUnionEnumeratedSets([Permutations(1), Permutations(2)])])
row(lambda: [x[0].parent() is P for x in itertools.islice(cartesian_product([P, GF(2)]), 6)])
row(lambda: P.list())
row(lambda: P.random_element())
row(lambda: about(pickle.loads(pickle.dumps(P[3]))))
# the partitions of every size, for comparison
A = Partitions()
row(lambda: [(p, p.parent() == A) for p in A[0:5]])
row(lambda: (A(Partitions(3)[1]).parent() == A, Partitions(3)[1].parent() == A))
row(lambda: A[4].parent().cardinality())
