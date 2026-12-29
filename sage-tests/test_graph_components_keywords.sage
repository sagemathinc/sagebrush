# connected_components(forbidden_vertices=...), its count and sizes (#26804)
for G in [graphs.PathGraph(7), graphs.PetersenGraph(), graphs.CycleGraph(6) + graphs.CompleteGraph(3), Graph(), DiGraph([(0,1),(2,1),(3,4)])]:
    print(G.connected_components(sort=True), G.connected_components_number(), G.number_of_connected_components(), G.connected_components_sizes())
G = graphs.PathGraph(7)
for F in [[3], [0, 6], [1, 3, 5], (2,), {4}, [], None]:
    print(sorted(sorted(c) for c in G.connected_components(sort=True, forbidden_vertices=F)))
    print(G.connected_components_number(forbidden_vertices=F), G.number_of_connected_components(forbidden_vertices=F), G.connected_components_sizes(forbidden_vertices=F))
