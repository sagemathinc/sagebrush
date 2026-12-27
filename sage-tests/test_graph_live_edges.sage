# The edges of a graph as they are now, cuts, positions, vertices named None and parallel edges, as in Sage 10.10.

def T(name, f):
    try:
        r = repr(f())
    except Exception as e:
        r = type(e).__name__
    print(name, '->', r)


def case():
    G=Graph([(0,1)])
    return (1,0) in G.edges(labels=False)
T('G=Graph([(0,1)]) ;; (1,0) in G.edges(labels=False)', case)

def case():
    G=Graph([(0,1)])
    return (1,0) in G.edges(sort=False,labels=False), (1,0,None) in G.edges(), (0,1) in G.edges(), (0,1,None) in G.edges(labels=False)
T('G=Graph([(0,1)]) ;; (1,0) in G.edges(sort=False,labels=False), (1,0,None) in G.edges(), (0,1) in G.edges(), (0,1,None) in G.edges(labels=False)', case)

def case():
    G=Graph(2)
    E=G.edges()
    I=G.edge_iterator()
    G.add_edge(0,1)
    return (list(E), list(I), len(E))
T('G=Graph(2); E=G.edges(); I=G.edge_iterator(); G.add_edge(0,1) ;; (list(E), list(I), len(E))', case)

def case():
    G=Graph(4)
    G.add_edge(0,1)
    return G.edge_connectivity(vertices=True)
T('G=Graph(4); G.add_edge(0,1) ;; G.edge_connectivity(vertices=True)', case)

def case():
    G=Graph(1)
    G.set_pos({0:(1,2,3)},dim=3)
    return G.subgraph().get_pos(dim=3)
T('G=Graph(1); G.set_pos({0:(1,2,3)},dim=3) ;; G.subgraph().get_pos(dim=3)', case)

def case():
    G=Graph(1)
    G.relabel({0:None})
    return G.is_vertex_transitive(), G.subgraph_search(Graph(1)) is None
T('G=Graph(1); G.relabel({0:None}) ;; G.is_vertex_transitive(), G.subgraph_search(Graph(1)) is None', case)

def case():
    return Graph(1,immutable=True).subgraph([1]).order()
T('Graph(1,immutable=True).subgraph([1]).order()', case)

def case():
    return Graph([[0,0],lambda u,v:True],loops=False).size()
T('Graph([[0,0],lambda u,v:True],loops=False).size()', case)

def case():
    M=Graph([(0,1),(0,1)],multiedges=True)
    return M.girth()
T('M=Graph([(0,1),(0,1)],multiedges=True) ;; M.girth()', case)

def case():
    M=Graph([(0,1),(0,1)],multiedges=True)
    return M.edge_connectivity()
T('M=Graph([(0,1),(0,1)],multiedges=True) ;; M.edge_connectivity()', case)

def case():
    M=Graph([(0,1),(0,1)],multiedges=True)
    return M.matching(value_only=True)
T('M=Graph([(0,1),(0,1)],multiedges=True) ;; M.matching(value_only=True)', case)

def case():
    M=Graph([(0,1),(0,1)],multiedges=True)
    return M.automorphism_group().order()
T('M=Graph([(0,1),(0,1)],multiedges=True) ;; M.automorphism_group().order()', case)

def case():
    return Graph([(0,2),(1,2)]).connected_components(sort=False)
T('Graph([(0,2),(1,2)]).connected_components(sort=False)', case)

def case():
    G=graphs.PathGraph(3)
    E=G.edges()
    return E+[1]
T('G=graphs.PathGraph(3); E=G.edges() ;; E+[1]', case)

def case():
    G=graphs.PathGraph(3)
    E=G.edges()
    return [1]+E
T('G=graphs.PathGraph(3); E=G.edges() ;; [1]+E', case)

def case():
    G=graphs.PathGraph(3)
    E=G.edges()
    return type(E+E).__name__, len(E+E)
T('G=graphs.PathGraph(3); E=G.edges() ;; type(E+E).__name__, len(E+E)', case)

def case():
    G=graphs.PathGraph(3)
    E=G.edges()
    return E*2
T('G=graphs.PathGraph(3); E=G.edges() ;; E*2', case)

def case():
    G=graphs.PathGraph(3)
    E=G.edges()
    return 2*E
T('G=graphs.PathGraph(3); E=G.edges() ;; 2*E', case)

def case():
    G=graphs.PathGraph(3)
    E=G.edges()
    return E[0], E[-1], E[0:1], E[::-1]
T('G=graphs.PathGraph(3); E=G.edges() ;; E[0], E[-1], E[0:1], E[::-1]', case)

def case():
    G=graphs.PathGraph(3)
    E=G.edges()
    return E[5]
T('G=graphs.PathGraph(3); E=G.edges() ;; E[5]', case)

def case():
    G=graphs.PathGraph(3)
    E=G.edges()
    return list(reversed(E))
T('G=graphs.PathGraph(3); E=G.edges() ;; list(reversed(E))', case)

def case():
    G=graphs.PathGraph(3)
    E=G.edges()
    return bool(E), bool(Graph(2).edges())
T('G=graphs.PathGraph(3); E=G.edges() ;; bool(E), bool(Graph(2).edges())', case)

def case():
    G=graphs.PathGraph(3)
    E=G.edges()
    return hash(E)==hash(E)
T('G=graphs.PathGraph(3); E=G.edges() ;; hash(E)==hash(E)', case)

def case():
    G=graphs.PathGraph(3)
    E=G.edges()
    return [0,1] in G.edges(labels=False), [1,0,None] in E, 5 in E, (0,) in E, "ab" in E
