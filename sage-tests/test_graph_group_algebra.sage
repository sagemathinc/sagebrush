# The group algebra of the automorphism group of a graph: every element once in the basis.
for X in [graphs.CompleteGraph(4), graphs.CycleGraph(4), graphs.CompleteGraph(3), graphs.PathGraph(3), graphs.StarGraph(3), graphs.PetersenGraph(), Graph({'a': ['b'], 'c': ['d'], 'e': []}), Graph({5: [7], 9: [7]}), Graph(3), graphs.CycleGraph(5)]:
    A = X.automorphism_group().algebra(QQ); B = list(A.basis())
    print(A.dimension(), len(B), len({g for x in B for g in x.support()}), B[0] == A.one(), all(x*x.parent()(~list(x.support())[0]) == 1 for x in B))
for X in [graphs.CycleGraph(4), graphs.PathGraph(3), Graph({'a': ['b'], 'c': ['d'], 'e': []}), graphs.CompleteGraph(3)]:
    print(sorted(str(list(b.support())[0]) for b in X.automorphism_group().algebra(QQ).basis()))
print(list(graphs.PathGraph(3).automorphism_group().algebra(QQ).basis()))
