# colouring a graph with parallel edges: they count once
def ok(G, c):
    return len(c), all(not (u in s and v in s) for s in c for u, v in G.edges(labels=False)), sorted(sum(map(list, c), [])) == sorted(G)
for V, E in [([0,1,2], [(0,1)]*3), ([0,1], [(0,1)]*2), ([0,1,2,3], [(0,1),(0,1),(1,2),(2,3),(2,3)]), ([0,1,2,3], [(0,1),(0,1),(0,2),(0,3)]), ([0,1,2,3], [(0,1)]*4 + [(2,3)]*2),
             ([0,1,2], [(0,1),(0,1),(1,2),(0,2)]), ([0,1,2,3,4], [(0,1),(0,1),(1,2),(2,3),(3,4),(4,0)]), ([0,1,2,3], [(0,1),(0,1),(1,2),(1,2),(2,3),(2,3),(3,0),(3,0)]), ([0,1,2,3], [])]:
    G = Graph([V, E], multiedges=True)
    print(ok(G, G.coloring()))
