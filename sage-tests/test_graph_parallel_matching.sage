# parallel edges in perfect matchings, spanning cycles and cliques
B = [([0,1,2], [(0,1)]*3), ([0,1], [(0,1)]*2), ([0,1], [(0,1)]), ([0,1,2,3], [(0,1),(0,1),(1,2),(2,3),(2,3)]), ([0,1,2,3], [(0,1),(0,1),(0,2),(0,3)]), ([0,1,2,3], [(0,1)]*4 + [(2,3)]*2),
     ([0,1,2], [(0,1),(0,1),(1,2),(0,2)]), ([0,1,2,3,4], [(0,1),(0,1),(1,2),(2,3),(3,4),(4,0)]), ([0,1,2,3], [(0,1),(0,1),(1,2),(1,2),(2,3),(2,3),(3,0),(3,0)]), ([0,1,2,3], [])]
for V, E in B:
    G = Graph([V, E], multiedges=True)
    print(G.has_perfect_matching(), G.is_hamiltonian() if len(V) == 2 else None, [[G.is_clique(S, induced=i) for i in (True, False)] for S in (None, [0, 1], [1, 2], [0], [])])
for V, E in [([0,1,2], [(0,0),(1,1),(2,2),(0,1),(1,2),(0,2),(0,2)]), ([0,1,2], [(0,0),(0,0),(0,1),(1,2),(0,2)]), ([0,1], [(0,0),(0,1),(0,1)])]:
    G = Graph([V, E], multiedges=True, loops=True)
    print(G.has_perfect_matching() if len(V) == 2 else None, [[G.is_clique(S, induced=i, loops=l) for i in (True, False) for l in (False, True)] for S in (None, [0, 1], [0])])
