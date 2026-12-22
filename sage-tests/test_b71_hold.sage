# Sage 10.10 oracle rows for the combinatorics follow-up.
import sys
sys.tracebacklimit = 0


def show(item, probe, message=True):
    try:
        print(item, repr(probe()))
    except Exception as e:
        print(item, (type(e).__name__ + (" " + str(e) if message else "")).rstrip())


def subset_counts(container):
    try:
        from decimal import Decimal
    except ImportError:
        # Sage mode can run without the decimal module. Exercise the same
        # ordering failure with hashable elements in that runtime.
        class Unordered:
            def __add__(self, other):
                return self

            def __lt__(self, other):
                raise ArithmeticError("unordered")

            __gt__ = __lt__

        values = (Unordered(), int(1))
    else:
        values = (Decimal("NaN"), Decimal(int(1)))
    s = container(values)
    return Subsets(s).cardinality(), Subsets(s, 0).cardinality(), len(Subsets(s).list())


def division():
    g = AlternatingGroup(3).gen()
    return (g / g).parent().order(), (g / SymmetricGroup(3).gen(0)).parent().order()


def first_partition(n, **constraints):
    p = Partitions(n, **constraints)
    first = p.first()
    return first, first in p, p.list()


def word_parents():
    a = Word([1], alphabet=2).parent()
    b = Word([1], alphabet=[1, 2]).parent()
    c = Word([1], alphabet=(1, 2)).parent()
    d = Word([1], alphabet=2).parent()
    return (a == b, b == c, a == d, all(isinstance(hash(p), int) for p in (a, b)),
            hash(b) == hash(c), hash(a) == hash(d))


show("1", lambda: subset_counts(set))
show("1", lambda: subset_counts(frozenset))
show("2", division)
show("3", lambda: (SymmetricGroup(0).commutator().degree(),
                   [g.degree() for g in SymmetricGroup(0).derived_series()],
                   SymmetricGroup(3).commutator().degree()))
show("4", lambda: first_partition(1, length=0, min_part=1))
show("4", lambda: first_partition(1, length=0, max_part=1))
show("5", lambda: [(binomial(b, int(k)), type(binomial(b, int(k))).__name__)
                   for b in (True, False) for k in (-1, 0, 1, 2)])
show("5", lambda: type(binomial(Integer(1), 0)) is type(Integer(1)))
show("5", lambda: type(binomial(True, Integer(-1))) is type(Integer(0)))
show("6", lambda: Permutation([(float(1), float(2))]), message=False)
show("6", lambda: Permutation([(float(1), 2)]))
show("7", lambda: first_partition(1, length=2, max_part=1))
show("7", lambda: first_partition(0, length=2, max_part=1))
show("7", lambda: first_partition(2, length=2, max_part=1))
show("7", lambda: first_partition(2, length=1, max_part=1))
show("8", lambda: Permutation([2, 1])(QQ(1)))
show("8", lambda: Permutation([2, 1])(True))
show("9", lambda: Tableau([[0]]).schuetzenberger_involution())
show("9", lambda: Tableau([[-1]]).schuetzenberger_involution())
show("9", lambda: Tableau([[float(0.5)]]).schuetzenberger_involution())
show("10", lambda: Poset([[1], [(1, 1)]]).list())
show("10", lambda: Poset([[1, 2], [(1, 2, "x")]]).list())
show("10", lambda: Poset([[1], [(2, 2)]]).list())
show("10", lambda: Poset([[1, 2], [(1, 1), (1, 2), (2, 2)]]).list())
show("11", word_parents)
show("11", lambda: Word([], alphabet=0).parent() == Word([], alphabet=[]).parent())
