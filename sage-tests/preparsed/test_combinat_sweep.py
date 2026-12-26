# Generated from ../test_combinat_sweep.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_11 = Integer(11); _sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_5 = Integer(5); _sage_const_7 = Integer(7); _sage_const_6 = Integer(6); _sage_const_8 = Integer(8); _sage_const_2 = Integer(2); _sage_const_4 = Integer(4); _sage_const_10 = Integer(10); _sage_const_9 = Integer(9); _sage_const_17 = Integer(17); _sage_const_12 = Integer(12); _sage_const_1p0 = RealNumber('1.0')# Sage 10.10. Exercise both direct constructors and elements from families.
import sys
sys.tracebacklimit = int(_sage_const_0 )


def row(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)


def family(F):
    return F.list(), F.cardinality()


row(lambda: Partitions(_sage_const_11 , parts_in=[_sage_const_1 , _sage_const_3 , _sage_const_5 ]).cardinality())
row(lambda: family(Partitions(_sage_const_7 , parts_in=[_sage_const_5 , _sage_const_1 , _sage_const_3 , _sage_const_3 ])))
row(lambda: family(Partitions(_sage_const_0 , parts_in=[])))
row(lambda: family(Partitions(_sage_const_6 , parts_in=[])))
row(lambda: family(Partitions(_sage_const_8 , parts_in=[_sage_const_2 , _sage_const_3 ])))
row(lambda: ([_sage_const_4 , _sage_const_2 ] in Partitions(_sage_const_6 , parts_in=[_sage_const_2 , _sage_const_3 ]), [_sage_const_3 , _sage_const_3 ] in Partitions(_sage_const_6 , parts_in=[_sage_const_2 , _sage_const_3 ])))
row(lambda: Partitions(_sage_const_7 , parts_in=[_sage_const_1 , _sage_const_3 ], length=_sage_const_3 ))
row(lambda: Partitions(_sage_const_10 , max_slope=-_sage_const_1 ).cardinality())
row(lambda: family(Partitions(_sage_const_8 , max_slope=-_sage_const_2 )))
row(lambda: Partitions(_sage_const_8 ).last())
row(lambda: (Partitions(_sage_const_0 ).last(), Partitions(_sage_const_7 , length=_sage_const_3 ).last(), Partitions(_sage_const_8 , max_slope=-_sage_const_1 ).last()))
row(lambda: (Partitions(_sage_const_6 , parts_in=[_sage_const_2 , _sage_const_3 ]).last(), Partitions(_sage_const_7 , parts_in=[_sage_const_2 ]).last()))
row(lambda: Partitions(_sage_const_7 , length=_sage_const_9 ).last())
row(lambda: Partitions(_sage_const_5 , min_part=_sage_const_6 ).last())


def diagram(p):
    return (p.size(), p.length(), p.sign(), p.conjugate(), p.frobenius_coordinates(),
            p.cells(), p.corners(), p.arm_lengths(), p.leg_lengths(), p.hooks(),
            p.to_exp(), p.centralizer_size())


p = Partition([_sage_const_5 , _sage_const_3 , _sage_const_2 , _sage_const_2 ])
row(lambda: p.hook_length(_sage_const_1 , _sage_const_1 ))
row(lambda: p.hooks())
row(lambda: p.corners())
row(lambda: p.to_exp())
row(lambda: p.dominates([_sage_const_4 , _sage_const_4 , _sage_const_2 , _sage_const_2 ]))
row(lambda: p.centralizer_size())
row(lambda: p.arm_length(_sage_const_0 , _sage_const_2 ))
row(lambda: diagram(Partition([])))
row(lambda: diagram(Partition([_sage_const_4 , _sage_const_2 , _sage_const_2 ])))
row(lambda: diagram(Partitions(_sage_const_4 ).last()))
row(lambda: (p.arm_lengths(True), p.leg_lengths(True), p.hook_lengths(), p.frobenius_coordinates()))
row(lambda: [(p.arm_length(i, j), p.leg_length(i, j), p.hook_length(i, j),
              p.content(i, j), p.upper_hook(i, j, _sage_const_2 ), p.lower_hook(i, j, _sage_const_2 )) for i, j in p.cells()])
