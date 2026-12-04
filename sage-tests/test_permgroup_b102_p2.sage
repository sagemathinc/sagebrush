# Sage 10.10 oracle. The row numbers identify the audit findings.
import sys
sys.tracebacklimit = 0

def row(number, evaluate):
    try:
        print(number, evaluate())
    except Exception as error:
        print(number, type(error).__name__)

def coset_partition(cosets):
    return sorted(sorted(str(g) for g in coset) for coset in cosets)

def rejected_field():
    try:
        PSL(2,6)
    except Exception as error:
        # Sage reports GAPError. Sagebrush validates the field before dispatch.
        return type(error).__name__ in ('GAPError', 'ValueError')
    return False

s2 = SymmetricGroup(2)
s3 = SymmetricGroup(3)
x = s2('(1,2)')
h = s3.stabilizer(1)
def labelled():
    return PermutationGroup([[(0,1)]])
r = s3('(1,2,3)')

row('8', lambda: (s2.is_subgroup(s3), s3.is_subgroup(s2),
                 PermutationGroup([(2,3)], domain=[2,3]).is_subgroup(s3)))
row('9a', lambda: s2.is_normal(AlternatingGroup(2)))
row('9b', lambda: (AlternatingGroup(3).is_normal(s3), s2.is_normal(s3)))
row('10', lambda: (labelled().orbit(0), labelled().gen()(0),
                  PermutationGroup([('a','b')]).orbit('a'),
                  list(PermutationGroup([(0,3)]).domain())))
row('11a', lambda: PermutationGroup([(1,3)], domain=[1,2]).degree())
row('11b', lambda: (PermutationGroup([(3,)], domain=[1,2]).degree(),
                   PermutationGroup([(1,3)], domain=[3,1]).gen()(3)))
row('12a', lambda: s2.orbit(1.5))
row('12b', lambda: x**1.5)
row('12c', lambda: (s2.orbit(1.0), r**(-1), r**0))
row('13', lambda: (s2.is_transitive([1,1,2]), s2.is_primitive([1]),
                  s2.is_primitive([1,1,2]), s2.is_transitive([]),
                  s2.is_primitive([1,2,3])))
row('14', lambda: (SymmetricGroup(0).blocks_all(), SymmetricGroup(1).blocks_all(False)))
row('15a', lambda: s2('(1,2,)'))
row('15b', lambda: (s2(0), s2(1), s2(None), s2('(1)(1,2)')))
row('15c', lambda: s2('(1,,2)'))
row('16a', lambda: CyclicPermutationGroup(0).order())
row('16b', lambda: DihedralGroup(0).order())
row('16c', lambda: (CyclicPermutationGroup(1).order(), DihedralGroup(1).order()))
row('17', lambda: (PermutationGroup([(1,2),(1,2)]).ngens(),
                  PermutationGroup([(1,2),(1,2)], canonicalize=False).ngens(),
                  PermutationGroup([(1,3),(2,3),(1,2)]).gens()))
row('18', lambda: (s3.gens(), DihedralGroup(4).gens(), DihedralGroup(2).gens(),
                  AlternatingGroup(6).gens(), SymmetricGroup(0).gens()))
row('19', lambda: (PermutationGroupElement('(1,2)').parent(),
                  s2.stabilizer(1).ambient_group().order(),
                  h.stabilizer(2).ambient_group().order(),
                  s3.subgroup([]).ambient_group().order()))
row('20a', lambda: (s2.orbit((1,2), action='OnTuples'),
                   s3.orbit((1,2), action='OnSets'),
                   s2.stabilizer([1,2], action='OnSets').order(),
                   s3.stabilizer([1,2], action='OnSets').order()))
row('20b', lambda: s2.orbit([1,2], action='OnTuples'))
row('21a', lambda: (x([1,2]), r((1,2,3,4)), r('xyz')))
row('21b', lambda: x([1]))
row('22', lambda: (next(iter(SymmetricGroup(10))),
                  len(set(iter(SymmetricGroup(4)))),
                  sorted(str(g) for g in iter(s3)) == sorted(str(g) for g in s3.list())))
row('23', lambda: (sorted(c.cardinality() for c in s3.conjugacy_classes()),
                  sorted(sorted(str(g) for g in c) for c in s3.conjugacy_classes())))
row('24', lambda: (len(s2.cosets(s2.stabilizer(1))),
                  coset_partition(s3.cosets(h, side='left')),
                  coset_partition(s3.cosets(h, side='right'))))
row('25', lambda: (sorted(k.order() for k in s2.subgroups()),
                  sorted(k.order() for k in s3.normal_subgroups()),
                  sorted(k.order() for k in CyclicPermutationGroup(4).subgroups()),
                  s3.center().order(), s3.centralizer(h.gen()).order(),
                  s3.centralizer(h).order(), s3.normalizer(h).order(),
                  h.intersection(AlternatingGroup(3)).order(),
                  len(SymmetricGroup(4).subgroups())))
row('26a', lambda: ([GL(n,q).order() for n,q in ((1,2),(2,2),(2,3),(2,4),(3,2))],
                   GL(1,ZZ).order(), GL(2,ZZ).is_finite(),
                   MatrixGroup(matrix(ZZ,[[0,-1],[1,0]])).order(),
                   MatrixGroup(matrix(ZZ,[[1,1],[0,1]])).is_finite(),
                   MatrixGroup(matrix(QQ,[[0,1/2],[2,0]])).order(),
                   MatrixGroup(matrix(QQ,[[2]])).is_finite(),
                   MatrixGroup(matrix(GF(3),[[0,-1],[1,0]]),
                               matrix(GF(3),[[1,1],[0,1]])).order()))
row('26b', lambda: MatrixGroup(matrix(ZZ,[[2]])))
row('27a', lambda: (PSL(2,4).order(), PSL(3,2).order(), PSL(2,8).order(),
                   PGL(3,3).order()))
row('27b', rejected_field)
row('28', lambda: ([MathieuGroup(n).order() for n in (9,10,21)],
                  [MathieuGroup(n).gen(0) for n in (9,10,21)]))
row('29', lambda: (TransitiveGroups(0).cardinality(),
                  [(g.degree(), g.order()) for g in TransitiveGroups(0)]))
row('30', lambda: (s2.cayley_graph(side='twosided').size(),
                  s3.cayley_graph(side='twosided').size(),
                  s3.cayley_graph(elements=[]).order(),
                  s3.cayley_graph(elements=[s3.one()]).size(),
                  s2.cayley_graph(side='twosided').edge_label(s2.one(), x)))
row('31', lambda: (s2.orbits(), SymmetricGroup(0).orbits(),
                  type(CyclicPermutationGroup(2).gens()).__name__))