T('G=graphs.PathGraph(3); E=G.edges() ;; [0,1] in G.edges(labels=False), [1,0,None] in E, 5 in E, (0,) in E, "ab" in E', case)

def case():
    G=Graph([(0,1,'a')])
    return (1,0,'a') in G.edges(), (1,0,'b') in G.edges(), (1,0,None) in G.edges(), (0,1) in G.edges()
T("G=Graph([(0,1,'a')]) ;; (1,0,'a') in G.edges(), (1,0,'b') in G.edges(), (1,0,None) in G.edges(), (0,1) in G.edges()", case)

def case():
    G=graphs.PathGraph(4)
    return (1,0) in G.edges(vertices=[0],labels=False), (2,1) in G.edges(vertices=[0],labels=False), (0,1) in G.edges(vertices=[1],labels=False)
T('G=graphs.PathGraph(4) ;; (1,0) in G.edges(vertices=[0],labels=False), (2,1) in G.edges(vertices=[0],labels=False), (0,1) in G.edges(vertices=[1],labels=False)', case)

def case():
    G=Graph([(0,1,'a'),(0,1,'b')],multiedges=True)
    return (1,0,'a') in G.edges(), (1,0) in G.edges(labels=False), (1,0,'c') in G.edges()
T("G=Graph([(0,1,'a'),(0,1,'b')],multiedges=True) ;; (1,0,'a') in G.edges(), (1,0) in G.edges(labels=False), (1,0,'c') in G.edges()", case)

def case():
    G=Graph([(0,1)])
    return (7,8) in G.edges(labels=False)
T('G=Graph([(0,1)]) ;; (7,8) in G.edges(labels=False)', case)

def case():
    G=Graph([(0,1)])
    E=G.edges(sort=True)
    G.add_edge(0,5)
    G.add_edge(0,3)
    return list(E), E
T('G=Graph([(0,1)]); E=G.edges(sort=True); G.add_edge(0,5); G.add_edge(0,3) ;; list(E), E', case)

def case():
    G=Graph([(0,1)])
    E=G.edges(vertices=[0])
    G.add_edge(0,5)
    G.add_edge(3,4)
    G.delete_edge(0,1)
    return list(E)
T('G=Graph([(0,1)]); E=G.edges(vertices=[0]); G.add_edge(0,5); G.add_edge(3,4); G.delete_edge(0,1) ;; list(E)', case)

def case():
    G=Graph([(0,1)])
    E=G.edges()
    G.relabel({0:7})
    return list(E)
T('G=Graph([(0,1)]); E=G.edges(); G.relabel({0:7}) ;; list(E)', case)

def case():
    G=Graph([(0,1)])
    E=G.edges()
    G.set_edge_label(0,1,'x')
    return list(E)
T("G=Graph([(0,1)]); E=G.edges(); G.set_edge_label(0,1,'x') ;; list(E)", case)

def case():
    G=Graph([(0,1)])
    E=G.edges(labels=False)
    G.delete_vertex(0)
    return list(E), len(E), E
T('G=Graph([(0,1)]); E=G.edges(labels=False); G.delete_vertex(0) ;; list(E), len(E), E', case)

def case():
    G=Graph([(0,1)])
    E=G.edges()
    H=G.copy()
    H.add_edge(3,4)
    return list(E)
T('G=Graph([(0,1)]); E=G.edges(); H=G.copy(); H.add_edge(3,4) ;; list(E)', case)

def case():
    G=Graph([(0,1),(1,2)])
    E=G.edges()
    G.weighted(True)
    return list(E)
T('G=Graph([(0,1),(1,2)]); E=G.edges(); G.weighted(True) ;; list(E)', case)

def case():
    G=graphs.PathGraph(3)
    E=G.edges()
    return Graph(E).size(), Graph([[0,1,2],E]).size(), set(E)=={(0,1,None),(1,2,None)}, len(E), max(E)
T('G=graphs.PathGraph(3); E=G.edges() ;; Graph(E).size(), Graph([[0,1,2],E]).size(), set(E)=={(0,1,None),(1,2,None)}, len(E), max(E)', case)

def case():
    G=graphs.PathGraph(3)
    I=G.edge_iterator()
    return next(I), list(I), list(I)
T('G=graphs.PathGraph(3); I=G.edge_iterator() ;; next(I), list(I), list(I)', case)

def case():
    M=Graph([(0,1),(0,1)],multiedges=True)
    return M.girth(certificate=True)
T('M=Graph([(0,1),(0,1)],multiedges=True) ;; M.girth(certificate=True)', case)

def case():
    M=Graph([(5,3),(5,3),(1,2),(2,3),(1,3)],multiedges=True)
    return M.girth(certificate=True), M.girth()
T('M=Graph([(5,3),(5,3),(1,2),(2,3),(1,3)],multiedges=True) ;; M.girth(certificate=True), M.girth()', case)

def case():
    M=Graph([(0,1),(0,1),(2,2)],multiedges=True,loops=True)
    return M.girth(certificate=True), M.girth()
T('M=Graph([(0,1),(0,1),(2,2)],multiedges=True,loops=True) ;; M.girth(certificate=True), M.girth()', case)

def case():
    M=Graph([(0,1,'a'),(0,1,'b')],multiedges=True)
    return M.edge_connectivity(value_only=False)
T("M=Graph([(0,1,'a'),(0,1,'b')],multiedges=True) ;; M.edge_connectivity(value_only=False)", case)