row(lambda: (p.content(_sage_const_1 , _sage_const_2 , [_sage_const_3 ]), p.content(_sage_const_5 , _sage_const_0 ), p.upper_hook(_sage_const_1 , _sage_const_1 , _sage_const_3 /_sage_const_2 )))
row(lambda: p.arm_length(_sage_const_1 , _sage_const_3 ))
row(lambda: p.leg_length(_sage_const_4 , _sage_const_1 ))
row(lambda: p.hook_length(_sage_const_2 , _sage_const_2 ))
row(lambda: (p.to_exp(_sage_const_3 ), p.to_exp(k=_sage_const_7 ), Partition([]).to_exp(_sage_const_2 )))
row(lambda: [p.dominates(q) for q in ([], [_sage_const_6 ], [_sage_const_4 , _sage_const_4 , _sage_const_3 ], [_sage_const_4 , _sage_const_4 , _sage_const_2 , _sage_const_1 , _sage_const_1 ], [_sage_const_5 , _sage_const_3 , _sage_const_2 , _sage_const_2 , _sage_const_1 ], p)])
row(lambda: (p.centralizer_size(t=_sage_const_2 ), p.centralizer_size(_sage_const_2 , _sage_const_3 ), Partition([_sage_const_3 , _sage_const_3 , _sage_const_3 , _sage_const_1 ]).centralizer_size()))
row(lambda: [(q, q.is_core(_sage_const_2 ), q.core(_sage_const_2 ), q.quotient(_sage_const_2 )) for q in Partitions(_sage_const_5 )])
row(lambda: [(p.is_core(k), p.core(k), p.quotient(k)) for k in range(_sage_const_1 , _sage_const_7 )])
row(lambda: (Partition([]).quotient(_sage_const_3 ), Partition([_sage_const_3 , _sage_const_2 , _sage_const_1 ]).is_core(_sage_const_2 ), Partition([_sage_const_3 , _sage_const_2 , _sage_const_1 ]).quotient(_sage_const_3 )))
row(lambda: p.quotient(_sage_const_0 ))

row(lambda: family(Compositions(_sage_const_5 , length=_sage_const_2 )))
row(lambda: family(Compositions(_sage_const_7 , min_part=_sage_const_2 )))
row(lambda: Compositions(_sage_const_10 , max_part=_sage_const_3 ).cardinality())
row(lambda: family(Compositions(_sage_const_5 , max_part=_sage_const_2 )))
row(lambda: family(Compositions(_sage_const_8 , length=_sage_const_3 , min_part=_sage_const_2 , max_part=_sage_const_4 )))
row(lambda: family(Compositions(_sage_const_0 , length=_sage_const_0 )))
row(lambda: family(Compositions(_sage_const_4 , length=_sage_const_5 )))
row(lambda: Composition([_sage_const_2 , _sage_const_3 , _sage_const_1 ]).to_subset())
row(lambda: Composition([_sage_const_1 , _sage_const_3 , _sage_const_2 ]).reversed())
row(lambda: Composition([_sage_const_2 , _sage_const_1 , _sage_const_4 ]).conjugate())
row(lambda: Composition([-_sage_const_1 , _sage_const_2 ]))
row(lambda: Composition([_sage_const_0 , _sage_const_2 , _sage_const_0 ]).to_subset())
row(lambda: [(c, c.descents(), c.peaks(), c.conjugate()) for c in Compositions(_sage_const_4 )])
row(lambda: [c.peaks() for c in Compositions(_sage_const_5 , length=_sage_const_2 )])
row(lambda: Compositions(_sage_const_5 ).unrank(_sage_const_5 ).reversed().to_subset())


def refinements(c):
    return c.finer().list(), c.finer().cardinality(), list(c.fatter()), c.fatter().cardinality()


