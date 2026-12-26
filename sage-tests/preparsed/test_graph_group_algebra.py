# Generated from ../test_graph_group_algebra.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_4 = Integer(4); _sage_const_3 = Integer(3); _sage_const_5 = Integer(5); _sage_const_7 = Integer(7); _sage_const_9 = Integer(9); _sage_const_0 = Integer(0); _sage_const_1 = Integer(1)# The group algebra of the automorphism group of a graph: every element once in the basis.
for X in [graphs.CompleteGraph(_sage_const_4 ), graphs.CycleGraph(_sage_const_4 ), graphs.CompleteGraph(_sage_const_3 ), graphs.PathGraph(_sage_const_3 ), graphs.StarGraph(_sage_const_3 ), graphs.PetersenGraph(), Graph({'a': ['b'], 'c': ['d'], 'e': []}), Graph({_sage_const_5 : [_sage_const_7 ], _sage_const_9 : [_sage_const_7 ]}), Graph(_sage_const_3 ), graphs.CycleGraph(_sage_const_5 )]:
    A = X.automorphism_group().algebra(QQ); B = list(A.basis())
    print(A.dimension(), len(B), len({g for x in B for g in x.support()}), B[_sage_const_0 ] == A.one(), all(x*x.parent()(~list(x.support())[_sage_const_0 ]) == _sage_const_1  for x in B))
for X in [graphs.CycleGraph(_sage_const_4 ), graphs.PathGraph(_sage_const_3 ), Graph({'a': ['b'], 'c': ['d'], 'e': []}), graphs.CompleteGraph(_sage_const_3 )]:
    print(sorted(str(list(b.support())[_sage_const_0 ]) for b in X.automorphism_group().algebra(QQ).basis()))
print(list(graphs.PathGraph(_sage_const_3 ).automorphism_group().algebra(QQ).basis()))