def case():
    M=Graph([(0,1,'a'),(0,1,'b')],multiedges=True)
    return M.edge_connectivity(vertices=True)
T("M=Graph([(0,1,'a'),(0,1,'b')],multiedges=True) ;; M.edge_connectivity(vertices=True)", case)

def case():
    M=Graph([(0,1),(0,1),(1,2),(1,2),(0,2)],multiedges=True)
    return M.edge_connectivity(vertices=True), M.edge_connectivity()
T('M=Graph([(0,1),(0,1),(1,2),(1,2),(0,2)],multiedges=True) ;; M.edge_connectivity(vertices=True), M.edge_connectivity()', case)

def case():
    M=Graph([(0,1),(0,1),(1,2),(1,2),(1,2),(3,2)],multiedges=True)
    return M.edge_connectivity(vertices=True), M.edge_connectivity()
T('M=Graph([(0,1),(0,1),(1,2),(1,2),(1,2),(3,2)],multiedges=True) ;; M.edge_connectivity(vertices=True), M.edge_connectivity()', case)

def case():
    M=Graph([(0,1),(0,1),(1,2),(1,2),(1,2)],multiedges=True)
    return M.edge_connectivity(vertices=True), M.edge_connectivity()
T('M=Graph([(0,1),(0,1),(1,2),(1,2),(1,2)],multiedges=True) ;; M.edge_connectivity(vertices=True), M.edge_connectivity()', case)

def case():
    M=Graph([(0,1),(0,1),(1,2),(1,2),(1,2),(0,0),(1,1)],multiedges=True,loops=True)
    return M.edge_connectivity()
T('M=Graph([(0,1),(0,1),(1,2),(1,2),(1,2),(0,0),(1,1)],multiedges=True,loops=True) ;; M.edge_connectivity()', case)

def case():
    M=Graph([(0,1,'a'),(0,1,'b')],multiedges=True)
    return M.matching()
T("M=Graph([(0,1,'a'),(0,1,'b')],multiedges=True) ;; M.matching()", case)

def case():
    M=Graph([(0,1,'a'),(0,1,'b'),(1,2,'c'),(2,3,'d'),(2,3,'e')],multiedges=True)
    return M.matching(), M.matching(value_only=True)
T("M=Graph([(0,1,'a'),(0,1,'b'),(1,2,'c'),(2,3,'d'),(2,3,'e')],multiedges=True) ;; M.matching(), M.matching(value_only=True)", case)

def case():
    M=Graph([(0,1),(0,1),(1,2)],multiedges=True)
    return M.automorphism_group().order(), M.is_vertex_transitive()
T('M=Graph([(0,1),(0,1),(1,2)],multiedges=True) ;; M.automorphism_group().order(), M.is_vertex_transitive()', case)

def case():
    M=Graph([(0,1),(0,1),(1,2),(2,3),(2,3),(3,0)],multiedges=True)
    return M.automorphism_group().order(), M.is_vertex_transitive()
T('M=Graph([(0,1),(0,1),(1,2),(2,3),(2,3),(3,0)],multiedges=True) ;; M.automorphism_group().order(), M.is_vertex_transitive()', case)

def case():
    M=Graph([(0,1),(0,1),(1,2),(2,3),(3,0)],multiedges=True)
    return M.automorphism_group().order(), M.is_vertex_transitive()
T('M=Graph([(0,1),(0,1),(1,2),(2,3),(3,0)],multiedges=True) ;; M.automorphism_group().order(), M.is_vertex_transitive()', case)

def case():
    M=Graph([(0,1),(0,1)],multiedges=True)
    return M.is_vertex_transitive()
T('M=Graph([(0,1),(0,1)],multiedges=True) ;; M.is_vertex_transitive()', case)

def case():
    M=Graph([(0,1,'a'),(0,1,'b'),(1,2,'a'),(1,2,'c')],multiedges=True)
    return M.automorphism_group(edge_labels=True).order()
T("M=Graph([(0,1,'a'),(0,1,'b'),(1,2,'a'),(1,2,'c')],multiedges=True) ;; M.automorphism_group(edge_labels=True).order()", case)

def case():
    M=Graph([(0,1,'a'),(0,1,'b'),(1,2,'b'),(1,2,'a')],multiedges=True)
    return M.automorphism_group(edge_labels=True).order()
T("M=Graph([(0,1,'a'),(0,1,'b'),(1,2,'b'),(1,2,'a')],multiedges=True) ;; M.automorphism_group(edge_labels=True).order()", case)

def case():
    M=Graph([(0,1,'a'),(0,1,'b')],multiedges=True)
    return M.min_spanning_tree()
T("M=Graph([(0,1,'a'),(0,1,'b')],multiedges=True) ;; M.min_spanning_tree()", case)

def case():
    M=Graph([(0,1),(0,1)],multiedges=True)
    return M.is_forest(), M.is_tree()
T('M=Graph([(0,1),(0,1)],multiedges=True) ;; M.is_forest(), M.is_tree()', case)

def case():
    M=Graph([(0,1),(0,1)],multiedges=True)
    return M.is_forest(certificate=True)
T('M=Graph([(0,1),(0,1)],multiedges=True) ;; M.is_forest(certificate=True)', case)

def case():
    M=Graph([(0,1),(0,1)],multiedges=True)
    return M.is_forest(certificate=True,output='edge')
T("M=Graph([(0,1),(0,1)],multiedges=True) ;; M.is_forest(certificate=True,output='edge')", case)

def case():
    M=Graph([(0,1),(0,1)],multiedges=True)
    return M.is_planar()
T('M=Graph([(0,1),(0,1)],multiedges=True) ;; M.is_planar()', case)