c = Composition([_sage_const_2 , _sage_const_3 , _sage_const_1 ])
row(lambda: (c.size(), c.partial_sums(), c.partial_sums(False), c.to_subset(True), c.descents(True), c.peaks()))
row(lambda: (c.complement(), c.reversed(), c.conjugate(), c.conjugate().conjugate()))
row(lambda: [c.is_finer(x) for x in ([_sage_const_6 ], [_sage_const_5 , _sage_const_1 ], [_sage_const_3 , _sage_const_3 ], [_sage_const_2 , _sage_const_3 , _sage_const_1 ], [_sage_const_2 , _sage_const_1 , _sage_const_2 , _sage_const_1 ])])
row(lambda: c.is_finer([_sage_const_4 ]))
row(lambda: (c.refinement_splitting([_sage_const_5 , _sage_const_1 ]), c.refinement_splitting_lengths([_sage_const_2 , _sage_const_4 ])))
row(lambda: c.refinement_splitting([_sage_const_3 , _sage_const_3 ]))
row(lambda: c.refinement_splitting_lengths([_sage_const_2 ]))
row(lambda: (c.fatten([_sage_const_2 , _sage_const_1 ]), c.fatten([_sage_const_1 , _sage_const_2 ]), c.fatten([_sage_const_1 ]), c.fatten([_sage_const_0 , _sage_const_3 ])))
row(lambda: refinements(c))
row(lambda: refinements(Composition([_sage_const_1 , _sage_const_2 ])))
row(lambda: refinements(Composition([])))
row(lambda: Composition([]).to_subset())
row(lambda: Composition([]).descents())
row(lambda: (Composition([]).conjugate(), Composition([]).peaks(), Composition([]).to_subset(True)))
row(lambda: Permutations(_sage_const_4 ).unrank(_sage_const_11 ))
row(lambda: (Partitions(_sage_const_3 , min_part=_sage_const_2 , length=_sage_const_0 ).last(), Partitions(_sage_const_3 , max_part=_sage_const_2 , length=_sage_const_4 ).last()))
row(lambda: Partition([]).hook_length(_sage_const_0 , -_sage_const_1 ))
row(lambda: Partition([]).hook_length(-_sage_const_1 , _sage_const_0 ))
row(lambda: (p.leg_length(-_sage_const_1 , _sage_const_0 ), p.arm_length(_sage_const_0 , -_sage_const_1 ), p.hook_length(_sage_const_0 , -_sage_const_1 )))
row(lambda: [Composition(x).conjugate() for x in ([_sage_const_0 , _sage_const_2 , _sage_const_0 ], [_sage_const_2 , _sage_const_0 , _sage_const_1 ], [_sage_const_0 , _sage_const_1 , _sage_const_3 ])])
row(lambda: Composition([_sage_const_2 , _sage_const_1 ]).refinement_splitting([_sage_const_2 , _sage_const_0 , _sage_const_1 ]))
row(lambda: (Partitions(_sage_const_5 , parts_in=[_sage_const_1 , _sage_const_2 ]).first(), Partitions(_sage_const_5 , parts_in=[_sage_const_2 ]).first()))


def listed_ranks(P):
    xs = P.list()
    return xs, P.unrank(-_sage_const_1 ), P.unrank(-len(xs))


def image_ends(c):
    return [(P.is_finite(), P.first(), P.last()) for P in (c.finer(), c.fatter())]


row(lambda: Partitions(_sage_const_5 , parts_in=[_sage_const_2 , _sage_const_3 ], max_slope=_sage_const_0 ).list())
row(lambda: Partitions(_sage_const_5 , parts_in=[_sage_const_2 , _sage_const_3 ], min_part=_sage_const_1 ).list())
row(lambda: Partitions(_sage_const_5 , parts_in=[_sage_const_2 , _sage_const_3 ], min_part=_sage_const_1 , max_slope=_sage_const_0 ))
row(lambda: Partitions(_sage_const_5 , parts_in=[_sage_const_2 , _sage_const_3 ], min_part=_sage_const_0 ))
row(lambda: Partitions(_sage_const_5 , parts_in=[_sage_const_2 , _sage_const_3 ], max_slope=-_sage_const_1 ))
row(lambda: Partitions(_sage_const_9 , parts_in=[_sage_const_2 , _sage_const_3 ]).unrank(-_sage_const_1 ))
row(lambda: listed_ranks(Partitions(_sage_const_5 , parts_in=[_sage_const_2 , _sage_const_3 ])))
row(lambda: listed_ranks(Partitions(_sage_const_6 , parts_in=[_sage_const_2 , _sage_const_3 ])))
row(lambda: listed_ranks(Compositions(_sage_const_4 , length=_sage_const_2 )))
row(lambda: Partitions(_sage_const_5 , max_slope=-_sage_const_1 , min_part=_sage_const_6 ).last())
row(lambda: Partitions(_sage_const_5 , max_slope=-_sage_const_1 , min_part=_sage_const_6 ).first())
row(lambda: Partitions(_sage_const_5 , max_slope=_sage_const_0 , min_part=_sage_const_6 ).last())
row(lambda: image_ends(Composition([_sage_const_1 , _sage_const_2 ])))
row(lambda: image_ends(Composition([])))
row(lambda: image_ends(Composition([_sage_const_1 , _sage_const_0 , _sage_const_2 ])))
row(lambda: Composition([_sage_const_1 , _sage_const_2 ]).reversed().parent())
row(lambda: (Composition([]).parent() is Compositions(), Compositions(_sage_const_4 ).unrank(_sage_const_2 ).reversed().parent(),
             Compositions(_sage_const_4 , length=_sage_const_2 ).first().complement().parent()))
row(lambda: (len(Composition([_sage_const_17 ]).finer().list()), len(Composition([_sage_const_1 ]*_sage_const_17 ).fatter().list())))


def composition_parent(P):
    x = P.first()
    return (x.parent() == P, Composition(x) is x, Composition(x).parent(),
            Compositions()(x).parent(), x.parent() == Compositions(_sage_const_3 ))


def shared_listing(P, Q):
    xs = P.list()
    return P is Q, xs[-_sage_const_1 ], Q.unrank(-_sage_const_1 )


