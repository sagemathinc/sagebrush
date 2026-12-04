# Generated from ../test_b71_hold.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_2 = Integer(2); _sage_const_0p5 = RealNumber('0.5')# Sage 10.10 oracle rows for the combinatorics follow-up.
import sys
sys.tracebacklimit = _sage_const_0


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

        values = (Unordered(), int(_sage_const_1 ))
    else:
        values = (Decimal("NaN"), Decimal(int(_sage_const_1 )))
    s = container(values)
    return Subsets(s).cardinality(), Subsets(s, _sage_const_0 ).cardinality(), len(Subsets(s).list())


def division():
    g = AlternatingGroup(_sage_const_3 ).gen()
    return (g / g).parent().order(), (g / SymmetricGroup(_sage_const_3 ).gen(_sage_const_0 )).parent().order()


def first_partition(n, **constraints):
    p = Partitions(n, **constraints)
    first = p.first()
    return first, first in p, p.list()


def word_parents():
    a = Word([_sage_const_1 ], alphabet=_sage_const_2 ).parent()
    b = Word([_sage_const_1 ], alphabet=[_sage_const_1 , _sage_const_2 ]).parent()
    c = Word([_sage_const_1 ], alphabet=(_sage_const_1 , _sage_const_2 )).parent()
    d = Word([_sage_const_1 ], alphabet=_sage_const_2 ).parent()
    return (a == b, b == c, a == d, all(isinstance(hash(p), int) for p in (a, b)),
            hash(b) == hash(c), hash(a) == hash(d))


show("1", lambda: subset_counts(set))
show("1", lambda: subset_counts(frozenset))
show("2", division)
show("3", lambda: (SymmetricGroup(_sage_const_0 ).commutator().degree(),
                   [g.degree() for g in SymmetricGroup(_sage_const_0 ).derived_series()],
                   SymmetricGroup(_sage_const_3 ).commutator().degree()))
show("4", lambda: first_partition(_sage_const_1 , length=_sage_const_0 , min_part=_sage_const_1 ))
show("4", lambda: first_partition(_sage_const_1 , length=_sage_const_0 , max_part=_sage_const_1 ))
show("5", lambda: [(binomial(b, int(k)), type(binomial(b, int(k))).__name__)
                   for b in (True, False) for k in (-_sage_const_1 , _sage_const_0 , _sage_const_1 , _sage_const_2 )])
show("5", lambda: type(binomial(Integer(_sage_const_1 ), _sage_const_0 )) is type(Integer(_sage_const_1 )))
show("5", lambda: type(binomial(True, Integer(-_sage_const_1 ))) is type(Integer(_sage_const_0 )))
show("6", lambda: Permutation([(float(_sage_const_1 ), float(_sage_const_2 ))]), message=False)
show("6", lambda: Permutation([(float(_sage_const_1 ), _sage_const_2 )]))
show("7", lambda: first_partition(_sage_const_1 , length=_sage_const_2 , max_part=_sage_const_1 ))
show("7", lambda: first_partition(_sage_const_0 , length=_sage_const_2 , max_part=_sage_const_1 ))
show("7", lambda: first_partition(_sage_const_2 , length=_sage_const_2 , max_part=_sage_const_1 ))
show("7", lambda: first_partition(_sage_const_2 , length=_sage_const_1 , max_part=_sage_const_1 ))
show("8", lambda: Permutation([_sage_const_2 , _sage_const_1 ])(QQ(_sage_const_1 )))
show("8", lambda: Permutation([_sage_const_2 , _sage_const_1 ])(True))
show("9", lambda: Tableau([[_sage_const_0 ]]).schuetzenberger_involution())
show("9", lambda: Tableau([[-_sage_const_1 ]]).schuetzenberger_involution())
show("9", lambda: Tableau([[float(_sage_const_0p5 )]]).schuetzenberger_involution())
show("10", lambda: Poset([[_sage_const_1 ], [(_sage_const_1 , _sage_const_1 )]]).list())
show("10", lambda: Poset([[_sage_const_1 , _sage_const_2 ], [(_sage_const_1 , _sage_const_2 , "x")]]).list())
show("10", lambda: Poset([[_sage_const_1 ], [(_sage_const_2 , _sage_const_2 )]]).list())
show("10", lambda: Poset([[_sage_const_1 , _sage_const_2 ], [(_sage_const_1 , _sage_const_1 ), (_sage_const_1 , _sage_const_2 ), (_sage_const_2 , _sage_const_2 )]]).list())
show("11", word_parents)
show("11", lambda: Word([], alphabet=_sage_const_0 ).parent() == Word([], alphabet=[]).parent())