def case():
    M=Graph([(0,1),(0,1)],multiedges=True)
    return M.is_bipartite(certificate=True)
T('M=Graph([(0,1),(0,1)],multiedges=True) ;; M.is_bipartite(certificate=True)', case)

def case():
    M=Graph([(0,1),(0,1)],multiedges=True)
    return M.is_eulerian(), M.is_cycle(), M.is_hamiltonian()
T('M=Graph([(0,1),(0,1)],multiedges=True) ;; M.is_eulerian(), M.is_cycle(), M.is_hamiltonian()', case)

def case():
    M=Graph([(0,1),(0,1)],multiedges=True)
    return M.vertex_connectivity(), M.diameter(), M.coloring()
T('M=Graph([(0,1),(0,1)],multiedges=True) ;; M.vertex_connectivity(), M.diameter(), M.coloring()', case)

def case():
    M=Graph([(0,1)],multiedges=True)
    return M.coloring()
T('M=Graph([(0,1)],multiedges=True) ;; M.coloring()', case)

def case():
    M=Graph([(0,1)],multiedges=True)
    return M.clique_number()
T('M=Graph([(0,1)],multiedges=True) ;; M.clique_number()', case)

def case():
    M=Graph([(0,1),(1,2),(2,0)],multiedges=True)
    return M.is_hamiltonian()
T('M=Graph([(0,1),(1,2),(2,0)],multiedges=True) ;; M.is_hamiltonian()', case)

def case():
    M=Graph([(0,1),(1,2),(2,0)],multiedges=True)
    return M.hamiltonian_cycle()
T('M=Graph([(0,1),(1,2),(2,0)],multiedges=True) ;; M.hamiltonian_cycle()', case)

def case():
    M=Graph(2)
    return M.is_hamiltonian()
T('M=Graph(2) ;; M.is_hamiltonian()', case)

def case():
    M=Graph(0,multiedges=True)
    return M.chromatic_number()
T('M=Graph(0,multiedges=True) ;; M.chromatic_number()', case)

def case():
    M=Graph([(0,1)],multiedges=True)
    return M.chromatic_number(algorithm='MILP')
T("M=Graph([(0,1)],multiedges=True) ;; M.chromatic_number(algorithm='MILP')", case)

def case():
    M=Graph([(0,0)],loops=True)
    return M.chromatic_number()
T('M=Graph([(0,0)],loops=True) ;; M.chromatic_number()', case)

def case():
    G=Graph(4)
    return G.edge_connectivity(vertices=True), G.edge_connectivity(value_only=False)
T('G=Graph(4) ;; G.edge_connectivity(vertices=True), G.edge_connectivity(value_only=False)', case)

def case():
    G=Graph([(0,1),(2,3)])
    return G.edge_connectivity(vertices=True)
T('G=Graph([(0,1),(2,3)]) ;; G.edge_connectivity(vertices=True)', case)

def case():
    G=Graph([(0,1),(2,3),(4,5)])
    return G.edge_connectivity(vertices=True)
T('G=Graph([(0,1),(2,3),(4,5)]) ;; G.edge_connectivity(vertices=True)', case)

def case():
    G=Graph([(3,1),(2,0)])
    return G.edge_connectivity(vertices=True), G.edge_connectivity(value_only=False)
T('G=Graph([(3,1),(2,0)]) ;; G.edge_connectivity(vertices=True), G.edge_connectivity(value_only=False)', case)

def case():
    G=Graph([(0,1),(1,2),(2,0),(2,3)])
    return G.edge_connectivity(vertices=True)
T('G=Graph([(0,1),(1,2),(2,0),(2,3)]) ;; G.edge_connectivity(vertices=True)', case)

def case():
    G=Graph(1)
    return G.edge_connectivity(vertices=True)
T('G=Graph(1) ;; G.edge_connectivity(vertices=True)', case)

def case():
    G=Graph(2)
    return G.edge_connectivity(vertices=True)
T('G=Graph(2) ;; G.edge_connectivity(vertices=True)', case)

def case():
    G=Graph(0)
    return G.edge_connectivity(vertices=True)
T('G=Graph(0) ;; G.edge_connectivity(vertices=True)', case)

def case():
    G=Graph([(0,1)])
    return G.edge_connectivity(vertices=True)
T('G=Graph([(0,1)]) ;; G.edge_connectivity(vertices=True)', case)

def case():
    G=Graph(1,immutable=True)
    return G.subgraph([1])
T('G=Graph(1,immutable=True) ;; G.subgraph([1])', case)

def case():
    G=Graph(2,immutable=True)
    return G.subgraph([0,1,5])
T('G=Graph(2,immutable=True) ;; G.subgraph([0,1,5])', case)

def case():
    G=Graph(2)
    return G.subgraph([0,1,5]).order()
T('G=Graph(2) ;; G.subgraph([0,1,5]).order()', case)

def case():
    G=Graph(2)
    return G.subgraph([5]).order(), G.subgraph(5)
T('G=Graph(2) ;; G.subgraph([5]).order(), G.subgraph(5)', case)

def case():
    G=Graph(2,immutable=True)
    return G.subgraph(5)
T('G=Graph(2,immutable=True) ;; G.subgraph(5)', case)

def case():
    G=graphs.PathGraph(3)
    G.set_pos({0:(1,2,3),1:(0,0,0),2:(3,3,3)},dim=3)
    return G.subgraph([0,1]).get_pos(dim=3), G.subgraph([0,1],edges=[]).get_pos(dim=3)
