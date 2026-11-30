# Generated from ../test_permgroup_b102_p2.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_2 = Integer(2); _sage_const_6 = Integer(6); _sage_const_3 = Integer(3); _sage_const_1 = Integer(1); _sage_const_1p5 = RealNumber('1.5'); _sage_const_1p0 = RealNumber('1.0'); _sage_const_4 = Integer(4); _sage_const_10 = Integer(10); _sage_const_8 = Integer(8); _sage_const_9 = Integer(9); _sage_const_21 = Integer(21)# Sage 10.10 oracle. The row numbers identify the audit findings.
import sys
sys.tracebacklimit = _sage_const_0

def row(number, evaluate):
    try:
        print(number, evaluate())
    except Exception as error:
        print(number, type(error).__name__)

def coset_partition(cosets):
    return sorted(sorted(str(g) for g in coset) for coset in cosets)

def rejected_field():
    try:
        PSL(_sage_const_2 ,_sage_const_6 )
    except Exception as error:
        # Sage reports GAPError. Sagebrush validates the field before dispatch.
        return type(error).__name__ in ('GAPError', 'ValueError')
    return False

s2 = SymmetricGroup(_sage_const_2 )
s3 = SymmetricGroup(_sage_const_3 )
x = s2('(1,2)')
h = s3.stabilizer(_sage_const_1 )
def labelled():
    return PermutationGroup([[(_sage_const_0 ,_sage_const_1 )]])
r = s3('(1,2,3)')

row('8', lambda: (s2.is_subgroup(s3), s3.is_subgroup(s2),
                 PermutationGroup([(_sage_const_2 ,_sage_const_3 )], domain=[_sage_const_2 ,_sage_const_3 ]).is_subgroup(s3)))
row('9a', lambda: s2.is_normal(AlternatingGroup(_sage_const_2 )))
row('9b', lambda: (AlternatingGroup(_sage_const_3 ).is_normal(s3), s2.is_normal(s3)))
row('10', lambda: (labelled().orbit(_sage_const_0 ), labelled().gen()(_sage_const_0 ),
                  PermutationGroup([('a','b')]).orbit('a'),
                  list(PermutationGroup([(_sage_const_0 ,_sage_const_3 )]).domain())))
row('11a', lambda: PermutationGroup([(_sage_const_1 ,_sage_const_3 )], domain=[_sage_const_1 ,_sage_const_2 ]).degree())
row('11b', lambda: (PermutationGroup([(_sage_const_3 ,)], domain=[_sage_const_1 ,_sage_const_2 ]).degree(),
                   PermutationGroup([(_sage_const_1 ,_sage_const_3 )], domain=[_sage_const_3 ,_sage_const_1 ]).gen()(_sage_const_3 )))
row('12a', lambda: s2.orbit(_sage_const_1p5 ))
row('12b', lambda: x**_sage_const_1p5 )
row('12c', lambda: (s2.orbit(_sage_const_1p0 ), r**(-_sage_const_1 ), r**_sage_const_0 ))
row('13', lambda: (s2.is_transitive([_sage_const_1 ,_sage_const_1 ,_sage_const_2 ]), s2.is_primitive([_sage_const_1 ]),
                  s2.is_primitive([_sage_const_1 ,_sage_const_1 ,_sage_const_2 ]), s2.is_transitive([]),
                  s2.is_primitive([_sage_const_1 ,_sage_const_2 ,_sage_const_3 ])))
row('14', lambda: (SymmetricGroup(_sage_const_0 ).blocks_all(), SymmetricGroup(_sage_const_1 ).blocks_all(False)))
row('15a', lambda: s2('(1,2,)'))
row('15b', lambda: (s2(_sage_const_0 ), s2(_sage_const_1 ), s2(None), s2('(1)(1,2)')))
row('15c', lambda: s2('(1,,2)'))
row('16a', lambda: CyclicPermutationGroup(_sage_const_0 ).order())
row('16b', lambda: DihedralGroup(_sage_const_0 ).order())
row('16c', lambda: (CyclicPermutationGroup(_sage_const_1 ).order(), DihedralGroup(_sage_const_1 ).order()))
row('17', lambda: (PermutationGroup([(_sage_const_1 ,_sage_const_2 ),(_sage_const_1 ,_sage_const_2 )]).ngens(),
                  PermutationGroup([(_sage_const_1 ,_sage_const_2 ),(_sage_const_1 ,_sage_const_2 )], canonicalize=False).ngens(),
                  PermutationGroup([(_sage_const_1 ,_sage_const_3 ),(_sage_const_2 ,_sage_const_3 ),(_sage_const_1 ,_sage_const_2 )]).gens()))
row('18', lambda: (s3.gens(), DihedralGroup(_sage_const_4 ).gens(), DihedralGroup(_sage_const_2 ).gens(),
                  AlternatingGroup(_sage_const_6 ).gens(), SymmetricGroup(_sage_const_0 ).gens()))
