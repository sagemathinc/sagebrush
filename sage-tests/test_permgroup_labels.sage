# Sage 10.10's answers: each row names what it covers.
# Groups on points other than 1, ..., n: a point is never taken for its position.
import sys
sys.tracebacklimit = 0

def row(name, evaluate):
    try:
        print(name + ':', evaluate())
    except Exception as error:
        print(name + ':', type(error).__name__)

def strings(xs): return sorted(str(x) for x in xs)
def as_sets(groups): return sorted(strings(group) for group in groups)

S3 = SymmetricGroup(3); S4 = SymmetricGroup(4)
A = SymmetricGroup([2,3,4]); B = SymmetricGroup(['a','b','c']); N = SymmetricGroup([3,1,2]); Z = SymmetricGroup([0,1,2])
C = PermutationGroup([('a','b','c')], domain=['a','b','c','d'])
D = PermutationGroup([[(1,3),(5,7)],(1,5)], domain=[1,3,5,7])
E = PermutationGroup([(3,4,5),(4,5)], domain=[5,4,3])
for name, G in [('[2,3,4]', A), ("['a','b','c']", B), ("['a','b','c','d']", C), ('[0,1,2]', Z), ('[1,3,5,7]', D), ('[5,4,3]', E), ('[3,1,2]', N)]:
    p, q = list(G.domain())[:2]
    row('orbits of a tuple and a set on ' + name, lambda: (strings(G.orbit((p,q), action='OnTuples')), as_sets(G.orbit((p,q), action='OnSets'))))
    row('the points 1 and 2 on ' + name, lambda: (as_sets(G.orbit((1,2), action='OnSets')), strings(G.stabilizer([1,2], action='OnSets'))))
    row('a point outside ' + name, lambda: G.orbit((p,99), action='OnSets'))
    row('a repeated point on ' + name, lambda: G.orbit((p,p), action='OnSets'))
    row('set stabilizers on ' + name, lambda: (strings(G.stabilizer([p,q], action='OnSets')), G.stabilizer([p], action='OnSets') == G.stabilizer(p)))
    row('subgroups on ' + name, lambda: (as_sets(G.subgroups()), all(G.subgroup(H.gens()) == H for H in G.subgroups())))
    row('normal subgroups on ' + name, lambda: (as_sets(G.normal_subgroups()), all(H.ambient_group() == G for H in G.normal_subgroups())))
    row('cosets on ' + name, lambda: [as_sets(G.cosets(G.stabilizer(p), side=side)) for side in ('right', 'left')])
    row('Cayley graphs on ' + name, lambda: (G.cayley_graph(side='twosided').size(), G.cayley_graph(elements=[G.one(), G.gens()[0]]).size()))
for name, G, H in [('S4 by S([2,3,4])', S4, A), ('S([2,3,4]) by S3', A, S3), ('S([2,3,4]) by (2,3) in S4', A, S4.subgroup([(2,3)])), ('S3 by (2,3) in S([2,3,4])', S3, A.subgroup([(2,3)])),
                   ('S4 by (3,4) in S([2,3,4])', S4, A.subgroup([(3,4)])), ('S([2,3,4]) by (3,4) on [5,4,3]', A, E.subgroup([(3,4)])), ('S([3,1,2]) by S3', N, S3), ('S3 by (1,2) in S([3,1,2])', S3, N.subgroup([(1,2)])),
                   ('S([3,1,2]) by (1,2) in S3', N, S3.subgroup([(1,2)])), ('S3 by (1,2) in S([0,1,2])', S3, Z.subgroup([(1,2)])), ("S(['a','b','c']) by a group on ['a','b','c','d']", B, C)]:
    for side in ('right', 'left'):
        row('%s cosets of %s' % (side, name), lambda: as_sets(G.cosets(H, side=side)))
P = PermutationGroup([(2,3),(1,2)])
row('generators are sorted, and so are the labels of the Cayley graph', lambda: (P.gens(), P.cayley_graph(side='twosided').edge_label(P('(1,3)'), P('(1,3,2)'))))
def labelled(graph): return sorted('%s -> %s by %s, %s' % (u, v, l, type(l).__name__) for u, v, l in graph.edges(sort=False))
def named(types): return [t.replace('Integer', 'int') for t in types]
for name, G in [("['a','b','c']", B), ('[2,3,4]', A), ('[3,1,2]', N), ('[0,1,2]', Z), ('1, 2, 3', S3)]:
    d = list(G.domain()); s, t = G([(d[0],d[1])]), G([(d[1],d[2])])
    row('edges and labels of the two-sided Cayley graph on ' + name, lambda: named(labelled(G.cayley_graph(side='twosided'))))
    row('edges and labels of the Cayley graph on ' + name, lambda: named(labelled(G.cayley_graph())))
    row('edges and labels of the Cayley graph from the left on ' + name, lambda: named(labelled(G.cayley_graph(side='left'))))
    row('edges and labels between three elements on ' + name, lambda: named(labelled(G.cayley_graph(elements=[G.one(), s, t]))))
row('a generator given twice, two-sided', lambda: S3.cayley_graph(side='twosided', generators=[S3((1,2)), S3((1,2))]).size())