def specialize():
    z = var("z")
    a = Partition([_sage_const_2 , _sage_const_1 ]).centralizer_size(t=z, q=z)
    return a, a.parent(), a.subs(z=_sage_const_1 ), a.subs(z=-_sage_const_1 )


row(lambda: Compositions(_sage_const_10 **_sage_const_12 , length=_sage_const_1 ).list())
row(lambda: Compositions(_sage_const_10 **_sage_const_12 , min_part=_sage_const_10 **_sage_const_12 ).list())
row(lambda: shared_listing(Compositions(_sage_const_4 ), Compositions(_sage_const_4 )))
row(lambda: shared_listing(Partitions(_sage_const_4 , parts_in=[_sage_const_1 , _sage_const_2 ]), Partitions(_sage_const_4 , parts_in=[_sage_const_2 , _sage_const_1 , _sage_const_2 ])))
row(lambda: shared_listing(Compositions(_sage_const_4 , length=_sage_const_2 ), Compositions(_sage_const_4 , length=_sage_const_2 )))
row(lambda: composition_parent(Compositions(_sage_const_3 )))
row(lambda: composition_parent(Compositions(_sage_const_3 , length=_sage_const_2 )))
row(lambda: Composition([QQ(_sage_const_1 ), Integer(_sage_const_2 )]))
row(lambda: Composition([_sage_const_1p0 , _sage_const_2 ]))
row(lambda: Composition([True, int(_sage_const_2 )]))
row(lambda: (len(Composition([_sage_const_1 , _sage_const_2 ]).finer()), len(Composition([_sage_const_1 , _sage_const_2 ]).fatter())))
row(lambda: c in c.finer())
row(lambda: c in c.fatter())
row(specialize)
row(lambda: Partition([_sage_const_2 , _sage_const_1 ]).centralizer_size(t=_sage_const_1 , q=_sage_const_1 ))
row(lambda: Partitions(_sage_const_5 , parts_in=[_sage_const_0 , _sage_const_1 ]))
row(lambda: Partitions(_sage_const_5 , parts_in=[_sage_const_0 , _sage_const_1 ]).first())
row(lambda: Partitions(_sage_const_5 , parts_in=[_sage_const_0 , _sage_const_1 ]).list())
row(lambda: Partitions(_sage_const_5 , parts_in=[_sage_const_0 , _sage_const_1 ]).cardinality())
row(lambda: Partitions(_sage_const_5 , parts_in=None))
row(lambda: (Compositions(_sage_const_3 ).last(), Compositions(_sage_const_3 , length=_sage_const_2 ).last(), Compositions().an_element()))
row(lambda: [P.is_finite() for P in (Compositions(_sage_const_3 ), Partitions(_sage_const_3 ), Permutations(_sage_const_3 ))])
row(lambda: Partitions(_sage_const_0 , length=_sage_const_1 , max_part=_sage_const_1 ).an_element())
row(lambda: (Partitions(-_sage_const_1 ).list(), Partitions(-_sage_const_1 ).first(), Partitions(-_sage_const_1 ).last()))
row(lambda: Partitions(_sage_const_4 , parts_in=[_sage_const_2 , _sage_const_3 ]) == Partitions(_sage_const_4 , parts_in=[_sage_const_3 , _sage_const_2 ]))
row(lambda: (Partitions(_sage_const_5 , length=_sage_const_2 ), Partitions(_sage_const_5 , length=_sage_const_2 , max_part=_sage_const_3 )))
row(lambda: [Composition([_sage_const_3 , _sage_const_1 ]).is_finer(x) for x in ([_sage_const_4 , -_sage_const_1 , _sage_const_1 ], [_sage_const_3 , _sage_const_0 , _sage_const_1 ])])
def absent(name):
    try:
        return getattr(Compositions(), name)
    except AttributeError as e:
        return str(e)
for name in ("first", "last", "unrank", "rank", "next", "list", "random_element"):
    row(lambda: absent(name))
row(lambda: Compositions().rank(Composition([_sage_const_1 , _sage_const_0 , _sage_const_2 ])))
row(lambda: Compositions()[_sage_const_3 ])
row(lambda: Compositions()[_sage_const_1 :_sage_const_4 ])
row(lambda: (Compositions().an_element(), Composition([_sage_const_1 , _sage_const_0 , _sage_const_2 ]) in Compositions(), Compositions().cardinality(), Compositions().is_finite()))
row(lambda: (Partitions().rank(Partition([_sage_const_4 , _sage_const_2 ])), Partitions().unrank(_sage_const_3 ), Partitions()[_sage_const_1 :_sage_const_4 ], Partitions().first()))