row('19', lambda: (PermutationGroupElement('(1,2)').parent(),
                  s2.stabilizer(_sage_const_1 ).ambient_group().order(),
                  h.stabilizer(_sage_const_2 ).ambient_group().order(),
                  s3.subgroup([]).ambient_group().order()))
row('20a', lambda: (s2.orbit((_sage_const_1 ,_sage_const_2 ), action='OnTuples'),
                   s3.orbit((_sage_const_1 ,_sage_const_2 ), action='OnSets'),
                   s2.stabilizer([_sage_const_1 ,_sage_const_2 ], action='OnSets').order(),
                   s3.stabilizer([_sage_const_1 ,_sage_const_2 ], action='OnSets').order()))
row('20b', lambda: s2.orbit([_sage_const_1 ,_sage_const_2 ], action='OnTuples'))
row('21a', lambda: (x([_sage_const_1 ,_sage_const_2 ]), r((_sage_const_1 ,_sage_const_2 ,_sage_const_3 ,_sage_const_4 )), r('xyz')))
row('21b', lambda: x([_sage_const_1 ]))
row('22', lambda: (next(iter(SymmetricGroup(_sage_const_10 ))),
                  len(set(iter(SymmetricGroup(_sage_const_4 )))),
                  sorted(str(g) for g in iter(s3)) == sorted(str(g) for g in s3.list())))
row('23', lambda: (sorted(c.cardinality() for c in s3.conjugacy_classes()),
                  sorted(sorted(str(g) for g in c) for c in s3.conjugacy_classes())))
row('24', lambda: (len(s2.cosets(s2.stabilizer(_sage_const_1 ))),
                  coset_partition(s3.cosets(h, side='left')),
                  coset_partition(s3.cosets(h, side='right'))))
row('25', lambda: (sorted(k.order() for k in s2.subgroups()),
                  sorted(k.order() for k in s3.normal_subgroups()),
                  sorted(k.order() for k in CyclicPermutationGroup(_sage_const_4 ).subgroups()),
                  s3.center().order(), s3.centralizer(h.gen()).order(),
                  s3.centralizer(h).order(), s3.normalizer(h).order(),
                  h.intersection(AlternatingGroup(_sage_const_3 )).order(),
                  len(SymmetricGroup(_sage_const_4 ).subgroups())))
row('26a', lambda: ([GL(n,q).order() for n,q in ((_sage_const_1 ,_sage_const_2 ),(_sage_const_2 ,_sage_const_2 ),(_sage_const_2 ,_sage_const_3 ),(_sage_const_2 ,_sage_const_4 ),(_sage_const_3 ,_sage_const_2 ))],
                   GL(_sage_const_1 ,ZZ).order(), GL(_sage_const_2 ,ZZ).is_finite(),
                   MatrixGroup(matrix(ZZ,[[_sage_const_0 ,-_sage_const_1 ],[_sage_const_1 ,_sage_const_0 ]])).order(),
                   MatrixGroup(matrix(ZZ,[[_sage_const_1 ,_sage_const_1 ],[_sage_const_0 ,_sage_const_1 ]])).is_finite(),
                   MatrixGroup(matrix(QQ,[[_sage_const_0 ,_sage_const_1 /_sage_const_2 ],[_sage_const_2 ,_sage_const_0 ]])).order(),
                   MatrixGroup(matrix(QQ,[[_sage_const_2 ]])).is_finite(),
                   MatrixGroup(matrix(GF(_sage_const_3 ),[[_sage_const_0 ,-_sage_const_1 ],[_sage_const_1 ,_sage_const_0 ]]),
                               matrix(GF(_sage_const_3 ),[[_sage_const_1 ,_sage_const_1 ],[_sage_const_0 ,_sage_const_1 ]])).order()))
row('26b', lambda: MatrixGroup(matrix(ZZ,[[_sage_const_2 ]])))
row('27a', lambda: (PSL(_sage_const_2 ,_sage_const_4 ).order(), PSL(_sage_const_3 ,_sage_const_2 ).order(), PSL(_sage_const_2 ,_sage_const_8 ).order(),
                   PGL(_sage_const_3 ,_sage_const_3 ).order()))
row('27b', rejected_field)
row('28', lambda: ([MathieuGroup(n).order() for n in (_sage_const_9 ,_sage_const_10 ,_sage_const_21 )],
                  [MathieuGroup(n).gen(_sage_const_0 ) for n in (_sage_const_9 ,_sage_const_10 ,_sage_const_21 )]))
row('29', lambda: (TransitiveGroups(_sage_const_0 ).cardinality(),
                  [(g.degree(), g.order()) for g in TransitiveGroups(_sage_const_0 )]))
row('30', lambda: (s2.cayley_graph(side='twosided').size(),
                  s3.cayley_graph(side='twosided').size(),
                  s3.cayley_graph(elements=[]).order(),
                  s3.cayley_graph(elements=[s3.one()]).size(),
                  s2.cayley_graph(side='twosided').edge_label(s2.one(), x)))
row('31', lambda: (s2.orbits(), SymmetricGroup(_sage_const_0 ).orbits(),
                  type(CyclicPermutationGroup(_sage_const_2 ).gens()).__name__))