T('G=graphs.PathGraph(3); G.set_pos({0:(1,2,3),1:(0,0,0),2:(3,3,3)},dim=3) ;; G.subgraph([0,1]).get_pos(dim=3), G.subgraph([0,1],edges=[]).get_pos(dim=3)', case)

def case():
    G=graphs.PathGraph(3)
    G.set_pos({0:(1,2,3),1:(0,0,0),2:(3,3,3)},dim=3)
    G.subgraph([0,2],inplace=True)
    return G.get_pos(dim=3)
T('G=graphs.PathGraph(3); G.set_pos({0:(1,2,3),1:(0,0,0),2:(3,3,3)},dim=3); G.subgraph([0,2],inplace=True) ;; G.get_pos(dim=3)', case)

def case():
    return Graph([[0,0],lambda u,v:False],loops=False).size()
T('Graph([[0,0],lambda u,v:False],loops=False).size()', case)

def case():
    return Graph([[0,0],lambda u,v:False]).order()
T('Graph([[0,0],lambda u,v:False]).order()', case)

def case():
    return Graph([[0,0],lambda u,v:True]).size()
T('Graph([[0,0],lambda u,v:True]).size()', case)

def case():
    return Graph([[0,0,1],lambda u,v:u!=v]).edges()
T('Graph([[0,0,1],lambda u,v:u!=v]).edges()', case)

def case():
    return Graph([[0,0,1],lambda u,v:u!=v],loops=False).edges()
T('Graph([[0,0,1],lambda u,v:u!=v],loops=False).edges()', case)

def case():
    return Graph([[0,0,1],lambda u,v:u!=v],multiedges=False).edges()
T('Graph([[0,0,1],lambda u,v:u!=v],multiedges=False).edges()', case)

def case():
    return DiGraph([[0,0,1],lambda u,v:u!=v]).edges()
T('DiGraph([[0,0,1],lambda u,v:u!=v]).edges()', case)

def case():
    return DiGraph([[0,0],lambda u,v:True],loops=False).size()
T('DiGraph([[0,0],lambda u,v:True],loops=False).size()', case)

def case():
    G=Graph([(None,1),(1,2)])
    return G.order()
T('G=Graph([(None,1),(1,2)]) ;; G.order()', case)

def case():
    G=graphs.CycleGraph(4)
    G.relabel({1:None})
    return list(G.breadth_first_search(None)), G.has_edge(0,None), G.has_edge(None,2), G.is_isomorphic(graphs.CycleGraph(4)), G.independent_set(value_only=True)
T('G=graphs.CycleGraph(4); G.relabel({1:None}) ;; list(G.breadth_first_search(None)), G.has_edge(0,None), G.has_edge(None,2), G.is_isomorphic(graphs.CycleGraph(4)), G.independent_set(value_only=True)', case)

def case():
    G=Graph([(1, 2), (0, 1), (2, 3)])
    return G.connected_components(sort=False)
T('G=Graph([(1, 2), (0, 1), (2, 3)]) ;; G.connected_components(sort=False)', case)

def case():
    G=DiGraph([(1, 2), (0, 1), (2, 3)])
    return G.connected_components(sort=False)
T('G=DiGraph([(1, 2), (0, 1), (2, 3)]) ;; G.connected_components(sort=False)', case)

def case():
    G=Graph([(3, 2), (3, 0), (0, 1)])
    return G.connected_components(sort=False)
T('G=Graph([(3, 2), (3, 0), (0, 1)]) ;; G.connected_components(sort=False)', case)

def case():
    G=DiGraph([(3, 2), (3, 0), (0, 1)])
    return G.connected_components(sort=False)
T('G=DiGraph([(3, 2), (3, 0), (0, 1)]) ;; G.connected_components(sort=False)', case)

def case():
    G=Graph([(3, 2), (1, 3), (1, 4), (0, 1)])
    return G.connected_components(sort=False)
T('G=Graph([(3, 2), (1, 3), (1, 4), (0, 1)]) ;; G.connected_components(sort=False)', case)

def case():
    G=DiGraph([(3, 2), (1, 3), (1, 4), (0, 1)])
    return G.connected_components(sort=False)
T('G=DiGraph([(3, 2), (1, 3), (1, 4), (0, 1)]) ;; G.connected_components(sort=False)', case)

def case():
    G=Graph([(1, 2), (1, 4), (3, 2), (0, 2)])
    return G.connected_components(sort=False)
T('G=Graph([(1, 2), (1, 4), (3, 2), (0, 2)]) ;; G.connected_components(sort=False)', case)

def case():
    G=DiGraph([(1, 2), (1, 4), (3, 2), (0, 2)])
    return G.connected_components(sort=False)
T('G=DiGraph([(1, 2), (1, 4), (3, 2), (0, 2)]) ;; G.connected_components(sort=False)', case)

def case():
    G=Graph([(4, 5), (0, 4), (2, 5), (3, 2), (2, 0)])
    return G.connected_components(sort=False)
T('G=Graph([(4, 5), (0, 4), (2, 5), (3, 2), (2, 0)]) ;; G.connected_components(sort=False)', case)

def case():
    G=DiGraph([(4, 5), (0, 4), (2, 5), (3, 2), (2, 0)])
    return G.connected_components(sort=False)
T('G=DiGraph([(4, 5), (0, 4), (2, 5), (3, 2), (2, 0)]) ;; G.connected_components(sort=False)', case)

def case():
    G=Graph([(4, 3), (0, 2), (3, 0), (4, 0), (2, 3)])
    return G.connected_components(sort=False)
