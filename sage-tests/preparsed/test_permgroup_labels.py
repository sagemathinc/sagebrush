# Generated from ../test_permgroup_labels.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_3 = Integer(3); _sage_const_4 = Integer(4); _sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_5 = Integer(5); _sage_const_7 = Integer(7); _sage_const_99 = Integer(99)# Sage 10.10's answers: each row names what it covers.
# Groups on points other than 1, ..., n: a point is never taken for its position.
import sys
sys.tracebacklimit = _sage_const_0 

def row(name, evaluate):
    try:
        print(name + ':', evaluate())
    except Exception as error:
        print(name + ':', type(error).__name__)

def strings(xs): return sorted(str(x) for x in xs)
def as_sets(groups): return sorted(strings(group) for group in groups)

S3 = SymmetricGroup(_sage_const_3 ); S4 = SymmetricGroup(_sage_const_4 )
A = SymmetricGroup([_sage_const_2 ,_sage_const_3 ,_sage_const_4 ]); B = SymmetricGroup(['a','b','c']); N = SymmetricGroup([_sage_const_3 ,_sage_const_1 ,_sage_const_2 ]); Z = SymmetricGroup([_sage_const_0 ,_sage_const_1 ,_sage_const_2 ])
C = PermutationGroup([('a','b','c')], domain=['a','b','c','d'])
D = PermutationGroup([[(_sage_const_1 ,_sage_const_3 ),(_sage_const_5 ,_sage_const_7 )],(_sage_const_1 ,_sage_const_5 )], domain=[_sage_const_1 ,_sage_const_3 ,_sage_const_5 ,_sage_const_7 ])
E = PermutationGroup([(_sage_const_3 ,_sage_const_4 ,_sage_const_5 ),(_sage_const_4 ,_sage_const_5 )], domain=[_sage_const_5 ,_sage_const_4 ,_sage_const_3 ])
for name, G in [('[2,3,4]', A), ("['a','b','c']", B), ("['a','b','c','d']", C), ('[0,1,2]', Z), ('[1,3,5,7]', D), ('[5,4,3]', E), ('[3,1,2]', N)]:
    p, q = list(G.domain())[:_sage_const_2 ]
    row('orbits of a tuple and a set on ' + name, lambda: (strings(G.orbit((p,q), action='OnTuples')), as_sets(G.orbit((p,q), action='OnSets'))))
    row('the points 1 and 2 on ' + name, lambda: (as_sets(G.orbit((_sage_const_1 ,_sage_const_2 ), action='OnSets')), strings(G.stabilizer([_sage_const_1 ,_sage_const_2 ], action='OnSets'))))
    row('a point outside ' + name, lambda: G.orbit((p,_sage_const_99 ), action='OnSets'))
    row('a repeated point on ' + name, lambda: G.orbit((p,p), action='OnSets'))
    row('set stabilizers on ' + name, lambda: (strings(G.stabilizer([p,q], action='OnSets')), G.stabilizer([p], action='OnSets') == G.stabilizer(p)))
    row('subgroups on ' + name, lambda: (as_sets(G.subgroups()), all(G.subgroup(H.gens()) == H for H in G.subgroups())))
    row('normal subgroups on ' + name, lambda: (as_sets(G.normal_subgroups()), all(H.ambient_group() == G for H in G.normal_subgroups())))
    row('cosets on ' + name, lambda: [as_sets(G.cosets(G.stabilizer(p), side=side)) for side in ('right', 'left')])
    row('Cayley graphs on ' + name, lambda: (G.cayley_graph(side='twosided').size(), G.cayley_graph(elements=[G.one(), G.gens()[_sage_const_0 ]]).size()))
for name, G, H in [('S4 by S([2,3,4])', S4, A), ('S([2,3,4]) by S3', A, S3), ('S([2,3,4]) by (2,3) in S4', A, S4.subgroup([(_sage_const_2 ,_sage_const_3 )])), ('S3 by (2,3) in S([2,3,4])', S3, A.subgroup([(_sage_const_2 ,_sage_const_3 )])),
                   ('S4 by (3,4) in S([2,3,4])', S4, A.subgroup([(_sage_const_3 ,_sage_const_4 )])), ('S([2,3,4]) by (3,4) on [5,4,3]', A, E.subgroup([(_sage_const_3 ,_sage_const_4 )])), ('S([3,1,2]) by S3', N, S3), ('S3 by (1,2) in S([3,1,2])', S3, N.subgroup([(_sage_const_1 ,_sage_const_2 )])),
                   ('S([3,1,2]) by (1,2) in S3', N, S3.subgroup([(_sage_const_1 ,_sage_const_2 )])), ('S3 by (1,2) in S([0,1,2])', S3, Z.subgroup([(_sage_const_1 ,_sage_const_2 )])), ("S(['a','b','c']) by a group on ['a','b','c','d']", B, C)]:
    for side in ('right', 'left'):
        row('%s cosets of %s' % (side, name), lambda: as_sets(G.cosets(H, side=side)))
P = PermutationGroup([(_sage_const_2 ,_sage_const_3 ),(_sage_const_1 ,_sage_const_2 )])
row('generators are sorted, and so are the labels of the Cayley graph', lambda: (P.gens(), P.cayley_graph(side='twosided').edge_label(P('(1,3)'), P('(1,3,2)'))))
def labelled(graph): return sorted('%s -> %s by %s, %s' % (u, v, l, type(l).__name__) for u, v, l in graph.edges(sort=False))
def named(types): return [t.replace('Integer', 'int') for t in types]
for name, G in [("['a','b','c']", B), ('[2,3,4]', A), ('[3,1,2]', N), ('[0,1,2]', Z), ('1, 2, 3', S3)]:
    d = list(G.domain()); s, t = G([(d[_sage_const_0 ],d[_sage_const_1 ])]), G([(d[_sage_const_1 ],d[_sage_const_2 ])])
    row('edges and labels of the two-sided Cayley graph on ' + name, lambda: named(labelled(G.cayley_graph(side='twosided'))))
    row('edges and labels of the Cayley graph on ' + name, lambda: named(labelled(G.cayley_graph())))
    row('edges and labels of the Cayley graph from the left on ' + name, lambda: named(labelled(G.cayley_graph(side='left'))))
    row('edges and labels between three elements on ' + name, lambda: named(labelled(G.cayley_graph(elements=[G.one(), s, t]))))
row('a generator given twice, two-sided', lambda: S3.cayley_graph(side='twosided', generators=[S3((_sage_const_1 ,_sage_const_2 )), S3((_sage_const_1 ,_sage_const_2 ))]).size())