T('G=Graph([(4, 3), (0, 2), (3, 0), (4, 0), (2, 3)]) ;; G.connected_components(sort=False)', case)

def case():
    G=DiGraph([(4, 3), (0, 2), (3, 0), (4, 0), (2, 3)])
    return G.connected_components(sort=False)
T('G=DiGraph([(4, 3), (0, 2), (3, 0), (4, 0), (2, 3)]) ;; G.connected_components(sort=False)', case)

def case():
    G=Graph([(0, 1), (3, 2), (4, 2), (1, 2), (2, 0), (4, 1), (3, 0)])
    return G.connected_components(sort=False)
T('G=Graph([(0, 1), (3, 2), (4, 2), (1, 2), (2, 0), (4, 1), (3, 0)]) ;; G.connected_components(sort=False)', case)

def case():
    G=DiGraph([(0, 1), (3, 2), (4, 2), (1, 2), (2, 0), (4, 1), (3, 0)])
    return G.connected_components(sort=False)
T('G=DiGraph([(0, 1), (3, 2), (4, 2), (1, 2), (2, 0), (4, 1), (3, 0)]) ;; G.connected_components(sort=False)', case)

def case():
    G=Graph([(2, 1), (3, 1), (5, 2), (5, 4), (5, 0), (0, 2), (0, 1)])
    return G.connected_components(sort=False)
T('G=Graph([(2, 1), (3, 1), (5, 2), (5, 4), (5, 0), (0, 2), (0, 1)]) ;; G.connected_components(sort=False)', case)

def case():
    G=DiGraph([(2, 1), (3, 1), (5, 2), (5, 4), (5, 0), (0, 2), (0, 1)])
    return G.connected_components(sort=False)
T('G=DiGraph([(2, 1), (3, 1), (5, 2), (5, 4), (5, 0), (0, 2), (0, 1)]) ;; G.connected_components(sort=False)', case)

def case():
    G=Graph([(2, 6), (3, 1), (3, 5), (0, 5), (5, 4), (0, 3)])
    return G.connected_components(sort=False)
T('G=Graph([(2, 6), (3, 1), (3, 5), (0, 5), (5, 4), (0, 3)]) ;; G.connected_components(sort=False)', case)

def case():
    G=DiGraph([(2, 6), (3, 1), (3, 5), (0, 5), (5, 4), (0, 3)])
    return G.connected_components(sort=False)
T('G=DiGraph([(2, 6), (3, 1), (3, 5), (0, 5), (5, 4), (0, 3)]) ;; G.connected_components(sort=False)', case)

def case():
    G=Graph([(0, 1), (3, 4), (6, 3), (5, 3), (3, 2), (2, 1)])
    return G.connected_components(sort=False)
T('G=Graph([(0, 1), (3, 4), (6, 3), (5, 3), (3, 2), (2, 1)]) ;; G.connected_components(sort=False)', case)

def case():
    G=DiGraph([(0, 1), (3, 4), (6, 3), (5, 3), (3, 2), (2, 1)])
    return G.connected_components(sort=False)
T('G=DiGraph([(0, 1), (3, 4), (6, 3), (5, 3), (3, 2), (2, 1)]) ;; G.connected_components(sort=False)', case)

def case():
    G=Graph([(1, 3), (7, 6), (6, 1), (5, 0), (4, 7), (5, 1), (2, 5), (4, 3), (7, 2)])
    return G.connected_components(sort=False)
T('G=Graph([(1, 3), (7, 6), (6, 1), (5, 0), (4, 7), (5, 1), (2, 5), (4, 3), (7, 2)]) ;; G.connected_components(sort=False)', case)

def case():
    G=DiGraph([(1, 3), (7, 6), (6, 1), (5, 0), (4, 7), (5, 1), (2, 5), (4, 3), (7, 2)])
    return G.connected_components(sort=False)
T('G=DiGraph([(1, 3), (7, 6), (6, 1), (5, 0), (4, 7), (5, 1), (2, 5), (4, 3), (7, 2)]) ;; G.connected_components(sort=False)', case)

def case():
    G=Graph([(6, 2), (0, 3), (4, 5), (7, 2), (5, 2), (4, 3), (4, 2), (4, 6), (5, 7)])
    return G.connected_components(sort=False)
T('G=Graph([(6, 2), (0, 3), (4, 5), (7, 2), (5, 2), (4, 3), (4, 2), (4, 6), (5, 7)]) ;; G.connected_components(sort=False)', case)

def case():
    G=DiGraph([(6, 2), (0, 3), (4, 5), (7, 2), (5, 2), (4, 3), (4, 2), (4, 6), (5, 7)])
    return G.connected_components(sort=False)
T('G=DiGraph([(6, 2), (0, 3), (4, 5), (7, 2), (5, 2), (4, 3), (4, 2), (4, 6), (5, 7)]) ;; G.connected_components(sort=False)', case)

def case():
    G=Graph([(2, 6), (2, 0), (1, 6), (2, 7), (4, 8), (0, 3), (2, 3)])
    return G.connected_components(sort=False)
T('G=Graph([(2, 6), (2, 0), (1, 6), (2, 7), (4, 8), (0, 3), (2, 3)]) ;; G.connected_components(sort=False)', case)

def case():
    G=DiGraph([(2, 6), (2, 0), (1, 6), (2, 7), (4, 8), (0, 3), (2, 3)])
    return G.connected_components(sort=False)
T('G=DiGraph([(2, 6), (2, 0), (1, 6), (2, 7), (4, 8), (0, 3), (2, 3)]) ;; G.connected_components(sort=False)', case)

def case():
    G=Graph([(1, 3), (5, 2), (7, 3), (3, 5), (5, 6), (6, 7), (8, 0)])
    return G.connected_components(sort=False)
T('G=Graph([(1, 3), (5, 2), (7, 3), (3, 5), (5, 6), (6, 7), (8, 0)]) ;; G.connected_components(sort=False)', case)

def case():
    G=DiGraph([(1, 3), (5, 2), (7, 3), (3, 5), (5, 6), (6, 7), (8, 0)])
    return G.connected_components(sort=False)
T('G=DiGraph([(1, 3), (5, 2), (7, 3), (3, 5), (5, 6), (6, 7), (8, 0)]) ;; G.connected_components(sort=False)', case)

def case():
    G=Graph([(8, 9), (9, 4), (1, 4), (8, 5), (5, 7), (3, 2), (0, 8), (5, 2), (9, 7), (2, 9), (5, 4), (6, 9)])
    return G.connected_components(sort=False)
T('G=Graph([(8, 9), (9, 4), (1, 4), (8, 5), (5, 7), (3, 2), (0, 8), (5, 2), (9, 7), (2, 9), (5, 4), (6, 9)]) ;; G.connected_components(sort=False)', case)

def case():
    G=DiGraph([(8, 9), (9, 4), (1, 4), (8, 5), (5, 7), (3, 2), (0, 8), (5, 2), (9, 7), (2, 9), (5, 4), (6, 9)])
    return G.connected_components(sort=False)
T('G=DiGraph([(8, 9), (9, 4), (1, 4), (8, 5), (5, 7), (3, 2), (0, 8), (5, 2), (9, 7), (2, 9), (5, 4), (6, 9)]) ;; G.connected_components(sort=False)', case)

def case():
    G=Graph([(7, 8), (1, 7), (4, 7), (0, 2), (3, 7), (6, 9), (3, 4), (2, 4), (0, 5), (4, 6), (7, 0), (6, 0)])
    return G.connected_components(sort=False)
T('G=Graph([(7, 8), (1, 7), (4, 7), (0, 2), (3, 7), (6, 9), (3, 4), (2, 4), (0, 5), (4, 6), (7, 0), (6, 0)]) ;; G.connected_components(sort=False)', case)

def case():
    G=DiGraph([(7, 8), (1, 7), (4, 7), (0, 2), (3, 7), (6, 9), (3, 4), (2, 4), (0, 5), (4, 6), (7, 0), (6, 0)])
    return G.connected_components(sort=False)
T('G=DiGraph([(7, 8), (1, 7), (4, 7), (0, 2), (3, 7), (6, 9), (3, 4), (2, 4), (0, 5), (4, 6), (7, 0), (6, 0)]) ;; G.connected_components(sort=False)', case)

def case():
    G=Graph([(4, 9), (7, 5), (9, 7), (4, 7), (8, 5), (0, 2), (8, 0), (5, 2), (8, 1)])
    return G.connected_components(sort=False)
T('G=Graph([(4, 9), (7, 5), (9, 7), (4, 7), (8, 5), (0, 2), (8, 0), (5, 2), (8, 1)]) ;; G.connected_components(sort=False)', case)

def case():
    G=DiGraph([(4, 9), (7, 5), (9, 7), (4, 7), (8, 5), (0, 2), (8, 0), (5, 2), (8, 1)])
    return G.connected_components(sort=False)
T('G=DiGraph([(4, 9), (7, 5), (9, 7), (4, 7), (8, 5), (0, 2), (8, 0), (5, 2), (8, 1)]) ;; G.connected_components(sort=False)', case)

def case():
    G=Graph([(0, 6), (7, 8), (4, 7), (1, 4), (6, 3), (7, 5), (2, 9), (6, 7), (9, 4)])
    return G.connected_components(sort=False)
T('G=Graph([(0, 6), (7, 8), (4, 7), (1, 4), (6, 3), (7, 5), (2, 9), (6, 7), (9, 4)]) ;; G.connected_components(sort=False)', case)

def case():
    G=DiGraph([(0, 6), (7, 8), (4, 7), (1, 4), (6, 3), (7, 5), (2, 9), (6, 7), (9, 4)])
    return G.connected_components(sort=False)
T('G=DiGraph([(0, 6), (7, 8), (4, 7), (1, 4), (6, 3), (7, 5), (2, 9), (6, 7), (9, 4)]) ;; G.connected_components(sort=False)', case)

def case():
    G=graphs.StarGraph(5)
    return G.connected_components(sort=False)
T('G=graphs.StarGraph(5) ;; G.connected_components(sort=False)', case)

def case():
    G=graphs.PetersenGraph()
    return G.connected_components(sort=False)
T('G=graphs.PetersenGraph() ;; G.connected_components(sort=False)', case)

def case():
    G=Graph([(3,1),(2,0)])
    return G.connected_components(sort=False), G.connected_components()
T('G=Graph([(3,1),(2,0)]) ;; G.connected_components(sort=False), G.connected_components()', case)

def case():
    G=Graph([('b','a'),('d','c'),('a','d'),('x','y')])
    return G.connected_components(sort=False), G.connected_components()
T("G=Graph([('b','a'),('d','c'),('a','d'),('x','y')]) ;; G.connected_components(sort=False), G.connected_components()", case)

def case():
    G=Graph([(5,4),(3,2),(1,0)],immutable=True)
    return G.connected_components(sort=False), G.edge_connectivity(vertices=True)
T('G=Graph([(5,4),(3,2),(1,0)],immutable=True) ;; G.connected_components(sort=False), G.edge_connectivity(vertices=True)', case)

def case():
    G=Graph([(5,4),(3,2),(1,0),(0,7)])
    return G.connected_components(sort=False), G.edge_connectivity(vertices=True)
T('G=Graph([(5,4),(3,2),(1,0),(0,7)]) ;; G.connected_components(sort=False), G.edge_connectivity(vertices=True)', case)

def case():
    G=Graph([(0,1,'a'),(0,1,'b')],multiedges=True)
    return G.is_forest(certificate=True,output='edge'), G.edges()
T("G=Graph([(0,1,'a'),(0,1,'b')],multiedges=True) ;; G.is_forest(certificate=True,output='edge'), G.edges()", case)

def case():
    G=Graph([(0,1,'a'),(0,1,'b'),(3,1),(3,1),(0,3)],multiedges=True)
    return G.is_forest(certificate=True), G.girth(certificate=True)
T("G=Graph([(0,1,'a'),(0,1,'b'),(3,1),(3,1),(0,3)],multiedges=True) ;; G.is_forest(certificate=True), G.girth(certificate=True)", case)

def case():
    G=Graph([(2,1),(1,2),(0,3),(0,3)],multiedges=True)
    return G.is_forest(certificate=True), G.girth(certificate=True)
T('G=Graph([(2,1),(1,2),(0,3),(0,3)],multiedges=True) ;; G.is_forest(certificate=True), G.girth(certificate=True)', case)

def case():
    G=Graph([(3,1,'a'),(3,1),(3,1,'c'),(1,2,'x'),(1,2,'y')],multiedges=True)
    return G.min_spanning_tree(), G.edges()
T("G=Graph([(3,1,'a'),(3,1),(3,1,'c'),(1,2,'x'),(1,2,'y')],multiedges=True) ;; G.min_spanning_tree(), G.edges()", case)

def case():
    G=Graph([(0,1),(0,1)],multiedges=True)
    return G.is_isomorphic(Graph([(5,6),(5,6)],multiedges=True)), G.is_isomorphic(Graph([(5,6)],multiedges=True))
T('G=Graph([(0,1),(0,1)],multiedges=True) ;; G.is_isomorphic(Graph([(5,6),(5,6)],multiedges=True)), G.is_isomorphic(Graph([(5,6)],multiedges=True))', case)

def case():
    G=Graph([(0,1),(0,1),(1,2)],multiedges=True)
    return G.is_isomorphic(Graph([(5,6),(6,7),(6,7)],multiedges=True)), G.is_isomorphic(Graph([(5,6),(5,7),(6,7)],multiedges=True))
T('G=Graph([(0,1),(0,1),(1,2)],multiedges=True) ;; G.is_isomorphic(Graph([(5,6),(6,7),(6,7)],multiedges=True)), G.is_isomorphic(Graph([(5,6),(5,7),(6,7)],multiedges=True))', case)

def case():
    G=Graph([(5,4),(3,2),(1,0),(0,7)])
    return G.vertex_connectivity(sets=True), G.vertex_connectivity(value_only=False)
T('G=Graph([(5,4),(3,2),(1,0),(0,7)]) ;; G.vertex_connectivity(sets=True), G.vertex_connectivity(value_only=False)', case)

def case():
    G=Graph([('d','c'),('b','a'),('x','y')])
    return G.vertex_connectivity(sets=True)
T("G=Graph([('d','c'),('b','a'),('x','y')]) ;; G.vertex_connectivity(sets=True)", case)

def case():
    G=Graph([('d','c'),('b','a'),('x','y'),('b','q')])
    return G.vertex_connectivity(sets=True)
T("G=Graph([('d','c'),('b','a'),('x','y'),('b','q')]) ;; G.vertex_connectivity(sets=True)", case)

def case():
    G=graphs.CycleGraph(6)
    n=[len(list(E))+G.delete_edge(e[0],e[1]).__class__.__name__.count('x') for E in [G.edges()] for e in E]
    return n, G.size()
T("G=graphs.CycleGraph(6); n=[len(list(E))+G.delete_edge(e[0],e[1]).__class__.__name__.count('x') for E in [G.edges()] for e in E] ;; n, G.size()", case)

def case():
    G=Graph([(0,1),(1,2)])
    G.add_edges((a+10,b+10) for a,b in G.edges(labels=False))
    return G.edges(labels=False)
T('G=Graph([(0,1),(1,2)]); G.add_edges((a+10,b+10) for a,b in G.edges(labels=False)) ;; G.edges(labels=False)', case)

def case():
    G=Graph([(0,1),(1,2)])
    E=G.edges(labels=False)
    G.add_edges((a+10,b+10) for a,b in E)
    return E, len(E)
T('G=Graph([(0,1),(1,2)]); E=G.edges(labels=False); G.add_edges((a+10,b+10) for a,b in E) ;; E, len(E)', case)

def case():
    G=Graph([(0,1)])
    E=G.edges(labels=False)
    G.relabel({0:7})
    G.relabel({7:5})
    G.relabel({5:6})
    return E
T('G=Graph([(0,1)]); E=G.edges(labels=False); G.relabel({0:7}); G.relabel({7:5}); G.relabel({5:6}) ;; E', case)

def case():
    G=Graph([(0,1),(1,2)])
    E=G.edges(labels=False)
    G.subgraph([1,2],inplace=True)
    F=list(E)
    G.add_edge(1,5)
    return F, E
T('G=Graph([(0,1),(1,2)]); E=G.edges(labels=False); G.subgraph([1,2],inplace=True); F=list(E); G.add_edge(1,5) ;; F, E', case)
